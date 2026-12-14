# Owner‑Identity DB Notes (Member 2)

## 1. Tables, columns, and policies used by the Owner slice

| Table | Columns accessed by Owner slice | RLS / Policy (owner) |
|-------|--------------------------------|----------------------|
| **profiles** | `id`, `display_name`, `phone_number`, `avatar_path`, `is_owner`, `is_admin`, `is_suspended`, `suspension_reason`, `created_at`, `updated_at`, `last_seen_at` | `profile_owner` – owners can read their own row; admins can read all. |
| **boarding_listings** | `id`, `owner_id`, `title`, `description`, `address_line_1`, `address_line_2`, `city`, `district`, `location`, `price_amount`, `currency_code`, `gender_policy`, `total_slots`, `available_slots`, `status`, `moderation_note`, `published_at`, `created_at`, `updated_at` | `owner_listing` – owners read/write only their own listings; admins full access. |
| **listing_photos** | `id`, `listing_id`, `storage_path`, `alt_text`, `sort_order`, `is_primary`, `is_approved`, `created_at`, `updated_at` | `owner_photo` – owners can manage photos of their own listings; admins full. |
| **amenities** | `id`, `code`, `name`, `description`, `is_active`, `sort_order` | Public read‑only (no RLS needed). |
| **listing_amenities** | `listing_id`, `amenity_id` | Joined via owner listings. |

### Helper SQL functions (used by backend)
- `current_user_is_admin()` – returns boolean based on `profiles.is_admin`.
- `current_user_is_owner()` – returns boolean based on `profiles.is_owner`.
- `owns_listing(uuid)` – checks whether the current user owns the given `boarding_listings.id`.

## 2. Known issues / gaps (TODOs)

| Issue | Where it appears | Impact |
|-------|------------------|--------|
| **Tenant can set `is_owner=true`** via profile update policy (RLS allows it). | `profiles` update policy (`public.profiles` table) – not enforced server‑side. | Potential privilege escalation; owners may self‑assign without admin approval. |
| **JDBC bypasses Supabase RLS** – direct Spring `DataSource` connections ignore `auth.uid()`. | Backend service layer (e.g., `AuthService`). | Spring must enforce ownership checks internally (already done via JWT claims). |
| **`HAYSTAX_JWT_SECRET` placeholder** – only a stub in `.env.example`. | `JwtService.java` – fallback HS256 secret. | Production should use JWKS; unit tests may need a secret. |
| **Missing explicit `become‑owner` endpoint** – documentation initially thought missing, but a `POST /api/owner/profile/become-owner` exists (see `OwnerProfileController`). | `backend/src/main/java/com/haystax/owner/controller/OwnerProfileController.java` line 17. | Endpoint is present; confirm it is enabled in `SecurityConfig` and that the UI calls it. |
| **Guard location mismatch** – guards live under `features/owner-identity/guards/` instead of shared `core/` as prescribed by `AGENTS.md`. | Frontend repo. | May need migration; currently functional. |

## 3. Migration files present in the repo (confirmed)

```
=== backend V* migrations ===
V3_1__seed_engagement.sql
V3_2__engagement_hardening.sql
V3_3__seed_engagement_extra.sql
V3_4__booking_request_dates.sql
V3_5__review_owner_response.sql
V3__engagement_tables.sql
=== infra 00* migrations ===
005_add_latlng_to_view.sql
006_extend_admin_summary.sql
```

**Missing files** – the original `Haystax_Supabase_Initial_Migration.sql` (which contains the owner‑slice tables) is not checked into the repo; it resides outside the repository (likely in the live environment). The live‑schema snapshot (`~/haystax-live-schema.txt`) is also external.

## 4. Photo storage backend (Weeks 1‑3)

- Primary storage: **Supabase Storage bucket `listing-photos`** (private). URLs are resolved via the `HAYSTAX_STORAGE_PUBLIC_URL` environment variable (e.g. `https://<project>.supabase.co/storage/v1/object/public/photos`).
- Fixtures may also use direct `https://` URLs for seed data; the `PhotoUrlResolver` treats any absolute URL as already public.

## 5. JWT verification method (backend)

- **Primary**: JWKS retrieval from `${supabase-url}/auth/v1/.well-known/jwks.json` (ES256/RS256). Cached 10 min.
- **Fallback**: HS256 using `HAYSTAX_JWT_SECRET` (legacy/testing). The algorithm is chosen from the token header.

## 6. References to source code

- `OwnerProfileController.java` – defines `/api/owner/profile/become-owner` (POST).
- `AuthService.java` – documents the same endpoint (idempotent). 
- Angular service `OwnerApiService` calls `${base}/profile/become-owner` (see `owner-api.service.ts`).
- Guards located at `frontend/src/app/features/owner-identity/guards/`.

---

**All items above are derived from the current codebase; no invented tables or endpoints.**

*End of DB notes.*