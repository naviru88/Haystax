# Owner‑Identity Page Contracts (Member 2)

> **Scope** – Owner‑Identity slice (login/register, owner dashboard, listing editor).  All contracts reference the existing data model (see `docs/m2-db-notes.md`).

---

## 1. Common Rules

| Rule | Description |
|------|-------------|
| **AuthGuard** | `authGuard` (frontend) validates a Supabase JWT via `OwnerAuthInterceptor`. Redirects to `/auth/login` on failure. **Source:** `frontend/src/app/features/owner-identity/guards/auth.guard.ts` |
| **OwnerGuard** | `ownerGuard` checks `profile.is_owner === true`. If false, redirects to `/owner/required`. **Source:** `frontend/src/app/features/owner-identity/guards/owner.guard.ts` |
| **Admin Redirect** | After successful login, if `profile.is_admin === true` → `/admin/overview`. **Source:** `AGENTS.md` (admin route confirmed) |
| **Tenant Redirect** | After successful login, if neither owner nor admin → `/discover`. **Source:** `AGENTS.md` (tenant landing confirmed) |

---

## 2. Login / Register Page

| Item | Value |
|------|-------|
| **Route** | `/auth/login` (Angular component `LoginComponent`) |
| **Access** | Anonymous (no guard). Authenticated users are redirected per the rules above. |
| **UI Elements** | Email/Password fields, "Login" button, "Register" toggle, error banner. |
| **Data Fields** | `email` (string), `password` (string) – **source:** Supabase Auth (`@supabase/supabase-js`). |
| **API Calls** | Supabase client `supabase.auth.signInWithPassword`. No Spring endpoint. |
| **UI States** | `loading`, `error`, `success` (redirect). |
| **Acceptance Checklist** |
| - User can enter email & password and click **Login**. |
| - On success, JWT is stored and requests include `Authorization: Bearer <jwt>`. |
| - Admin → `/admin/overview`; Owner → `/owner/dashboard`; Tenant → `/discover`. |
| - Invalid credentials show error banner. |
| **Source Tags** | UI: `frontend/src/app/features/owner-identity/auth/login.component.ts`; Guard: `authGuard`; Redirects: `AGENTS.md`. |

---

## 3. Owner Dashboard Page

| Item | Value |
|------|-------|
| **Route** | `/owner/dashboard` (`OwnerDashboardComponent`) |
| **Access** | `ownerGuard` (must be `is_owner === true`). |
| **UI Elements** | Page header, list of owner's listings (cards), "Create New Listing" button, profile summary. |
| **Data Fields** |
| - `profile.display_name` – `profiles.display_name` **[DB:profiles.display_name]** |
| - `listing.id`, `title`, `status`, `available_slots`, `price_amount`, `currency_code` – `boarding_listings` columns **[DB:boarding_listings.*]** |
| **API Calls** |
| - `GET /api/owner/me` → Owner profile. |
| - `GET /api/owner/listings` → Owner’s listings. |
| - `POST /api/owner/listings` → Create draft listing. |
| **UI States** | `loading`, `empty` (no listings), `error`, `ready`. |
| **Acceptance Checklist** |
| - Guard blocks non‑owners (redirect to `/owner/required`). |
| - Listings load and display in card format. |
| - "Create New Listing" navigates to `/owner/listings/new`. |
| - Profile header shows display name. |
| **Source Tags** | Component: `frontend/src/app/features/owner-identity/owner-dashboard/owner-dashboard.component.ts`; API spec: `docs/api-contracts/openapi-owner.yaml`. |

---

## 4. Listing Editor Page

| Item | Value |
|------|-------|
| **Route** | `/owner/listings/:id` (edit) **or** `/owner/listings/new` (create) |
| **Access** | `ownerGuard` (must be owner). |
| **UI Elements** | Form fields for all required columns (title, description, address, price, gender_policy, total_slots, amenities, photos), "Save", "Publish", "Upload Photo" buttons, state view component. |
| **Data Fields** |
| - `title` – `boarding_listings.title` **[DB:boarding_listings.title]** |
| - `description` – `boarding_listings.description` **[DB:boarding_listings.description]** |
| - `address_line_1`, `city`, `district`, `location` – `boarding_listings` columns **[DB:boarding_listings.address_line_1]** etc. |
| - `price_amount`, `currency_code` – **[DB:boarding_listings.price_amount]** |
| - `gender_policy` – **[DB:boarding_listings.gender_policy]** |
| - `total_slots`, `available_slots` – **[DB:boarding_listings.total_slots]** |
| - `amenities` – join table `listing_amenities` **[DB:listing_amenities]** |
| - `photos` – `listing_photos` (storage_path, is_primary) **[DB:listing_photos]** |
| **API Calls** |
| - `GET /api/owner/listings/{id}` (load existing) |
| - `PUT /api/owner/listings/{id}` (update) |
| - `POST /api/owner/listings` (create) |
| - `POST /api/owner/listings/{id}/publish` |
| - `POST /api/owner/listings/{id}/photos` (multipart) |
| - `DELETE /api/owner/listings/{id}/photos/{photoId}` |
| **UI States** | `loading`, `ready`, `saving`, `error`, `notFound`. |
| **Acceptance Checklist** |
| - Navigator shows editor when a valid listing ID is supplied. |
| - Missing or unauthorized ID → `notFound` state with friendly message. |
| - All required fields are validated client‑side (non‑empty, price ≥ 0, total_slots > 0). |
| - "Publish" button calls `/publish` and updates status badge. |
| - Photo upload validates MIME type & size, displays preview, and adds entry to photos list. |
| **Source Tags** | Component: `frontend/src/app/features/owner-identity/listing-editor/listing-editor.component.ts`; Guard: `ownerGuard`; API spec: `openapi-owner.yaml`. |

---

## 5. Role‑Action Matrix

| Role | Page / Action | Allowed? |
|------|---------------|----------|
| **Anonymous** | `/auth/login` (view) | ✅ |
| **Anonymous** | `/auth/login` (submit) | ✅ |
| **Tenant** | `/owner/dashboard` | ❌ (redirect to `/owner/required`) |
| **Tenant** | `/owner/listings/*` | ❌ |
| **Owner** | `/owner/dashboard` | ✅ |
| **Owner** | `/owner/listings/*` (edit/create) | ✅ |
| **Owner** | `/owner/required` (become‑owner) | ✅ (shows UI) |
| **Admin** | `/admin/overview` | ✅ |
| **Admin** | `/owner/*` | ✅ (admin bypass) |

*Guard implementations are in the frontend; the backend enforces the same via JWT claims (`is_owner`, `is_admin`).*

---

## 6. Open Items (TODO)

- **Become‑owner endpoint** – not present in current code. `TODO(ask Anoj):` define the API (e.g. `POST /api/owner/become`) or clarify the admin‑approval flow.
- **Guard migration** – guards live under `features/owner-identity/guards/` instead of the shared `core/` as prescribed by `AGENTS.md`. `TODO(ask Anoj):` decide if they should be moved.

---

*All field names match the database columns (see `docs/m2-db-notes.md`).*