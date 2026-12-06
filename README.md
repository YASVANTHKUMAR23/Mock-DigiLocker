# Mock DigiLocker

A NestJS + TypeScript + Express + EJS simulation of **DigiLocker** providing:
1. **Institution & Issuer Management Portal** (session-based auth, separate from trainee OIDC)
2. **Certificate Issuance & Independent Issuer Records** (PDF upload + Academic Certificate XML + status/revocation)
3. **Trainee DigiLocker Portal** (Issued Documents vs. personal Uploaded Documents, consents)
4. **OIDC / OAuth 2.0 Provider** (`oidc-provider` v7.13 with mandatory PKCE S256, `documents:issued:read` scope, opaque access tokens)
5. **Requester Document APIs & Simulated Issuer Pull XML APIs**

> **Simulation Notice:** All institutions (`ISS-001`..`ISS-004`), certificates, and digital signatures in this prototype are simulated for integration testing and demonstration only. This is not an official Government of India DigiLocker service.

---

## Quick Start

```bash
npm install
cp .env.example .env
npm run build
npm run start:dev
```

Server starts on `http://localhost:3001` by default (configurable via `PORT` and `ISSUER_URL`).

---

## Environment Variables

See [`.env.example`](.env.example):

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | HTTP listening port |
| `ISSUER_URL` | `http://localhost:3001` | Public OIDC issuer base URL |
| `DATABASE_PATH` | `./data/mock-digilocker.sqlite` | SQLite database file path (built-in `node:sqlite`) |
| `STORAGE_DIR` | `./data/uploads` | Local directory for stored issued/uploaded files |
| `MAX_UPLOAD_BYTES` | `10485760` | Maximum file upload size (10 MB) |
| `SESSION_SECRET` | *(auto-generated in `./data/oidc-keys.json`)* | HMAC secret for portal session cookies |
| `OIDC_COOKIE_KEYS` | *(auto-generated in `./data/oidc-keys.json`)* | Cookie signing keys for `oidc-provider` |
| `OIDC_JWKS_JSON` | *(auto-generated in `./data/oidc-keys.json`)* | RS256 JWK set JSON for ID token signing |
| `OIDC_REQUESTER_CLIENT_ID` | `capacity-connect` | OIDC `client_id` for Capacity Connect |
| `OIDC_REQUESTER_CLIENT_NAME` | `Capacity Connect` | Display name shown on login & consent pages |
| `OIDC_REQUESTER_AUTH_METHOD` | `none` | `none` (PKCE public), `client_secret_post`, or `client_secret_basic` |
| `OIDC_REQUESTER_CLIENT_SECRET` | *(unset)* | Client secret when using confidential auth method |
| `OIDC_REQUESTER_REDIRECT_URIS` | `http://localhost:3000/api/auth/digilocker/callback,...` | Comma-separated allowed callback URLs |
| `OIDC_REQUESTER_ALLOWED_SCOPES` | `openid,offline_access,profile,email,documents:issued:read` | Allowed scopes for requester client |
| `SEED_ON_START` | `true` | Seed demo institutions, users, and 7 certificate scenarios |
| `DEMO_TRAINEE_PASSWORD` | `Trainee@123` | Password for seeded `trainee01`..`trainee05` |
| `DEMO_ISSUER_PASSWORD` | `Issuer@123` | Password for seeded `issuer01`..`issuer04` |
| `DEMO_ADMIN_PASSWORD` | `Admin@123` | Password for seeded `admin01` |

---

## Seeded Demo Accounts & Institutions

### Simulated Institutions & Issuer Administrators
- **Demo University (Simulated)** — Issuer ID: `ISS-001` (`in.edu.demouniv`), Admin: `issuer01`
- **Demo Training Institute (Simulated)** — Issuer ID: `ISS-002` (`in.org.demotrain`), Admin: `issuer02`
- **Demo Technical College (Simulated)** — Issuer ID: `ISS-003` (`in.edu.demotech`), Admin: `issuer03`
- **Demo Government Department (Simulated)** — Issuer ID: `ISS-004` (`in.gov.demodept`), Admin: `issuer04`

### Trainee DigiLocker Accounts
- `trainee01` (Aarav Sharma) — has Scenario 1 (Original Matching), Scenario 2 (Modified PDF), Scenario 7 (Different PDF bytes / matching fields), plus a self-uploaded personal document.
- `trainee02` (Priya Nair) — has Scenario 3 (Incorrect Student Name on PDF).
- `trainee03` (Rohan Verma) — has Scenario 4 (Incorrect Certificate Number on PDF).
- `trainee04` (Sneha Kulkarni) — has Scenario 5 (Revoked Certificate).
- `trainee05` (Vikram Patel) — has Scenario 6 (Missing Independent Issuer Record).

### Mock Admin Account
- `admin01` — Manage institutions, trainee accounts, OIDC clients, and inspect audit logs at `/admin/login`.

---

## Key Endpoints

### Web Portals (EJS)
- `GET /` — Home page with overview, simulated institutions, and portal links
- `GET /institution/login` — Issuer Administrator login
- `GET /institution` — Institution dashboard & issued certificate list
- `GET /institution/issue` — Issue a new certificate with PDF upload
- `GET /institution/certificates/:id` — Manage certificate status / revoke certificate
- `GET /locker/login` — Trainee DigiLocker login
- `GET /locker` — Trainee dashboard
- `GET /locker/issued` & `GET /locker/uploaded` — Separate Issued & Uploaded document repositories
- `GET /locker/consents` — OIDC sharing & consent history
- `GET /admin/login` & `GET /admin` — Mock Admin portal

### OIDC & OAuth 2.0 Endpoints
- `GET /oidc/.well-known/openid-configuration` — OIDC Discovery
- `GET /oidc/auth` — Authorization Code Flow (PKCE `S256` required; custom scope `documents:issued:read`)
- `POST /oidc/token` — Token endpoint (issues opaque `access_token` + RS256 `id_token`)
- `GET /oidc/me` — OIDC UserInfo endpoint
- `POST /oidc/token/revocation` & `POST /oidc/token/introspection`

### Requester Document APIs (Opaque Bearer Token + `documents:issued:read`)
- `GET /oauth2/2/files/issued` — List authenticated trainee's issued documents (`issuerId`, `doctype`, `status`, `search`, `fromDate`, `toDate`, `page`, `limit`)
- `GET /oauth2/1/file/:uri` — Retrieve issued certificate PDF
- `GET /oauth2/1/xml/:uri` — Retrieve `AcademicCertificateSchema` XML generated from the independent issuer record
- `GET /oauth2/1/user` — Retrieve DigiLocker user summary (`openid` scope)
- `GET /api/v1/documents`, `GET /api/v1/documents/:id`, `GET /api/v1/issuers/:id` — Internal convenience APIs

### Simulated Issuer Pull APIs (`application/xml`)
- `POST /issuer/pulluri` (and `/issuer/:issuerId/pulluri`)
- `POST /issuer/pulldoc` (and `/issuer/:issuerId/pulldoc`)

---

## Testing

```bash
# Build
npm run build

# Unit tests
npm test

# End-to-end & API integration tests
npm run test:e2e
```
