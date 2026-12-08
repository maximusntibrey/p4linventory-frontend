# Payless4Laptops Inventory: frontend

React + TypeScript + Vite, mobile-first. Requirements live in `docs/` (start with `docs/README.md`).

## Status (verified 2026-11-30)

Sprints 1 and 2 are built (MVP `v1.0.0`). Sprint 3 delivers the change requests CR1 to CR9 (generic categories and attributes, final permissions, transfer rejection, scoped audit log, customer info and e-receipts, reports, price ranges and branch overrides, warehouse module). Built so far for the change requests: Category Manager and dynamic item form (F11.1, F11.2); the dynamic item list is partial (F11.3). Everything else (warehouse page, price ranges, sell with customer info, receipts, reports) is planned in `tasks.md` at the workspace root, the only task file. Barcodes are out of scope. API contract 0.11.0 is current (synced 2026-12-04); planned 1.0.0.

## Run it locally (Windows)

1. Install Node.js (version in `.nvmrc`, currently 26) from nodejs.org.
2. In PowerShell, from this folder: `powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1` (copies `.env.example` to `.env`, runs `npm ci` if needed, starts the dev server).
3. Open http://localhost:5173.

Or manually: `npm ci`, `copy .env.example .env`, `npm run dev`.

Node version: `.nvmrc` (26) is the single source. `package.json` engines (`>=26`), the `Dockerfile` (`node:26-alpine`, pinned by digest) and CI (`setup-node` with `node-version-file: .nvmrc`) all follow it; Railway builds from the Dockerfile, so it gets the same Node. Change all together.

### Secret scanning (gitleaks)

- One-time per clone: `pip install pre-commit==4.7.0`, then `pre-commit install` (`scripts/dev.ps1` runs the install when `pre-commit` is on PATH). The hook runs gitleaks v8.30.1 on every commit.
- Manual scan without installing gitleaks (Docker): `docker run --rm -v "${PWD}:/src:ro" ghcr.io/gitleaks/gitleaks:v8.30.1 dir /src --no-banner --redact`. Exit code 1 means a leak.
- CI job `secrets` (`.github/workflows/ci.yml`) scans the full git history with the same pinned version and fails on any finding.
- GitHub push protection is a repository setting, enabled by the owner or admin (not by this repo's files): `gh api -X PATCH repos/OWNER/p4linventory-frontend -f 'security_and_analysis[secret_scanning][status]=enabled' -f 'security_and_analysis[secret_scanning_push_protection][status]=enabled'`; check with `gh api repos/OWNER/p4linventory-frontend --jq .security_and_analysis`.
- A leaked secret is rotated at once and recorded in the Fix log.

### Dependency updates

`.github/dependabot.yml` opens weekly (Monday) PRs for npm (minor/patch grouped), GitHub Actions and the Dockerfile base images (digests stay pinned; Dependabot bumps tag and digest together). One PR per update, `npm run check` must pass.

Modes (set `VITE_API_MODE` in `.env`):

- `mock`: MSW mock responses, no backend needed. Only in dev, and only when set explicitly; a production build is always `real`. It starts like a fresh install (no categories, items or stock, so the first-run screens show); set `VITE_MOCK_DATA=sample` to load the neutral sample set (Category One/Two/Three, Item One/Two, Brand A/B/C).
- `real` (anything else, including unset): in `npm run dev` the browser calls the same origin (http://localhost:5173) and the Vite proxy forwards `/api`, `/media` and `/health` to `VITE_BACKEND_URL` (default `http://localhost:8000`), so no CORS is involved. A production build calls `VITE_API_URL` (Railway sets the backend's public HTTPS origin before building). To test the production-style cross-origin path in dev, set `VITE_API_DIRECT=true` (then `VITE_API_URL` is used and the backend must allow the origin in its CORS settings).
- The backend must trust the dev origin for CSRF: its `CSRF_TRUSTED_ORIGINS` has to include `http://localhost:5173` (and `http://127.0.0.1:5173` if you browse that address).

## Commands

| Command                                  | What it does                                                                                                                                                                                                                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                          | The one check: eslint (+a11y), prettier, tsc, vitest, contract drift, npm audit (high+), build + dist check                                                                                                                                                     |
| `npm run e2e`                            | Playwright smoke tests against `vite preview` (needs `npx playwright install chromium` once); includes `e2e/mock-responsive.spec.ts` (every route at 360, 390, 768, 820 and 1024 px in mock mode: no sideways scroll, 44 px targets, navigation reachable, axe) |
| `npm run contract:sync -- <path-or-url>` | Copy the published OpenAPI file into `contract/` and regenerate the client                                                                                                                                                                                      |
| `npm run contract:gen`                   | Regenerate `src/api/schema.d.ts` from `contract/openapi.yaml`                                                                                                                                                                                                   |

The typed API client is generated from the contract only; never hand-write API types.
