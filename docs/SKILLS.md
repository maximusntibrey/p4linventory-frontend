# SKILLS.md: Technical Reference for the Inventory & Warehouse System

> **Document set.** [README](README.md) · [1 Overview and Sprints](1-Overview-and-Sprints.md) · [2 Frontend](2-Frontend-Requirements.md) · [3 Backend](3-Backend-Requirements.md) · [4 DevOps](4-DevOps-Requirements.md) · [SKILLS](SKILLS.md) · [Gaps and actions](PROJECT_GAPS_AND_ACTIONS.md). Tasks, sprints and decisions D1 to D22 are in `tasks.md` at the workspace root (the only task file). Updated 2026-11-30 to the verified state and change requests CR1 to CR9; change requests win over older text.
>
> Section references such as "BE s3.8" use the abbreviations in Appendix C.

## Project Overview

**Purpose:** A web system for Payless4Laptops that tracks inventory across one central warehouse and several branches, records stock movements and sales, and controls who can see and do what.

**Business Objectives:**
- Know exactly how much of each item is at the warehouse and at each branch
- Move stock from the warehouse to branches, and later between branches, with a clear trail and handling of shortfalls
- Record sales so stock reduces automatically
- Give every action an owner, a time and a branch
- Show stock and the maximum price on the company website through a read-only API (Sprint 10)

**Main modules:**
- accounts, roles - Users, login IDs, roles, default workspace
- branches, branch_access - Locations, permanent branch, temporary access requests and switch log
- inventory - Items (SKU), user-defined categories and attribute definitions, price ranges and branch overrides, stock balances (the product and variant split is no longer scheduled)
- warehouse - Intake, assignment to branches, adjustments, movement ledger (CR7); suppliers later (Sprint 11)
- transfers - Dispatches and branch-to-branch transfers, receiving decisions, discrepancies
- sales - Sales with customer details, price per line within the branch range, immutable e-receipts, shares and void or reversal
- stock_ledger - The append-only record of every stock movement
- approvals - Approval requests and decisions
- notifications - In-app notifications
- reports - Dashboards, scheduled and on-demand sales and stock reports with stored history, exports
- audit - The append-only audit trail

**Roles and what each sees and does in the UI (CR2, final matrix; the server enforces it with 403):**
- **Super Admin (SA).** Everything in every branch. Menu includes Items, Categories, Warehouse, Stock, Sales, Reports, Audit log, Users, Branches and Price requests (planned menu; the real `/me` menu per role is verified by X13.1). Manages categories, attributes and items; sets base price ranges and branch overrides; runs warehouse intake, adjustments and assignment; assigns stock between branches; approves or rejects receipts; sells within the range; voids sales; downloads and shares e-receipts for all branches; sees all sales and stock reports; sees the whole audit log with filters; approves or rejects price change requests, including their own. Sees cost.
- **Warehouse Admin (WA).** Manages categories, attributes and items; sets price ranges and overrides; runs intake, adjustments and assignment to branches; approves or rejects price change requests; sees stock reports for all branches and the warehouse; audit log limited to warehouse users. Sees cost. Cannot sell, cannot approve or reject receipts, cannot assign between branches, no sales reports.
- **Branch Admin (BA).** Runs one branch. Sees items, specs and the effective price range of the own branch only (other branches show the maximum); sees stock of own and other branches; sees the warehouse page for the own branch's assignments only; approves or rejects incoming receipts for the own branch (a rejection needs a reason and returns stock to the sender); assigns the own branch's stock to another branch; sells; downloads and shares own-branch e-receipts; voids own-branch sales; sees own-branch sales and stock reports; submits and tracks price change requests for the own branch; audit log limited to own-branch users. No cost, cannot manage items or ranges.
- **Front Staff (FS).** Chooses a working branch after login. Sells at that branch (customer details required, price per line within the range), downloads and shares that branch's e-receipts, sees items, specs, own-branch range and stock of own and other branches. No Warehouse page, no reports, no audit log, no approvals, no void, no cost.
- `central_warehouse` is the all-warehouses role (owner decision 2026-11-30): Super-Admin-level view and management of every warehouse, no selling, no user management; planned in F12.1 (D10); today it is built read-only. Only Super Admins can assign more than one role (planned F23.1).

## Technology Stack

| Layer | Choice | Status |
|---|---|---|
| Backend | Python with Django and Django REST Framework | Approved |
| Database | PostgreSQL | Approved |
| Frontend | React | Approved |
| Frontend tooling | TypeScript, Vite, React Router, TanStack Query, react-hook-form with zod | Proposed |
| Styling and icons | Verified in code: MUI 9 (Mantis template shell) with project design tokens, `@fontsource` fonts, `@ant-design/icons`. The earlier Tailwind and Lucide proposal was not adopted | Built |
| API style | REST over JSON, versioned URLs, session-based login | Approved |
| API contract | OpenAPI document, published by the backend first | Approved (OVR s3); generator drf-spectacular [P] |
| Tests | pytest with pytest-django and factory-boy; Vitest, React Testing Library, Playwright, axe | Proposed |
| Quality tools | ruff, mypy or django-stubs, bandit, pip-audit; ESLint, Prettier, npm audit | Proposed |
| Hosting | Railway (production and staging live); uploads on a Railway Volume | Decided (O1.1 done) |
| Error monitoring | Sentry on both sides | Proposed (BE s11 requires "error monitoring"; DEVOPS s8) |

## System Architecture

**Two repositories, one contract.** `eqp4l-backend` (Django) and `p4linventory-frontend` (React) are built and deployed separately. The OpenAPI document is the only link.

```
Browser (React)  --HTTPS, session cookie, JSON-->  Django REST API  -->  PostgreSQL
      |                                               |  |  |
      |  generated types and mocks                    |  |  +-- object storage (images, documents) [P]
      +----------- OpenAPI contract <-----------------+  +----- scheduled jobs (reminders, backups) [P]
```

**Component responsibilities:**
- **Frontend:** Shows what the API allows, reports what the API rejects. Never decides a business rule and never duplicates one. Menus and buttons are built from the user's permissions returned by the API. Item forms are built from field definitions returned by the API.
- **Backend:** Enforces every rule: permissions, branch scope, stock validation, approvals, audit. Returns data and plain-language errors that name the field at fault. Never depends on how screens look.
- **Stock service:** One service performs every stock change, inside a database transaction with row-level locks, and writes the ledger entry in the same transaction. No other code touches balances.
- **Audit service:** Writes append-only audit events for every important action.

## Coding Standards

**Backend (Django):**
- One Django app per module. Business rules live in service functions, not in views, serializers or models' `save()`.
- Views are thin: authenticate, check permission, call a service, return a serializer.
- Names: `snake_case` for Python, `PascalCase` for classes, plural nouns for URL collections, singular for model names.
- Use a custom user model from the first migration.
- Never write raw SQL for business logic. Use the ORM, with `select_for_update()` for stock rows.
- Every public function that changes data has a docstring naming the rule it enforces and the audit event it writes.

**Frontend (React with TypeScript):**
- Feature folders by screen group (`sell`, `receiving`, `items`, `users`). Shared UI components in one place (UI kit).
- Typed API client generated from the OpenAPI document. Do not hand-write request types.
- One component per task screen. One primary button per screen.
- No business logic in components. If you are about to write "if the role is X then...", stop: the API must tell the screen what is allowed.
- Every icon has a visible text label.

## Database Standards

- **Custom user model** with a unique, immutable login ID.
- **Roles** by many-to-many assignment or a dedicated user-role model. **Permanent branch** stored separately from **temporary branch access grants**.
- **Append-only tables.** The stock ledger and the audit trail accept inserts only. No application role can update or delete them. Corrections are new rows linked to the original.
- **No deleting history.** Items with transactions are Discontinued, not deleted. Deactivated users and branches keep their records. Images with history are hidden, not deleted.
- **Transactions and locks.** Every multi-step stock operation runs in one transaction with row-level locking. Duplicate submissions are blocked with idempotency keys or unique operation references.
- **No negative stock** unless an explicit exception policy exists.
- **Timestamps** are timezone-aware, stored in UTC and shown as Africa/Accra. Storing in UTC is proposed.
- **Audit fields** on editable records: created by, created at, last changed by, last changed at.
- **Money** is a fixed-point decimal in GHS with two decimal places. Never floating point.
- **Quantities** are positive whole numbers unless the unit of measure allows decimals.
- **Migrations** are committed with the code and never edited after they are applied anywhere. Add a new migration instead.
- **Keys.** Internal primary key type and public reference formats for SKU, GRN, transfer, sale, receipt and request numbers are open. Only SA-0001 and USR-0001 are given as examples.
- **Stock buckets** (on hand, reserved, in transit, quarantined or damaged, available) are named in BE s3.8, and posted to the ledger as in SPEC s11.2 (decided 2026-11-18): dispatch moves quantity from available to reserved at the sender and marks it in transit; receipt clears the reservation and credits the destination's on hand with the approved quantity only. Available equals on hand minus reserved. How the buckets are stored is set in the ERD.
- **Ready for per-unit tracking later (GAP-C02, decided 2026-11-18).** Stock stays at SKU-and-location level. Every stock ledger row carries a stable source reference and line ID, so a unit reference can be added later as a new optional link. No unit, barcode or serial tables are built now.
- **Entity relationships.** No ERD exists. The ERD is a Sprint 1 Day 1 deliverable and must be approved before migrations are written.
- **Retention and deletion** of personal data, logs and backups: open.

## Authentication and Authorization

**Login.** Users sign in with their login ID and password. Super Admins use SA-0001 style IDs. All other users use USR-0001 style IDs. IDs are system-generated, never changed and never reused.

**Accounts.** Create, edit, activate, deactivate and suspend accounts. Reset credentials. View last login, session history and activity. Deactivation keeps history.

**Roles.** Super Admin, Warehouse Admin, Branch Admin, Front Staff. One account per person. Only Super Admins can assign more than one role to a user.

**Branch rules.**
- Front staff choose a working branch after login. Every request then uses that branch. They can switch during the day and each switch is logged.
- Other users have one permanent branch. Working at another branch needs an approved request with a reason, approved by the destination Branch Admin or a Super Admin.
- Combined roles: a user with more than one role switches between them. Switching changes the whole view (menu, home dashboard, screens) to the selected role, the server applies only that role's permissions, and each switch is logged.
- Per-person permission grants for prices and receiving are removed by CR2 (D12): `manage_prices` can no longer be granted to Branch Admin or Front Staff and Front Staff cannot approve receipts. The permission matrix is the CR2 matrix in [3-Backend-Requirements.md](3-Backend-Requirements.md) section 2.
- Cross-branch stock lookup: any logged-in user may see other branches' quantity for an item, branch name and quantity only. This is an explicit exception to branch isolation.

**Enforcement.** Every protected action is checked on the server against role, active branch and any approved access. Use permission classes plus service-layer checks for critical operations.

**Approvals.** A requester cannot approve their own request. A Super Admin can, and each self-approval is flagged in the audit trail.

## Business Rules

Only rules approved in the current documents are listed as approved. Anything marked open is not implemented until the owner answers.

**Locations and branches**
- One central warehouse and multiple branches. Each location holds its own stock balances.
- Branches can be activated and deactivated. Deactivation keeps history.
- Assigning warehouse stock to branches: Super Admin and Warehouse Admin. Assigning stock between branches: Super Admin, and Branch Admin for the own branch's stock only (D11). Warehouse Admin and Front Staff cannot assign between branches.

**Items**
- **Categories are user-defined (CR1).** No hard-coded categories, sub-types, brand, condition or grade lists; nothing is seeded. Super Admin and Warehouse Admin manage categories and attribute definitions (label, auto key, type, required, unit, options, searchable, show-in-list, order, help text). Brand, type, model and specs are ordinary attributes. A category with items is deactivated, never deleted.
- Item status is Draft, Active or Discontinued. Only Active items can be received, assigned or sold.
- Item core: name, SKU, category, status, base price range, pictures and notes, plus category attributes validated on the server. Pictures are optional until F15.14 decides otherwise (UNKNOWN).
- Items with transaction history cannot be deleted. Edits are audited with before and after values. Duplicate warnings fire on matching SKU or near-identical name and model.
- Stock is a quantity per SKU at each location. Individual pieces are not tracked.

**Pricing**
- **Price ranges (CR6, CR8).** Every price has a minimum and a maximum (0 < min <= max); the maximum is the list price and there is no separate price. A base range applies to all branches; Super Admin and Warehouse Admin add branch overrides (reason required). The effective range (override, else base) is used everywhere. Super Admin and Warehouse Admin see all ranges; Branch Admin and Front Staff see only the own branch's effective range; other branches show the maximum only; the public API returns the maximum only. A sale line outside the effective range is rejected for every role.
- Price changes are audit-logged. Price change requests (Branch Admin proposes for the own branch, Super Admin or Warehouse Admin decides, one pending per item per branch) are P2 (CR6b). Price history screens and the below-cost warning belong to Sprint 7 and later.
- Cost is recorded at warehouse receipt. Average cost is used for valuation and margin.

**Warehouse receiving**
- A receipt records supplier, items, quantities and cost, and gets a unique reference. Balance and ledger entries commit together. Duplicate submission is blocked. Receipts are never silently edited.

**Transfers**
- Warehouse intake creates unassigned stock; Super Admin or Warehouse Admin assigns it to one or more branches in one action (over-assignment blocked). Branch Admin starts a branch-to-branch transfer of the own branch's stock, with a reason.
- The system validates available stock. The stock stays with the sender and shows as in transit until the receiving Branch Admin approves. In-transit stock cannot be sold by the sender or the receiver.
- The receiving Branch Admin (or Super Admin) enters the quantity that arrived and approves, or rejects with a reason. Only approved quantities are credited. The sender, Warehouse Admin and Front Staff cannot approve receipt.
- **Rejection (CR3):** a rejection returns the stock to the sender (warehouse for warehouse-to-branch, sending branch for branch-to-branch), status Rejected, reason required, audit-logged. Rejected stock no longer stays reserved as a discrepancy.
- Partial or short receipts keep the manual resolution path (return to sender, confirmed loss, recorded damage) for now (D13). Any admin role resolves within its allowed branches; Front Staff cannot.
- Transfers not confirmed within a set time (suggested 48 hours) trigger a reminder and appear as overdue.

**Sales**
- Sales are recorded in the branch the user is working in (Super Admin, Branch Admin own branch, Front Staff at the selected branch; Warehouse Admin cannot sell). The system blocks a sale when any quantity exceeds stock available at that branch.
- The line price is prefilled with the branch maximum; the seller may lower it within the effective range (CR8). Entered against list price and blocked attempts are audit-logged.
- Payment methods: cash, mobile money, card, and split payments. Methods are configurable.
- Customer name and contact are required on every sale, email is optional but prompted (CR5a, D4). Customer details are visible only to roles that can view the sale; changes are audit-logged; consent wording and retention follow the Ghana DPA 2012 (D17, retention UNKNOWN).
- Discounts only by a role with discount permission, with a mandatory reason and a recorded limit.
- Sale confirmation, stock deduction, ledger entry and audit event succeed or fail together.
- Completed sales are never edited in place. Super Admin and Branch Admin (own branch) can void or reverse with a reason, which issues a new receipt or credit note (CR5b). Refunds and exchanges follow in Sprint 6. Every sale has an immutable e-receipt with a unique sequential number (D5), PDF download, email share and a secure expiring revocable link to a mobile-friendly public page; a receipt never shows the minimum price.
- Daily close: each branch reconciles cash and mobile money totals with recorded sales; variances are logged.

**Adjustments and reversals**
- Warehouse adjustment types (CR7): damage, loss, found, count, reason mandatory, append-only, Super Admin and Warehouse Admin. Other types (expired, entry correction, restockable return) and branch-level adjustments come in Sprint 4. Every adjustment has a mandatory reason and approval where policy requires.
- A reversal is a separate compensating movement linked to the original, which stays visible.

**Notifications.** One in-app system (D14), optional email later. Events: assignments and incoming transfers, decisions, price change requests, low stock, discrepancies, overdue transfers and pending approvals. Notifications never grant permissions or approve anything.

**Audit (CR4).** Append-only and read-only for everyone. Access: Front Staff none (403), Branch Admin own-branch users, Warehouse Admin warehouse users, Super Admin all with filters (job type or role, date range, branch, action type, user); scope is applied in the backend query. Each event records user ID, role and workspace, active branch, action, reference, previous and new values, timestamp and IP or device. Events include category, attribute, item, price and range changes, warehouse intake, adjustment, assignment, receipt and rejection, sales (entered against list price, blocked attempts), receipt downloads and shares, report generation and downloads, price change requests, user changes, logins, role changes and exports.

**Reports (CR5c).** Sales and stock reports, scheduled daily, weekly and monthly plus on demand, stored immutably with downloadable history in PDF and CSV or Excel. Super Admin all branches; Branch Admin own branch, sales and stock; Warehouse Admin stock only (all branches and warehouse); Front Staff none.

**Website API.** Read-only: product search and filter by category and searchable attributes, product detail, availability by branch and the branch maximum price. Secured by API key with rate limits. Exposes no costs, customers, sales data or minimum price.

## Workflow Implementation Standards

**Status vocabularies** (use these exact words in the database, API and screens).

| Object | Statuses | Source |
|---|---|---|
| Item | Draft, Active, Discontinued | BE s3.2 |
| Transfer | Draft, Dispatched, In transit, Partially received, Completed, Rejected (stock returns to the sender, CR3), Under investigation | SPEC s5.4, decided 2026-11-18, revised by CR3 |
| Branch access request | Pending, Approved, Rejected, Expired, Revoked | SPEC s3.3 |
| Sale | Completed, Cancelled, Refunded, Exchanged (built today). After CR5b a void or reversal replaces plain cancel; exact words UNKNOWN until contract 0.10.0 | Decided 2026-11-18, to be revised by B14.14 |
| Account | Active, Pending activation, Suspended, Deactivated | Proposed from SPEC s2.1, s2.5 |

**Rules for every workflow:**
1. Define the starting point, who starts it, the permission required, the preconditions, the main path, the decisions, the rejection path, the error path, the notifications, the data changes, the final state and the audit event before writing code.
2. Status changes happen only through service functions that check the allowed transitions.
3. A process that changes stock, writes a ledger entry and writes an audit event does all three in one transaction.
4. Approval workflows record requester, approver, decision, reason and time. The requester cannot approve their own request, except a Super Admin, which is flagged.
5. Rejections keep the original data visible and record a reason. Nothing is deleted.
6. Reversals and corrections create new linked records. Never edit a confirmed transaction.
7. Every state-changing request is safe to retry. Send and honour an idempotency key.
8. Notifications are side effects. A failed notification never rolls back a stock change. They never grant permission.
9. Every workflow has a documented failure case: what the user sees and what state the data is left in.

## API Development Standards

- **Contract first.** The backend publishes the OpenAPI document on Sprint 1 Day 1 and keeps it current. The frontend builds on it with mock responses. Changing the contract: propose, agree with the owner, update the contract file, then adjust both sides. Breaking changes only at a sprint boundary.
- **Versioned URLs.** Pattern `/api/v1/<plural-noun>/`.
- **Methods.** GET reads and never changes data. POST creates or performs an action. PATCH changes part of a record. DELETE is rarely used because history is kept.
- **Session login.** Authenticate by session cookie.
- **Lists are paginated.**
- **One error format** with plain-language messages naming the field at fault.
- **Validation.** Every request is validated by the backend. Never trust the client for permissions, prices, branch or quantities.
- **Permissions.** Each endpoint declares the permission it needs. The response never includes data the user may not see (for example cost).
- **Field definitions.** The API returns the field definitions for each item category so forms are built from them.
- **Idempotency.** State-changing endpoints for receipts, dispatches, transfers and sales accept an idempotency key.
- **Performance.** Search and the product list respond in about two seconds under normal load.
- **Website API.** Separate, read-only, API key and rate limits, no costs, customers or sales data.

## Security Standards

All of these are approved unless marked proposed.

- **Passwords** are hashed. Use a modern algorithm such as Argon2.
- **Sessions** are secure and expire. Cookies are secure and HTTP-only. HTTPS everywhere.
- **Rate limiting** on login. Failed and successful logins are logged.
- **Server-side permission checks** on every protected action. Never rely on the frontend.
- **Input.** Validate type, length and range on every field. Use the ORM and parameterised queries. Escape output (React does this by default; never use `dangerouslySetInnerHTML` with user data). Validate uploaded file type and size on the server, and do not trust the file name.
- **Secrets** never go in code or git. They live in environment variables or the host's secret store. `.env` is git-ignored.
- **Sensitive data.** Cost is visible only to Super Admin and Warehouse Admin. Cross-branch lookup shows branch name and quantity only. The website API shows no costs, customers or sales.
- **Personal data.** Customer name and phone, staff details and IP addresses: protect and limit. Retention rules: open.
- **Audit.** Audit trail and ledger are append-only. Exports are audited.
- **Dependencies.** Pin versions, scan for known problems before every release, update one dependency at a time.
- **Unauthorised operations.** A user must never be able to: act outside their role, see another branch's data (except the lookup), approve their own request (except Super Admin, flagged), edit the ledger or audit trail, or change cost or price without permission.

## Testing Standards

**Required areas:** role permissions, branch isolation (with the cross-branch lookup exception), partial receiving, transfer discrepancies, stock concurrency, reversals, audit immutability.

**Test types:**
- **Unit tests** for service functions: stock service, ID generator, validation rules, price and cost calculations.
- **Integration tests** for each API endpoint: allowed role succeeds, every other role is refused, wrong branch is refused, bad input returns the standard error.
- **Workflow tests** for each complete flow: receive, dispatch, branch receive (all, partial, reject), discrepancy resolution, sale, cancel, adjustment, access request. Check balances, ledger rows and audit events after each.
- **Permission tests** as a matrix: every role against every protected endpoint. The matrix comes from the approved permission table.
- **Concurrency tests:** two simultaneous sales or dispatches of the last unit. Exactly one succeeds.
- **Regression tests:** the full suite runs on every pull request. A bug fix includes a test that failed before the fix.
- **Frontend:** component tests for the item form and validation, lists and filters, the sell flow and the receiving flow; end-to-end smoke test against staging; UI checks for 360 px width, labelled icons and keyboard-only use.
- **Acceptance tests:** measurable pass or fail scripts for each release.

## Development Rules for AI Agents

These are mandatory.

1. **Check the development gate.** Read tasks.md rule 0.7 and the status of the critical gaps in PROJECT_GAPS_AND_ACTIONS.md. If development is not authorised, write no application code.
2. **Inspect before changing.** Always read the existing code and the files you will touch before modifying them.
3. **Read the requirements.** Before implementing a feature, read the relevant sections of the requirements documents (files 1 to 4), this file, and the matching step in tasks.md.
4. **Never invent business rules.** If a rule is missing, vague or tagged open, stop, add a line under "Open questions" in tasks.md, and ask the owner.
5. **Flag incomplete requirements before implementing**, not halfway through.
6. **Never bypass permissions.** No shortcut, backdoor, debug switch or temporary override that skips a permission, branch or approval check.
7. **Never duplicate existing functionality** without writing down why. Reuse the stock service, the audit service and the shared UI components.
8. **Never make unrelated changes.** One purpose per branch and pull request.
9. **Never remove existing functionality** without the owner's authorisation.
10. **Keep modules consistent** with the approved architecture. A new app, table or endpoint that is not in the plan needs approval.
11. **Update documentation** whenever a change alters documented behaviour: requirements, workflows, API contract, this file.
12. **Test affected workflows** after every change, and run the repo's single check command.
13. **Never claim a feature is complete without evidence:** passing tests, the check command output, and for screens a look at the running page.
14. **Respect the two repositories.** Backend work only in `eqp4l-backend`. Frontend work only in `p4linventory-frontend`. Never edit one while in the other.
15. **Follow the git rules** in tasks.md section 1: identity, branches, one commit per step, pull requests, no force pushes. Fixes, patches and updates follow section 1.7. _(Applied in the end-of-day cycle (owner, 2026-11-23))_
16. **Do not install or add dependencies** that are not vetted. Record every install in Appendix A.
17. **Never expose or log secrets, passwords or personal data.**
18. **Stop and ask** if any of these happens: a rule seems wrong, two documents disagree, a task needs data or access you do not have, a step would delete data, or a change would affect production.

## Project Completion Standards

**A feature is done only when all of these are true:**
1. It matches a written requirement and no unresolved open decision applies.
2. The backend enforces every rule, and the frontend only shows and reports.
3. Tests exist for the happy path, each rejection path, each permission, and each failure path. They were run and passed, and the real output is recorded.
4. The repo's single check command is green (lint, type check, security scan, tests, build).
5. It writes the right ledger and audit entries where relevant.
6. Documentation is updated: requirements, workflow, API contract, this file, tasks.md ticks.
7. For screens: works at 360 px, tap targets at least 44 px, every icon labelled, keyboard use works, status not shown by colour alone.
8. The change went through a pull request, was merged by the rules in tasks.md section 1, and the step was ticked in the same pull request.

## Appendix A: Install register

One register per repository. Record every tool, package and skill installed. Nothing is installed without vetting (tasks.md 2.1). Frontend packages were registered in the Day 1 end-of-day cycle (FIX-2, 2026-11-23).

| Date | Repo | Name | Version | Purpose | Vetted by | Notes |
|---|---|---|---|---|---|---|
| 2026-11-23 | p4linventory-frontend | @eslint/js | 9.39.5 | ESLint core rules (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @fontsource/bebas-neue | 5.3.0 | Self-hosted Bebas Neue (display font, CLAUDE.md decision) | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @fontsource/inter | 5.3.0 | Self-hosted Inter (body font, CLAUDE.md decision) | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @playwright/test | 1.65.1 | End-to-end and 360 px layout tests | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @tailwindcss/vite | 4.3.5 | Tailwind Vite plugin (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @tanstack/react-query | 5.108.4 | Server-state cache for API calls | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @testing-library/react | 16.3.3 | Component tests | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @types/node | 26.6.6 | Node types for config and scripts (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @types/react | 19.3.0 | React types (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @types/react-dom | 19.3.0 | React DOM types (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | @vitejs/plugin-react | 6.3.0 | Vite React plugin (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | axe-core | 4.14.1 | Accessibility engine used by vitest-axe | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | eslint | 9.39.5 | Linting | Day 1 end-of-day cycle; npm audit (high+) in check | Owner approved 2026-11-23: deprecated 9.39.5 accepted until eslint-plugin-jsx-a11y supports ESLint 10. Exact version pinned. |
| 2026-11-23 | p4linventory-frontend | eslint-plugin-jsx-a11y | 6.10.2 | Accessibility lint rules | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | eslint-plugin-react-hooks | 7.1.1 | Hooks lint rules (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | globals | 17.14.0 | Global names for ESLint (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | jsdom | 31.0.1 | DOM for Vitest (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | lucide-react | 1.78.0 | The one icon set (every icon has a text label) | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | msw | 3.0.7 | Mock API from the contract (mock mode and tests); dev only, never in production output | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | openapi-typescript | 7.13.0 | Generates the typed client and runs the drift check | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | prettier | 3.10.1 | Formatting | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | react | 19.3.1 | UI library | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | react-dom | 19.3.1 | React DOM renderer | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | react-hook-form | 7.92.0 | Forms | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | react-router-dom | 7.18.6 | Routing | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | tailwindcss | 4.3.5 | Styling with the orange accent tokens | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | typescript | 5.9.3 | Type checking | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | typescript-eslint | 8.73.0 | TypeScript lint rules (supporting) | Day 1 end-of-day cycle; npm audit (high+) in check | Supporting package; owner approved 2026-11-23 (tasks.md decision log). Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | vite | 8.3.8 | Dev server and build | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | vitest | 5.1.1 | Unit and component test runner | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | vitest-axe | 0.1.0 | Accessibility assertions in tests | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-23 | p4linventory-frontend | zod | 4.6.7 | Client-side input validation (hints only; the server decides) | Day 1 end-of-day cycle; npm audit (high+) in check | In tasks.md section 2 list. Exact version pinned in package.json and lockfile. |
| 2026-11-24 | p4linventory-frontend | (none) | n/a | Day 3 F3.1 to F3.4 installed no package | `npm audit` 0 vulnerabilities in check | Built with react-query, react-hook-form, lucide-react, msw and Playwright already registered above. |
| UI run 1 | p4linventory-frontend | @ant-design/colors | 8.0.1 | Ant colour presets used by the Mantis palette | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | @ant-design/icons | 6.2.3 | Icons (Mantis icon set) | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | @emotion/cache | 11.14.0 | MUI styling engine (Mantis) | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | @emotion/react | 11.14.0 | MUI styling engine (Mantis) | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | @emotion/styled | 11.14.1 | MUI styling engine (Mantis) | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | @mui/material | 9.0.1 | Mantis UI foundation | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | @mui/system | 9.0.1 | MUI system (Mantis) | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | @mui/x-charts | 9.2.0 | Dashboard charts (Mantis chart cards) | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | framer-motion | 12.39.0 | Mantis AnimateButton | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | lodash-es | 4.18.1 | Mantis theme override merge | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | prop-types | 15.8.1 | Imported by the vendored Mantis files | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | react-device-detect | 2.2.3 | Mantis SimpleBar wrapper | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | simplebar-react | 3.3.2 | Mantis drawer scrollbar | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | swr | 2.4.1 | Mantis drawer open/closed state (api/menu.js) | Owner decision: Mantis Free template, exact version from the template package.json; npm audit (high+) in check | MIT |
| UI run 1 | p4linventory-frontend | tailwindcss, @tailwindcss/vite, lucide-react | removed | Replaced by MUI/Mantis and @ant-design/icons | Owner decision | Removed in the UI migration (one UI system) |
| 2026-12-07 | p4linventory-frontend | gitleaks | 8.30.1 | Secret scanning in CI (linux_x64 binary, sha256 551f6fc8...470eb verified) and pre-commit hook (O4.1) | Day 16; release checksums from github.com/gitleaks/gitleaks; seeded fake secret blocked (exit 1), repo scan clean | Docker image ghcr.io/gitleaks/gitleaks@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f used for local checks |
| 2026-12-07 | p4linventory-frontend | pre-commit | 4.7.0 | Runs git hooks (developer machine, pip; not a project dependency) | Day 16; version listed on PyPI | `pip install pre-commit==4.7.0` |

## Appendix B: Glossary

Proposed wording. The documents use several words for the same thing. Use these terms in code, screens and documents once approved.

| Term | Meaning |
|---|---|
| Location | A place that holds stock: the central warehouse or a branch |
| Branch | A business location other than the warehouse |
| Product | The model-level record, for example "HP 250 G9" |
| Variant or SKU | A sellable configuration of a product, with its own price and stock |
| Item | Everyday word for a product or SKU. Avoid in technical names |
| Receipt or GRN | The goods received note for stock arriving at the warehouse |
| Dispatch | The warehouse sending stock to a branch |
| Transfer | Stock moving from one location to another. A dispatch is a warehouse-to-branch transfer |
| In transit | Stock that has left the sender and is not yet accepted by the receiver |
| Discrepancy | A difference between what was sent and what was accepted |
| Reversal | A new entry that cancels the effect of an earlier one without deleting it |
| Cancel | A sale undone with a reason (status Cancelled). "Void" is not used |
| Workspace | The part of the system a role works in after login (for example Warehouse) |
| Active branch | The branch the user is currently working in |
| Permanent branch | The branch a non-front-staff user belongs to |
| Super Admin | The role with full access. Written with a space |

## Appendix C: Source documents and precedence

Order of authority: change requests CR1 to CR9 (2026-11-30) win over everything. Then OVR, FE, BE and DEVOPS (decided by the owner on 2026-11-18); DET and SPEC are background and are marked superseded where they conflict. This file follows OVR, FE, BE, DEVOPS and `tasks.md` (workspace root).

| Abbrev. | File | Date | Role in this file |
|---|---|---|---|
| OVR | [1-Overview-and-Sprints.md](1-Overview-and-Sprints.md) | Undated | Current (decisions, contract, sprints) |
| FE | [2-Frontend-Requirements.md](2-Frontend-Requirements.md) | Undated | Current |
| BE | [3-Backend-Requirements.md](3-Backend-Requirements.md) | Undated | Current |
| DEVOPS | [4-DevOps-Requirements.md](4-DevOps-Requirements.md) | 2026-11-17 | Proposed DevOps plan, not owner-approved |
| DET | [5-Detailed-Requirements.md](5-Detailed-Requirements.md) | 11 November 2026 | Background, superseded by change requests where marked |
| SPEC | [6-Functional-Workflow-Specification.md](6-Functional-Workflow-Specification.md) | Undated | Background, superseded by change requests where marked. Source of workflows, stock movement rules and Django app layout |
| tasks.md | workspace root, not copied here | 2026-11-30 | The only task file: verified status, Sprint 1 to 11 task IDs, decisions D1 to D22 |
| GAPS | [PROJECT_GAPS_AND_ACTIONS.md](PROJECT_GAPS_AND_ACTIONS.md) | 2026-11-18 | Open decisions and gaps |

All documents were converted from PDF to Markdown on 2026-11-18. The original PDFs are kept in `_source-pdfs/`.

## Appendix D: Critical decisions

All critical gaps were decided by the owner on 2026-11-18 and development is authorised (tasks.md rule 0.7). Several are superseded by the change requests (see the decisions log below). The answers, the remaining high and medium gaps, and the decision log are in [PROJECT_GAPS_AND_ACTIONS.md](PROJECT_GAPS_AND_ACTIONS.md).

| Gap | Decision |
|---|---|
| GAP-C01 | Barcodes, labels, scanning and per-unit tracking are deferred |
| GAP-C02 | Stock at SKU-and-location level; ledger rows carry a stable source reference and line ID; unit link added later; no unit tables now |
| GAP-C03 | The 9-sprint plan in OVR, no calendar dates, sales in the MVP |
| GAP-C04 | OVR, FE, BE and DEVOPS win; DET and SPEC are background and kept in sync |
| GAP-C05 | Front staff pick any active branch; combined roles use a role switcher that changes the whole view |
| GAP-C06 | Permission matrix approved on Sprint 1 Day 1; per-person grants superseded by the CR2 matrix (D12) |
| GAP-C07 | Stock buckets and movements follow SPEC s11.2 |
| GAP-C08 | Basic dispatch shortfall resolution in the MVP; rejection now returns stock to the sender (CR3); partial or short receipts keep the manual path (D13) |

## DECISION LOG (working copy)

| Date | Decision | By |
|---|---|---|
| 2026-11-23 | No git workflow DURING a day: no branches, PRs or worktrees while building. Git runs only in /sync, the END-OF-DAY CYCLE, /emergency-push, or when the owner says "push". tasks.md 0.1 steps 2-3, the git parts of 0.5, section 1, the G and S*.G steps, and SKILLS rule 15 apply there. They are marked "Applied in the end-of-day cycle (owner, 2026-11-23)" and are not deleted. Everything else stays in force: scope, quality, testing, security, honesty, gates, stock/ledger/audit/permission rules, accessibility, and "done only with evidence". | Owner |
| 2026-11-23 | B1.1 permission table (eqp4l-backend/docs/design/PERMISSION_TABLE.md) approved. | Owner |
| 2026-11-23 | B1.2 ERD (eqp4l-backend/docs/design/ERD.md) approved, including new tables idempotency_keys and dispatch_resolutions. | Owner |
| 2026-11-23 | OQ-4 to OQ-19: proposed answers approved as written. | Owner |
| 2026-11-23 | Frontend supporting packages approved: @vitejs/plugin-react, @tailwindcss/vite, jsdom, @eslint/js, typescript-eslint, eslint-plugin-react-hooks, globals, @types/react, @types/react-dom, @types/node. eslint 9.39.5 (deprecated) accepted until eslint-plugin-jsx-a11y supports ESLint 10. | Owner |
| 2026-11-23 | GAP-M10 / OQ-3: keep local zip snapshots for the whole project; database backup retention decided when hosting (O1.1) is chosen. | Owner |
| 2026-11-23 | FIX-4 approved: Idempotency-Key on every state-changing request (not only the 3 stock POSTs). Contract becomes v0.1.1. | Owner |
| 2026-11-23 | FIX-5 approved: snake_case status codes in the database and API, mapped 1:1 to the SKILLS status words shown on screens; account status 'Pending activation' (pending_activation) added. Contract v0.1.1. | Owner |
| 2026-11-23 | OQ-20 approved: Super Admin and Warehouse Admin can add, rename and deactivate brands (seeded list; endpoints in v0.1.1); image limit 5 MB, JPEG/PNG/WebP; Discontinued is final (no re-activation); dashboard shell fields as in the contract. | Owner |
| 2026-11-23 | OQ-21 approved: an item can be activated without a selling price, but cannot be sold until a price exists; only Super Admin or a 'Manage prices' holder may send selling_price. | Owner |
| 2026-11-23 | OQ-22 approved: an account created (or reset) by a Super Admin starts as pending_activation and becomes active after the user's first password change; pending_activation is set only by the system, never via the status endpoint. | Owner |
| 2026-11-23 | Brands: a deactivated brand can be reactivated (SA or WA) and cannot be chosen for new items (400). | Owner |
| 2026-11-24 | OQ-23 approved: add permission and menu codes for Sell, Activity, Find and Receive to the contract with B3.4 (dashboard shell), so Super Admin Home opens them from server data. | Owner |
| 2026-11-24 | Contract v0.1.2 approved: a generic `conflict` error code (409) used for duplicate stock posts instead of idempotency_conflict, and the 429 response documented on /auth/password/. Publish at the start of Day 3; the frontend re-syncs. | Owner |
| 2026-11-24 | Super Admin and branches: a Super Admin is never asked to pick a branch at login. Super Admin works across ALL branches: lists and dashboard default to all branches, with an optional branch filter to view one branch, and every action available to them can be performed on any branch (actions on a record use that record's location, OQ-12). /me exposes `must_pick_branch` (true only when the user's role requires a working branch and none is chosen; always false for Super Admin). | Owner |
| 2026-11-24 | Contract v0.1.2 also approved: /me `home_links` (Sell, Activity, Find, Receive Home tiles, separate from the max-5 menu) and /me `can_assign_multiple_roles` (true only for Super Admin). | Owner |
| 2026-11-24 | OQ-26 decided: (1) Deactivated is final (suspend for temporary cases). (2) Last-Super-Admin guard: the system must always keep at least one active Super Admin; removing the SA role from, suspending or deactivating the last active SA is refused. (3) A Branch Admin's user list includes users whose permanent branch is theirs AND Front Staff currently working at their branch. (4) Password reset is refused for a deactivated user. | Owner |
| 2026-11-24 | OQ-25 (backend) decided: Warehouse Admin and Branch Admin open the Activity log from a Home tile (home_links), showing only their own location's activity (OQ-5). | Owner |
| 2026-11-24 | FIX-34 kept: Sentry uses sentry-sdk 3.0.0 `data_collection` (user_info false, stack_frame_variables false, cookies off, http_bodies []) because include_local_variables/send_default_pii do not exist in 3.0.0. | Owner |
| 2026-11-24 | Approved for the next contract version: /me `all_branches` (true when the user works across all branches, e.g. Super Admin), so the frontend stops inferring it. | Owner |
| - | No new installs for the real-API e2e work (Playwright already registered). A contract-shape test of mock responses against openapi.yaml was not added: it needs a YAML parser that is not an approved dependency. |
| - | Day 15 (2026-12-05): no new installs. `e2e/mock-responsive.spec.ts` injects the already registered axe-core into the page for the Playwright accessibility check. | | | | | |
| - | Day 21 (2026-12-15, FSV1.2): no new installs. The job screen uses the registered MUI, React Query and Playwright packages only; contract copy synced to 1.19.1 with the registered openapi-typescript. | | | | | |
| - | Day 21 (2026-12-15, FST6.1): no new installs. The Online catalogue and API keys screens use the registered MUI, React Query, vitest-axe and Playwright packages only; contract copy synced to 1.20.0. |

| 2026-11-30 | Change requests CR1 to CR9 win over older documents. Sprint 3 delivers all of them (tasks.md D19). Release label v1.1.0 (D18). | Owner |
| 2026-11-30 | tasks.md decisions D1 to D22 apply as defaults: D1 attribute storage (JSONB plus indexes), D2 data migration with approval gate, D3 report formats, D4 customer details, D5 gap-free receipt numbers, D6 no role exempt from the range, D7 override prefilled from base, D8 range visibility, D9 quantity-based stock, D10 `central_warehouse` read-only pending review, D11 assignment wording, D12 per-person grants removed, D13 partial receipts keep manual resolution, D14 single notification system, D15 scheduler, D16 PDF engine, D17 retention placeholder, D18 release label, D19 Sprint 3 scope, D20 subagent concurrency, D21 single task file, D22 hosting note stale. | Pending owner review |
| 2026-11-30 | Earlier log rows above that mention brands, selling price, shortfall resolution, `Manage prices` grants or per-category rules are historical; CR1, CR2, CR3, CR6 and CR8 supersede them. | Owner (change requests) |