package com.haystax.security;

import com.haystax.config.JwtConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.RSAPublicKeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
public class JwtService {

    private static final Logger log = LoggerFactory.getLogger(JwtService.class);

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final String HS_ALG = "HmacSHA256";
    private static final String EXPECTED_AUD = "authenticated";

    private static final Duration JWKS_TTL = Duration.ofMinutes(10);
    private static final Duration JWKS_MIN_INTERVAL = Duration.ofSeconds(30);

    private final JwtConfig config;

    private final HttpClient http = HttpClient.newBuilder()
            // Force HTTP/1.1: HTTP/2 upgrades add ~1.5s of TLS negotiation on WSL2
            // per request (verified against JwksTest.java: HTTP/1.1=1576ms, default=unknown).
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(15))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    private volatile Map<String, PublicKey> jwks = Map.of();
    private volatile Instant jwksFetchedAt = Instant.EPOCH;
    private volatile Instant jwksLastAttempt = Instant.EPOCH;
    private volatile String jwksWarnedFor;

    public JwtService(JwtConfig config) {
        this.config = config;
    }

    /**
     * Preload JWKS when Spring Boot is ready. Fires ~40s after boot, well before
     * any user can complete a real login. Runs on a virtual thread so startup
     * is not blocked if Supabase is temporarily unreachable.
     */
    @EventListener(ApplicationReadyEvent.class)
    public void preloadJwks() {
        Thread.ofVirtual().start(() -> {
            try {
                String url = resolvedJwksUrl();
                if (url == null) {
                    log.info("JWKS preload skipped: no Supabase project URL configured");
                    return;
                }
                Map<String, PublicKey> fetched = fetchJwks(url);
                if (!fetched.isEmpty()) {
                    jwks = Map.copyOf(fetched);
                    jwksFetchedAt = Instant.now();
                    log.info("JWKS preloaded: {} key(s) from {}", fetched.size(), url);
                } else {
                    log.warn("JWKS preload returned 0 keys from {}", url);
                }
            } catch (Exception e) {
                log.warn("JWKS preload failed (will retry on first login): {}", e.getMessage());
            }
        });
    }

    public String getIssuer() {
        return config.getIssuer();
    }

    public Optional<String> extractSubject(String token) {
        return extractClaims(token).map(JwtClaims::subject);
    }

    public Optional<JwtClaims> extractClaims(String token) {
        try {
            if (token == null || token.isBlank()) {
                return Optional.empty();
            }
            String[] parts = token.split("\\.");
            if (parts.length != 3) {
                return Optional.empty();
            }

            String signingInput = parts[0] + "." + parts[1];
            byte[] signature = Base64.getUrlDecoder().decode(parts[2]);

            JsonNode header = MAPPER.readTree(
                    new String(Base64.getUrlDecoder().decode(parts[0]), StandardCharsets.UTF_8));
            String alg = header.path("alg").asText("");
            String kid = header.path("kid").asText("");

            if (!isSignatureValid(alg, kid, signingInput, signature)) {
                return Optional.empty();
            }

            String payloadJson = new String(
                    Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
            JsonNode payload = MAPPER.readTree(payloadJson);

            String email = payload.path("email").asText("");
            String sub = payload.path("sub").asText();
            if (sub.isBlank()) {
                return Optional.empty();
            }
            try {
                UUID.fromString(sub);
            } catch (IllegalArgumentException e) {
                return Optional.empty();
            }

            if (!hasExpectedAudience(payload)) {
                return Optional.empty();
            }

            long exp = payload.path("exp").asLong(0L);
            if (exp <= 0L || Instant.now().getEpochSecond() >= exp) {
                return Optional.empty();
            }

            boolean isOwner = payload.path("is_owner").asBoolean(false);
            boolean isAdmin = payload.path("is_admin").asBoolean(false);

            return Optional.of(new JwtClaims(sub, email, isOwner, isAdmin));
        } catch (Exception e) {
            return Optional.empty();
        }
    }

    private boolean isSignatureValid(String alg, String kid, String signingInput, byte[] signature) {
        return switch (alg) {
            case "HS256" -> verifyHmac(signingInput, signature);
            case "ES256" -> verifyWithJwks("SHA256withECDSA", kid, signingInput, signature);
            case "RS256" -> verifyWithJwks("SHA256withRSA", kid, signingInput, signature);
            default -> {
                log.debug("Rejecting token with unsupported alg '{}'", alg);
                yield false;
            }
        };
    }

    private boolean verifyHmac(String signingInput, byte[] signature) {
        String secret = config.getSecret();
        if (secret == null || secret.isBlank()) {
            return false;
        }
        try {
            byte[] expected = hmacSha256(signingInput, secret);
            return MessageDigest.isEqual(expected, signature);
        } catch (Exception e) {
            return false;
        }
    }

    private boolean verifyWithJwks(String jdkAlgorithm, String kid,
                                   String signingInput, byte[] signature) {
        byte[] toVerify = "SHA256withECDSA".equals(jdkAlgorithm)
                ? joseEcdsaToDer(signature)
                : signature;

        for (PublicKey key : candidateKeys(kid)) {
            try {
                Signature verifier = Signature.getInstance(jdkAlgorithm);
                verifier.initVerify(key);
                verifier.update(signingInput.getBytes(StandardCharsets.UTF_8));
                if (verifier.verify(toVerify)) {
                    return true;
                }
            } catch (Exception e) {
                log.debug("Signature check failed for kid '{}': {}", kid, e.getMessage());
            }
        }
        return false;
    }

    private List<PublicKey> candidateKeys(String kid) {
        Map<String, PublicKey> keys = jwks;

        PublicKey exact = kid.isBlank() ? null : keys.get(kid);
        if (exact != null && Instant.now().isBefore(jwksFetchedAt.plus(JWKS_TTL))) {
            return List.of(exact);
        }

        keys = refreshJwksIfAllowed();
        if (!kid.isBlank()) {
            PublicKey refreshed = keys.get(kid);
            if (refreshed != null) {
                return List.of(refreshed);
            }
        }
        return new ArrayList<>(keys.values());
    }

    private Map<String, PublicKey> refreshJwksIfAllowed() {
        Instant now = Instant.now();
        if (now.isBefore(jwksLastAttempt.plus(JWKS_MIN_INTERVAL))
                && now.isBefore(jwksFetchedAt.plus(JWKS_TTL))) {
            return jwks;
        }

        synchronized (this) {
            now = Instant.now();
            if (now.isBefore(jwksLastAttempt.plus(JWKS_MIN_INTERVAL))
                    && now.isBefore(jwksFetchedAt.plus(JWKS_TTL))) {
                return jwks;
            }
            jwksLastAttempt = now;

            String url = resolvedJwksUrl();
            if (url == null) {
                warnOnce("no-jwks-url", "No Supabase project URL / JWKS URL configured "
                        + "(haystax.jwt.project-url or haystax.jwt.jwks-url) — only HS256 "
                        + "tokens can be verified.");
                return jwks;
            }
            try {
                Map<String, PublicKey> fetched = fetchJwks(url);
                if (!fetched.isEmpty()) {
                    jwks = Map.copyOf(fetched);
                    jwksFetchedAt = now;
                    log.info("Loaded {} Supabase signing key(s) from {}", jwks.size(), url);
                }
            } catch (Exception e) {
                warnOnce(url, "Could not load Supabase JWKS from {}: {}", url, e.getMessage());
            }
            return jwks;
        }
    }

    private Map<String, PublicKey> fetchJwks(String url) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(15))
                .header("Accept", "application/json")
                .GET()
                .build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            throw new IllegalStateException("HTTP " + response.statusCode());
        }

        JsonNode keys = MAPPER.readTree(response.body()).path("keys");
        Map<String, PublicKey> parsed = new LinkedHashMap<>();
        if (keys.isArray()) {
            for (JsonNode jwk : keys) {
                String use = jwk.path("use").asText("sig");
                if (!"sig".equals(use)) {
                    continue;
                }
                PublicKey key = toPublicKey(jwk);
                if (key == null) {
                    continue;
                }
                String kid = jwk.path("kid").asText("");
                parsed.put(kid, key);
            }
        }
        return parsed;
    }

    private PublicKey toPublicKey(JsonNode jwk) {
        try {
            String kty = jwk.path("kty").asText("");
            switch (kty) {
                case "EC" -> {
                    String crv = jwk.path("crv").asText("");
                    if (!"P-256".equals(crv)) {
                        log.debug("Skipping EC key on unsupported curve '{}'", crv);
                        return null;
                    }
                    BigInteger x = new BigInteger(1, Base64.getUrlDecoder().decode(jwk.path("x").asText()));
                    BigInteger y = new BigInteger(1, Base64.getUrlDecoder().decode(jwk.path("y").asText()));
                    ECPoint point = new ECPoint(x, y);

                    AlgorithmParameters params = AlgorithmParameters.getInstance("EC");
                    params.init(new ECGenParameterSpec("secp256r1"));
                    ECParameterSpec spec = params.getParameterSpec(ECParameterSpec.class);

                    return KeyFactory.getInstance("EC").generatePublic(new ECPublicKeySpec(point, spec));
                }
                case "RSA" -> {
                    BigInteger n = new BigInteger(1, Base64.getUrlDecoder().decode(jwk.path("n").asText()));
                    BigInteger e = new BigInteger(1, Base64.getUrlDecoder().decode(jwk.path("e").asText()));
                    return KeyFactory.getInstance("RSA").generatePublic(new RSAPublicKeySpec(n, e));
                }
                default -> {
                    log.debug("Skipping JWK of unsupported type '{}'", kty);
                    return null;
                }
            }
        } catch (Exception e) {
            log.warn("Ignoring malformed JWK: {}", e.getMessage());
            return null;
        }
    }

    private String resolvedJwksUrl() {
        String explicit = config.getJwksUrl();
        if (explicit != null && explicit.startsWith("http")) {
            return explicit;
        }
        String project = config.getProjectUrl();
        if (project == null || project.isBlank()) {
            project = firstNonBlank(System.getenv("SUPABASE_URL"),
                    System.getenv("HAYSTAX_SUPABASE_URL"));
        }
        if (project == null || project.isBlank() || !project.startsWith("http")) {
            return null;
        }
        String base = project.endsWith("/") ? project.substring(0, project.length() - 1) : project;
        return base + "/auth/v1/.well-known/jwks.json";
    }

    private void warnOnce(String key, String format, Object... args) {
        if (!key.equals(jwksWarnedFor)) {
            jwksWarnedFor = key;
            log.warn(format, args);
        }
    }

    private static String firstNonBlank(String... values) {
        for (String value : values) {
            if (value != null && !value.isBlank()) {
                return value;
            }
        }
        return null;
    }

    static byte[] joseEcdsaToDer(byte[] jose) {
        if (jose == null || jose.length == 0) {
            return new byte[0];
        }
        if (jose.length != 64) {
            return jose;
        }
        byte[] r = derInteger(Arrays.copyOfRange(jose, 0, 32));
        byte[] s = derInteger(Arrays.copyOfRange(jose, 32, 64));

        byte[] der = new byte[2 + r.length + s.length];
        der[0] = 0x30;
        der[1] = (byte) (r.length + s.length);
        System.arraycopy(r, 0, der, 2, r.length);
        System.arraycopy(s, 0, der, 2 + r.length, s.length);
        return der;
    }

    private static byte[] derInteger(byte[] unsigned) {
        int offset = 0;
        while (offset < unsigned.length - 1 && unsigned[offset] == 0) {
            offset++;
        }
        byte[] magnitude = Arrays.copyOfRange(unsigned, offset, unsigned.length);
        boolean negativeIfUnsigned = (magnitude[0] & 0x80) != 0;

        int length = magnitude.length + (negativeIfUnsigned ? 1 : 0);
        byte[] out = new byte[2 + length];
        out[0] = 0x02;
        out[1] = (byte) length;
        int pos = 2;
        if (negativeIfUnsigned) {
            out[pos++] = 0x00;
        }
        System.arraycopy(magnitude, 0, out, pos, magnitude.length);
        return out;
    }

    private static byte[] hmacSha256(String data, String secret) throws Exception {
        Mac mac = Mac.getInstance(HS_ALG);
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), HS_ALG));
        return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
    }

    private static boolean hasExpectedAudience(JsonNode payload) {
        JsonNode aud = payload.path("aud");
        if (aud.isArray()) {
            for (JsonNode value : aud) {
                if (EXPECTED_AUD.equals(value.asText())) {
                    return true;
                }
            }
            return false;
        }
        return EXPECTED_AUD.equals(aud.asText());
    }

    public record JwtClaims(String subject, String email, boolean isOwner, boolean isAdmin) {
    }
}
