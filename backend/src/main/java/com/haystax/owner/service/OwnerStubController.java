package com.haystax.owner.service;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Week 1 stub service to prove the Owner slice wiring.
 * All endpoints (except the health check) return HTTP 501 – Not Implemented.
 * This satisfies the C2 requirement without exposing any business logic.
 */
@RestController
@RequestMapping("/api/owner")
public class OwnerStubController {

    // Example stub – any unmapped path under /api/owner will hit this fallback.
    @RequestMapping("/**")
    public ResponseEntity<String> notImplemented() {
        return ResponseEntity.status(501).body("Not Implemented – owner slice placeholder");
    }
}
