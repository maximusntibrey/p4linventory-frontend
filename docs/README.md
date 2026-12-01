# Inventory & Warehouse System

## Project Overview

A web system for Payless4Laptops that tracks inventory across one central warehouse and several branches, records stock movements and sales, and controls who can see and do what.

## Verified status (2026-11-30)

- Sprints 1 and 2 (MVP `v1.0.0`, `v1.0.1`) are built and verified; production on Railway still runs `v1.0.0` / `v1.0.1`.
- Sprint 3 (Days 11 to 15) delivers every change request CR1 to CR9 and is in progress: F11.1 and F11.2 are done, F11.3 is partial, everything else is planned. The Day 11 work is pushed on `sprint/3-cr-implementation` but not merged.
- The built frontend still contains pre-change parts: a fixed Brand field, a single selling price, a "Cancel" sale action, shortfall screens, no customer data, no receipts, no reports, a `/warehouse` placeholder. They are re-planned in Sprint 3 (see [2-Frontend-Requirements.md](2-Frontend-Requirements.md) section 5).
- API contract 0.9.0 is current and identical to the backend copy. Planned: 0.10.0 (Sprint 3, F14.2) and 1.0.0.

## Document Map

Every project document is a Markdown file in this folder. **Order of precedence:** the change requests (CR1 to CR9, 2026-11-30) win over everything; then files 1 to 4; files 5 and 6 are background and are marked superseded where they conflict. The only task file is `tasks.md` at the workspace root (it is not copied into this repo); this repo's docs cite its task IDs (`F14.7`, `B13.14`, ...) and decisions D1 to D22. `SKILLS.md` follows files 1 to 4.

| File | What it covers | Status |
|---|---|---|
| [1-Overview-and-Sprints.md](1-Overview-and-Sprints.md) | Shared decisions, roles (CR2), the API contract, the 11-sprint plan and release tags | Current (CR-updated) |
| [2-Frontend-Requirements.md](2-Frontend-Requirements.md) | Full CR9 screen list with status, definition of finished, navigation, frontend tests and plan (`p4linventory-frontend`) | Current (CR-updated) |
| [3-Backend-Requirements.md](3-Backend-Requirements.md) | Generic categories, permission matrix, price ranges, warehouse, transfers, sales, receipts, reports, audit access (working copy of the backend's file) | Current (CR-updated) |
| [4-DevOps-Requirements.md](4-DevOps-Requirements.md) | Environments, Railway hosting, CI/CD, backups, scheduler, storage, email, PDF, migration approval gate, security headers, releases (working copy) | Current (CR-updated); hosted backups still open (O3.7) |
| `tasks.md` (workspace root) | The only task file: enforced rules, every step for Sprints 1 to 11, verified status, decisions D1 to D22 | Current, not copied into this repo |
| [SKILLS.md](SKILLS.md) | Technical standards, coding rules, AI agent rules, install register, glossary | Current, derived from 1 to 4 |
| [PROJECT_GAPS_AND_ACTIONS.md](PROJECT_GAPS_AND_ACTIONS.md) | Open decisions and gaps found across the documents, with recommended answers | Open items |
| [5-Detailed-Requirements.md](5-Detailed-Requirements.md) | Earlier detailed requirements (11 November 2026) | Background, superseded by change requests where marked |
| [6-Functional-Workflow-Specification.md](6-Functional-Workflow-Specification.md) | Original workflow specification: workflows, GRN and transfer fields, stock rules, Django app layout | Background, superseded by change requests where marked |

## Business Objectives

- Know exactly how much of each item is at the warehouse and at each branch
- Move stock from the warehouse to branches, and later between branches, with a clear trail and handling of shortfalls
- Record sales so stock reduces automatically
- Give every action an owner, a time and a branch
- Show stock and the maximum price on the company website through a read-only API (Sprint 10)

## Technology Stack

**Backend:** Python with Django and Django REST Framework  
**Database:** PostgreSQL  
**Frontend:** React  
**Frontend tooling (verified in code):** React 19, TypeScript, Vite, React Router, TanStack Query, react-hook-form with zod, openapi-typescript client, MSW mocks  
**Styling and icons:** MUI 9 (Mantis template shell) with the project design tokens, Bebas Neue and Inter via `@fontsource`, simple labelled icons (`@ant-design/icons` in code today; see `DESIGN-SYSTEM.md`)  
**API style:** REST over JSON, versioned URLs, session-based login  
**API contract:** OpenAPI document published by the backend (generator `drf-spectacular`, proposed)

Approval status of each choice is in `SKILLS.md`, Technology Stack.

## Architecture

The project consists of two independent repositories with one OpenAPI contract:

- **`eqp4l-backend`:** Django REST API (business logic, validation, permissions)
- **`p4linventory-frontend`:** React frontend (UI, navigation, API consumption)

Both live under the GitHub user `maximusntibrey` and are built and deployed separately. The OpenAPI document is the only link between the two repositories, ensuring consistency and preventing duplication of business rules.

## Development Approach

1. **Two independent repositories** - Backend and frontend are separate projects
2. **Backend owns business logic** - All validation, permissions, and data operations happen in Django
3. **Frontend depends on backend API** - React components built from API field definitions
4. **Mock responses first** - Frontend development starts with mock responses until real backend exists
5. **API contract first** - OpenAPI document published before frontend development

## Key Features

### User Roles and Permissions

- **Super Admin:** Full access to everything, every branch
- **Warehouse Admin:** Categories, attributes, items, price ranges, warehouse (intake, adjust, assign), stock reports, sees cost; does not sell
- **Branch Admin:** Runs one branch: approves or rejects receipts, assigns own stock to another branch, sells, voids own-branch sales, own-branch reports, price change requests, no cost
- **Front Staff:** Selects a branch after login, sells and shares e-receipts at that branch, finds items, no cost, no audit, no reports

The full CR2 matrix is in [3-Backend-Requirements.md](3-Backend-Requirements.md) section 2 and the UI view per role in [SKILLS.md](SKILLS.md).

### Core Operational Processes

Built (verified): goods receipt, dispatch, branch receiving, shortfall resolution, sales with cancel, cross-branch lookup, CSV import, activity log. Planned in Sprint 3 (change requests, task IDs in `tasks.md`):

1. **Generic categories and attributes** (CR1): Category Manager, Attribute Manager, dynamic item form and list
2. **Price ranges and branch overrides** (CR6, CR8) and price change requests (P2)
3. **Warehouse module** (CR7): warehouse page, intake into unassigned stock, assign to several branches, adjustments, movement history
4. **Receipt approval and rejection** (CR3): rejection returns stock to the sender
5. **Sales with customer details** and a price per line within the range (CR5a, CR8)
6. **E-receipts** (CR5b): PDF, email and secure-link share, public receipt page, void by reversal
7. **Reports** (CR5c): sales and stock per role, scheduled history and on-demand
8. **Scoped audit log** (CR4)
9. **Notifications** (single in-app system)
10. **Cross-Branch Lookup:** other branches show quantity and the maximum price only

## Repository Structure

Each repository is separate. The layouts below are the planned top level of each.

```
eqp4l-backend/                   # Django REST API
├── eqp4l/                       # Django project settings
├── accounts/                    # Users, login IDs, authentication
├── roles/                       # Roles, permissions, default workspace
├── branches/                    # Branch locations
├── branch_access/               # Temporary branch access requests, switch log
├── inventory/                   # Items, user-defined categories and attributes, price ranges, stock balances
├── warehouse/                   # Suppliers and goods receipts (GRN)
├── transfers/                   # Dispatches, branch transfers, receiving, discrepancies
├── sales/                       # Sales, customers, receipts, void
├── stock_ledger/                # Append-only stock movement records
├── approvals/                   # Approval requests and decisions
├── notifications/               # In-app notifications
├── reports/                     # Dashboards, reports, exports
├── audit/                       # Append-only audit trail
├── README.md, SKILLS.md, tasks.md, RUNBOOK.md, .env.example
├── requirements.txt
└── pyproject.toml

p4linventory-frontend/           # React app
├── src/
│   ├── components/              # Shared UI kit
│   ├── pages/                   # Feature folders: sell, receiving, items, users, ...
│   └── services/                # Generated API client
├── public/                      # Static assets
├── README.md, SKILLS.md, tasks.md, .env.example
└── package.json, vite.config.ts
```

The project documents in this folder are copied into both repos (step G.3 in `tasks.md`).

## Getting Started

### Prerequisites

- Git 2.29 or higher
- Python 3.12+ (for backend)
- Node.js LTS (for frontend)
- Docker and Docker Compose (local backend and PostgreSQL)

### Setup

1. **Clone both repositories**:
   ```bash
   git clone https://github.com/maximusntibrey/eqp4l-backend.git
   git clone https://github.com/maximusntibrey/p4linventory-frontend.git
   ```

2. **Set up git identity** in each repository (locally, never globally):
   ```bash
   git config user.name "maximusntibrey"
   git config user.email "maximuslambertntibrey.mln@gmail.com"
   ```

3. **Backend setup** (`eqp4l-backend`):
   - Copy `.env.example` to `.env` and fill in local values (never commit `.env`)
   - Start PostgreSQL with the repo's Docker Compose file (step O1.2)
   - Install Python dependencies, run migrations, load seed data
   - Start the Django server

4. **Frontend setup** (`p4linventory-frontend`):
   - Copy `.env.example` to `.env`
   - Install Node.js dependencies
   - Generate the API client from the OpenAPI contract
   - Start the Vite development server

The Docker Compose file for local work lives in `eqp4l-backend` and runs Django and PostgreSQL. The frontend runs with the Vite dev server (DevOps section 2). Passwords and secrets come from `.env`, never from the compose file.

## Development Workflow

| Sprint | Days | Goal | Release |
|---|---|---|---|
| 1 | 1 to 5 | Setup, login, users and branches, items and stock, warehouse flow | `sprint-1-demo` (no release) |
| 2 | 6 to 10 | Sales, find, CSV import, dashboard and activity log, hardening, deployment | `v1.0.0` (MVP) |
| 3 | 11 to 15 | All change requests CR1 to CR9 (in progress) | `v1.1.0` |
| 4 | 16 to 20 | Branch-level adjustments and reversals, notification centre, reminders | `v1.2.0` |
| 5 | 21 to 25 | Branch access requests, SA-only multi-role assignment, security review | `v1.3.0` (Phase 1 complete) |
| 6 | 26 to 30 | Split payments, daily close, partial returns and refunds | `v2.1.0` |
| 7 | 31 to 35 | Role dashboards, sales history filters, price history and activity history | `v2.2.0` |
| 8 | 36 to 40 | Extended reports: ageing, valuation, margin | `v2.3.0` |
| 9 | 41 to 45 | Audited exports, structured logging, media policy | `v2.4.0` |
| 10 | 46 to 50 | Website integration: hashed API keys, rate limits, caching | `v2.5.0` |
| 11 | 51 to 55 | Inspection and grading, supplier records, final hardening | `v2.6.0` (Phase 2 complete) |

No calendar dates are attached. Each sprint ends with the frontend running against the real backend on staging. The step-by-step list is in `tasks.md`.

## Testing

Run tests for both repositories with the repo's single check command (lint, type check, security scan, tests, build):

**Backend tests:**
```bash
cd eqp4l-backend
echo "Waiting for PostgreSQL..."
while ! pg_isready -h localhost -p 5432; do
    sleep 1
done
make check    # or pytest for tests only
```

**Frontend tests:**
```bash
cd p4linventory-frontend
npm run check  # or npm test for tests only
```

**Smoke tests (after every staging and production deployment, DevOps section 9):**
1. `/health/` endpoint responds OK
2. Log in as SuperAdmin
3. Open dashboard and item list
4. Stock screen loads
5. Find search returns results, with other branches showing name and quantity only
6. HTTPS, CORS and secure cookie settings are correct
7. No new errors in monitoring after 15 minutes

## Key Rules

1. **Two repositories only** - One frontend, one backend
2. **Backend owns business logic** - Never duplicate rules in frontend
3. **API contract is sacred** - Breaking changes only at sprint boundaries
4. **Append-only history** - No deleting transactions, only adding corrections
5. **Row-level locking** - Single stock service for all operations
6. **Permission enforcement** - Server-side checks for every protected action
7. **Cost visibility** - Only SuperAdmin and Warehouse Admin see costs
8. **Audit trail** - Every action logged with full context
9. **Development gate** - No application code until the owner authorises development (`tasks.md` rule 0.7)

## Issues and Known Limitations

- **Out of scope:** Barcodes and labels. **Not scheduled:**  labels, scanning, per-piece records and serials, POS integration, bundles, stocktake, repair tracking, email/SMS notifications, offline mode (Backend section 14)
- **Open decisions:** listed in `PROJECT_GAPS_AND_ACTIONS.md`. All critical gaps (GAP-C01 to GAP-C08) were answered on 2026-11-18 and development is authorised
- **Hosting:** Railway production and staging are live (O1.1 done). Hosted backups with a restore test are still open (O3.7, O3.9).

## Support

For questions or issues, refer to the project documents in the Document Map above and review `SKILLS.md` for technical standards and conventions.
