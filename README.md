# Haystax

**A student boarding-house marketplace for Sri Lanka.**

Haystax connects students looking for boarding accommodation with property owners. Tenants can browse, search, filter, and message owners; owners can list rooms, manage photos, handle tenancy requests, track analytics, and respond to reviews. The platform also includes an admin dashboard for moderation and platform analytics.

---

## 🌐 Hosted Links

| Service | URL |
|---|---|
| **Frontend (Vercel)** | https://haystax-swart.vercel.app |
| **Backend API (Render)** | https://haystax-backend.onrender.com |
| **Backend Health** | https://haystax-backend.onrender.com/actuator/health |

> **Note:** The Render backend uses the free tier and spins down after 15 minutes of inactivity. The first request after idle takes ~30–60 seconds to wake the container.

---

## 👥 Team & Contributions

### Naviru (M1 — Discovery & Infrastructure Lead)
- **Discovery slice** — built the public search: `ListingQueryController`, `ListingQueryService`, `GeoSearchService`, `DiscoveryListingMapper`, and the `published_listing_search` view.
- **Maps** — integrated Open Street Maps as the primary map with lazy-loading. Implemented `PhotoUrlResolver` for Supabase Storage and pass-through HTTPS photo URLs.
- **Admin analytics** — daily activity, moderation summaries.
- **Deployment fixes** — resolved CloudAMQP connection (vhost parsing), Spring Boot 4.1.1 Maven mirror, Node 22/26 engine pin for Vercel, static output for `RenderMode.Client` routes.

### Anoj (M2 — Owner Identity Lead)
- **Supabase Auth integration** — login-first routing with role guards (`authGuard`, `ownerGuard`, `adminGuard`, `guestGuard`), full-screen auth component.
- **JWT verification** — verified Supabase ES256 access tokens against project JWKS (`JwtServiceEs256Test`, `JwtServiceTest`).
- **Owner slice** — listing editor (`ListingEditorComponent`), owner dashboard, owner-required page, photo upload flow (`PhotoUploadService`, `PhotoService`).
- **Contracts & adapters** — versioned API contracts, M1/M3 adapters, event contract schemas.

### Binuwara (M3 — Engagement & Tenancy Lead)
- **Engagement module** — booking, messaging, reviews, analytics, and tenancy management backend services (`TenancyService`, `MessagingService`, `ReviewService`, `AnalyticsService`).
- **Event bus** — RabbitMQ topology (`RabbitMQConfig`) with `engagement.event-bus=rabbit|memory` switch; `InMemoryEngagementEventBus` fallback; `RabbitMqEngagementEventBus`, `MessageConsumer`, `EngagementEventSubscription`.
- **RabbitMQ + event-driven notifications** — tenancy confirmed, message created, review events.

---

## ✨ Features

### Public / Tenant
- **Discovery** — browse all published boardings with filters: city, price range, gender policy, sort (relevance, title, price). Paginated results.
- **Near Me** — geospatial search using `lat`/`lng` + radius (2–50 km). Interactive map (Google Maps primary, OSM/Leaflet fallback).
- **Listing details** — photo gallery, description, amenities, house rules, owner info, map, ratings summary, reviews.
- **Reviews** — leave and view tenant reviews with star ratings and distribution chart.
- **Messaging** — direct conversations with owners, real-time notifications via RabbitMQ.
- **Booking / Tenancy** — send tenancy requests with start/end dates and a message; track status (`PENDING` → `APPROVED`/`REJECTED`).
- **Guest mode** — browse without signing in; login required for booking/messaging.

### Owner
- **Add Listing** — create and edit listings with title, description, address, city/district, location (lat/lng), monthly price, currency, gender policy, slot counts, amenities, house rules, and photo uploads.
- **Photo management** — upload (JPEG/PNG/WebP, ≤5 MB, up to 10), preview, delete with confirmation, `is_approved` badge.
- **Publish workflow** — save as draft → submit for publication (`draft` → `pending_review` → `published`). Backend enforces publish requirements (e.g. at least one photo).
- **Owner Dashboard** — listing overview, pending tenancy requests, booking summaries.
- **Analytics** — engagement & occupancy analytics: inquiry conversion, booking volumes, occupancy trends, rental revenue. Filter by listing and date range.
- **Reviews** — view tenant reviews on owned listings and respond (`owner_response`).

### Admin
- **Analytics overview** — platform stats, daily activity chart.
- **Moderation** — reports, moderation actions, report drawer, moderation modal.
- **Users** — admin user management.
- **Audit logs** — audit trail of admin actions.
- **Broadcasts** — send platform-wide announcements.

### Platform
- **Auth** — Supabase Auth with ES256 JWT verification. Role resolution (`OWNER`, `ADMIN`, `USER`) from `public.profiles` (`is_owner`, `is_admin`).
- **Event bus** — RabbitMQ for engagement events (message created, tenancy confirmed, review created/updated/deleted), with in-memory fallback for local dev.
- **Health** — `/actuator/health` with `db`, `rabbit`, `diskSpace`, `livenessState`, `readinessState`, `ssl`, `ping` indicators; readiness/liveness probes exposed.
- **CORS** — configurable via `HAYSTAX_CORS_ORIGINS`.
- **API docs** — springdoc OpenAPI (`/v3/api-docs`, `/swagger-ui.html`).

---

## 🏗️ Architecture

```
┌─────────────────┐     ┌──────────────────────────┐     ┌────────────────────┐
│  Angular 21     │────▶│  Spring Boot 4.1.1       │────▶│  Supabase Postgres │
│  (Vercel SSR)   │     │  (Render, Docker)        │     │  (session pooler)  │
└─────────────────┘     └──────────────────────────┘     └────────────────────┘
         │                         │                                │
         │                         │                                │
         ▼                         ▼                                ▼
  Supabase Auth             RabbitMQ (CloudAMQP)            Supabase Storage
  (ES256 JWKS)              engagement events                listing photos
```

### Backend (Spring Boot 4.1.1 / Java 21)
- **Security**: Spring Security 7, stateless sessions, `JwtAuthFilter` (owner paths require valid token; others passive), role authorities resolved from `profiles`.
- **Persistence**: Hibernate 7 + `hibernate-spatial` (PostGIS-like geometry), HikariCP, Supabase session pooler over JDBC (`sslmode=require`).
- **Migrations**: Flyway-style `V3_*` SQL files in `src/main/resources/db/migration/` (schema drift on the live Supabase instance is managed manually via SQL where needed).
- **Messaging**: RabbitMQ topic exchange `haystax.messages.exchange` → queue `haystax.messages.queue`, routing key `message.sent`. JSON converter (`Jackson2JsonMessageConverter`).
- **Discovery**: `ListingQueryService` + `GeoSearchService` against the `published_listing_search` view (pre-joins owner display name, amenities, preferences, photos).
- **Health**: `management.endpoint.health.probes.enabled=true`, `show-details=always`, RabbitMQ health indicator on.

### Frontend (Angular 21, standalone + signals)
- **Routing**: login-first (`/auth/login` → shell → children: `/discover`, `/listings/:id`, `/admin/*`, `/owner/*`, `/messages`, `/analytics`, `/booking`). Guards: `authGuard`, `ownerGuard`, `adminGuard`, `guestGuard`.
- **State**: signals (`signal`, `computed`, `effect`) throughout; reactive forms for the listing editor.
- **SSR**: Angular SSR with `provideClientHydration(withEventReplay())`. Browser-only fetches guarded with `isPlatformBrowser(PLATFORM_ID)`. Production build uses `outputMode: "static"` and `RenderMode.Client` for all routes so Vercel serves a static SPA.
- **Auth**: `SupabaseAuthService` wraps `@supabase/supabase-js`; `OwnerAuthInterceptor` attaches the Bearer token on owner routes.
- **Maps**: `@angular/google-maps` + lazy-loaded `leaflet` fallback when the Google Maps script fails (`gm_authFailure` / `google-maps-failed` event).
- **Styling**: Tailwind CSS 4 with a design-token theme (`@theme` block) and shared components (`listing-card`, `state-view`, `skeleton-card`, `page-header`, `rating-stars`, `location-map`).

---

## 🗂️ Repository Structure

```
Haystax/
├── Code/
│   ├── backend/
│   │   ├── src/main/java/com/haystax/
│   │   │   ├── admin/          admin analytics & moderation
│   │   │   ├── config/         SecurityConfig, CorsConfig, JwtConfig, RabbitMQConfig, SpatialConfig
│   │   │   ├── discovery/      discovery query service, geo search, listing mapper
│   │   │   ├── engagement/     messaging, reviews, analytics, tenancy, event bus
│   │   │   ├── owner/          owner listings, profile, auth, photo upload
│   │   │   └── security/       JwtAuthFilter, JwtService (ES256 + HS256)
│   │   ├── src/main/resources/
│   │   │   ├── db/migration/   V3_* engagement migrations
│   │   │   ├── application.yml / application-dev.yml / application-prod.yml
│   │   ├── Dockerfile          multi-stage Maven → JRE build (for Render)
│   │   └── pom.xml
│   ├── frontend/
│   │   ├── src/app/
│   │   │   ├── core/models/    shared domain models
│   │   │   ├── features/
│   │   │   │   ├── admin/      admin shell, overview, users, reports, moderation, audit, broadcasts
│   │   │   │   ├── discovery/  discover, listing details, location map, discovery API
│   │   │   │   ├── engagement/ messaging, booking, reviews, analytics
│   │   │   │   ├── owner-identity/ auth, guards, listing editor, owner dashboard, supabase-auth
│   │   │   ├── shared/         components, layout (app-shell), services (location)
│   │   │   ├── app.routes.ts / app.routes.server.ts / app.config.ts
│   │   │   └── environments/   environment.ts / environment.prod.ts / environment.local.ts
│   │   ├── vercel.json         Vercel SPA config (outputMode static, index.csr.html rewrite)
│   │   └── angular.json
│   ├── infra/
│   │   └── docker-compose.yml  RabbitMQ 3.13-management + Redis 7
│   ├── docs/                   API contracts, event contracts, page contracts
│   └── .env.example
├── dev-scripts/
│   ├── start-all.sh            starts Docker + infra + backend + frontend
│   └── stop-all.sh             stops backend + frontend (+ Docker with --infra)
└── README.md
```

---

## 🚀 Local Development

### Prerequisites
- Java 21, Maven (via `./mvnw`)
- Node.js 20+ (22.x recommended) and npm
- Docker (for local RabbitMQ + Redis)
- A Supabase project (Postgres + Auth + Storage)

### 1. Configure environment
```bash
cp Code/backend/.env.example Code/backend/.env
```
Fill in:
```env
HAYSTAX_DB_URL=jdbc:postgresql://<host>:5432/postgres?sslmode=require
HAYSTAX_DB_USER=<user>
HAYSTAX_DB_PASSWORD=<password>
SUPABASE_URL=https://<project-ref>.supabase.co
HAYSTAX_JWT_ISSUER=https://<project-ref>.supabase.co/auth/v1
HAYSTAX_STORAGE_PUBLIC_URL=https://<project-ref>.supabase.co/storage/v1/object/public/photos
HAYSTAX_RABBITMQ_HOST=localhost
HAYSTAX_RABBITMQ_PORT=5672
HAYSTAX_RABBITMQ_USER=haystax
HAYSTAX_RABBITMQ_PASS=haystax
HAYSTAX_CORS_ORIGINS=http://localhost:4200
SPRING_PROFILES_ACTIVE=dev
```

Frontend environment (`Code/frontend/src/environments/environment.ts`):
```typescript
export const environment = {
  production: false,
  useMockApi: false,
  apiBaseUrl: 'http://localhost:8080',
  googleMapsApiKey: '<your-key>',
  supabaseUrl: 'https://<project-ref>.supabase.co',
  supabaseAnonKey: '<publishable-key>'
};
```

### 2. Start the stack
```bash
cd dev-scripts
./start-all.sh            # Docker + infra + backend + frontend
./start-all.sh --no-infra # backend + frontend only
./start-all.sh --no-backend --no-infra  # frontend only
```

- Backend: http://localhost:8080
- Frontend: http://localhost:4200
- RabbitMQ management: http://localhost:15672 (haystax / haystax)

### 3. Stop
```bash
./stop-all.sh          # stop backend + frontend
./stop-all.sh --infra  # also stop containers + Docker daemon
```

---

## 📦 Deployment

### Backend → Render
- **Dockerfile** (multi-stage): `maven:3.9-eclipse-temurin-21` builds the jar → `eclipse-temurin:21-jre` runs it. Includes an Aliyun Maven mirror in `/root/.m2/settings.xml` because Render's build network can't always reach Maven Central.
- **Environment variables** (Render → Environment):
  - `HAYSTAX_DB_URL`, `HAYSTAX_DB_USER`, `HAYSTAX_DB_PASSWORD`
  - `SUPABASE_URL`
  - `HAYSTAX_JWT_ISSUER`, `HAYSTAX_JWT_SECRET`
  - `HAYSTAX_STORAGE_PUBLIC_URL`
  - `HAYSTAX_RABBITMQ_URL` (CloudAMQP `amqps://…`)
  - `HAYSTAX_CORS_ORIGINS` (`https://haystax-swart.vercel.app`)
  - `SPRING_PROFILES_ACTIVE=prod`
- **Health check path**: `/actuator/health`

### Frontend → Vercel
- **Root Directory**: `frontend`
- **Build command**: `ng build --configuration production` (set in `vercel.json`)
- **Output directory**: `dist/haystax-frontend/browser`
- **Rewrites**: `/(.*)` → `/index.csr.html` (Angular 21 emits `index.csr.html` in `outputMode: "static"`)
- **Environment**: `environment.prod.ts` has `apiBaseUrl: 'https://haystax-backend.onrender.com'`

### Production config notes
- `application-prod.yml` sets `engagement.event-bus: rabbit` so `RabbitMQConfig` declares the exchange/queue/binding. Without it, the in-memory bus is used (`matchIfMissing = true`) and `RabbitTemplate` publishes to an undeclared exchange.
- `application-prod.yml` sets `management.endpoint.health.probes.enabled: true` and `show-details: always`.
- `RenderMode.Client` for all routes in `app.routes.server.ts` — required for `outputMode: "static"` (SSR per-route fails the build otherwise).

---

## 🔌 API Overview

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/discovery/listings` | Public | Search listings (city, price, gender policy, sort, pagination) |
| `GET` | `/api/discovery/listings/near` | Public | Geospatial search (lat, lng, radiusKm) |
| `GET` | `/api/discovery/listings/{id}` | Public | Listing details |
| `GET` | `/api/discovery/listings/geo/ip-locate` | Public | IP-based geolocation proxy |
| `GET` | `/api/owner/auth/me` | Owner | Current owner profile |
| `GET/POST/PUT` | `/api/owner/listings` | Owner | List / create / update listings |
| `POST` | `/api/owner/listings/{id}/publish` | Owner | Submit listing for publication |
| `POST` | `/api/owner/listings/{id}/photos` | Owner | Upload photo |
| `DELETE` | `/api/owner/listings/{id}/photos/{photoId}` | Owner | Delete photo |
| `GET/POST` | `/api/engagement/messages` | Auth | List / send messages |
| `GET/POST` | `/api/engagement/conversations` | Auth | List / create conversations |
| `GET/POST` | `/api/engagement/reviews` | Auth | List / create reviews |
| `GET/POST` | `/api/engagement/tenancies` | Auth | Tenancy requests |
| `GET` | `/api/engagement/analytics` | Owner/Admin | Engagement & occupancy analytics |
| `GET` | `/api/engagement/notifications` | Auth | Notifications |
| `GET` | `/api/admin/**` | Admin | Admin analytics, moderation, users, audit, broadcasts |
| `GET` | `/actuator/health` | Public | Health (db, rabbit, diskSpace, probes) |

---

## 🧪 Testing

```bash
# Backend
cd Code/backend
./mvnw test

# Frontend
cd Code/frontend
npm test
```

Key test suites: `JwtServiceEs256Test`, `JwtServiceTest`, `JwtAuthFilterTest`, `ListingQueryServiceTest`, `GeoSearchServiceTest`, `RecommendationServiceTest`, `TenancyServiceTest`, `ReviewServiceTest`, `MessagingService` (via engagement tests), `AnalyticsServiceTest`, `InMemoryEngagementEventBusTest`, `MockAuthFilterTest`, `AdminAnalyticsServiceTest`, `OwnerSliceSmokeTest`.

---

## 🛠️ Operational Notes

- **Supabase session pooler**: use port **5432** (session mode), not **6543** (transaction mode) — Hibernate prepared statements need session mode.
- **CloudAMQP**: URL must end with `/<vhost>` (e.g. `/hxxnykfa`) and use `amqps://` (TLS on port 5671). If the vhost is wrong, Spring connects to `/` and the exchange isn't found.
- **Render free tier**: spins down after 15 min idle. First request after wake takes ~30–60s. Render's `Health Check Path` should be `/actuator/health` (200 UP).
- **Vercel**: Node engine must be `22.x` or `26.x` (20.x is discontinued). The production build emits `index.csr.html`, not `index.html` — the SPA rewrite must target it.
- **Google Maps**: API key should be HTTP-referrer restricted to `https://haystax-swart.vercel.app/*` and `http://localhost:4200/*`, and API-restricted to "Maps JavaScript API".
- **Schema drift**: the live Supabase instance doesn't run Flyway automatically. When an entity adds a column, apply it via SQL Editor (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...`). Known manual additions: `tenancy_requests.idempotency_key`, `tenancy_requests.start_date`, `reviews.owner_response`.

---

## 🔐 Security Notes

- **Never commit** `backend/.env`, `frontend/src/environments/environment.local.ts`, or any real keys. They're gitignored.
- **Rotate** the Supabase DB password, CloudAMQP password, and Google Maps API key if they've ever been shared in chat, screenshots, or a public repo. Restrict the Maps key by HTTP referrer + API.
- **Admin bootstrap**: the `profiles` table has a `prevent_profile_privilege_escalation` trigger. To promote the first admin, run:
  ```sql
  ALTER TABLE public.profiles DISABLE TRIGGER prevent_profile_privilege_escalation;
  UPDATE public.profiles SET is_admin = true WHERE id = '<user-id>';
  ALTER TABLE public.profiles ENABLE TRIGGER prevent_profile_privilege_escalation;
  ```
  Then sign out and back in (JWT caches `is_admin`).
- **JWT**: ES256 via JWKS (`/auth/v1/.well-known/jwks.json`) is the primary verification path; `HAYSTAX_JWT_SECRET` (HS256) is legacy/test only. `JwtService` preloads the JWKS at startup and caches for 10 minutes.

---

## 📚 Documentation

- `Code/docs/api-contracts/` — OpenAPI specs (`openapi-engagement.yaml`, `openapi-owner.yaml`)
- `Code/docs/event-contracts/` — JSON schemas for `message.created`, `review.created`, `tenancy.confirmed`
- `Code/docs/page-contracts/` — page-level contracts (`m2-owner-identity.md`, `m3-engagement.md`, `m2-db-notes.md`)

---

## 📄 License

This is a university project — not licensed for commercial use.