# Overview and Sprints

**Status:** Current. Updated 2026-11-30 to the verified state and change requests CR1 to CR9 (change requests win over older text). Shared decisions, contract and sprint plan.

> **Document set.** [README](README.md) · [1 Overview and Sprints](1-Overview-and-Sprints.md) · [2 Frontend](2-Frontend-Requirements.md) · [3 Backend](3-Backend-Requirements.md) · [4 DevOps](4-DevOps-Requirements.md) · [SKILLS](SKILLS.md) · [Gaps and actions](PROJECT_GAPS_AND_ACTIONS.md). Superseded background: [5 Detailed Requirements](5-Detailed-Requirements.md), [6 Functional Workflow Specification](6-Functional-Workflow-Specification.md). The single task file is `tasks.md` at the workspace root (not copied into this repo); this document refers to its task IDs (`F14.7`, `B13.14`, ...), decisions (`D1` to `D22`) and the sprint plan. Audit evidence: `docs/audit-report.md` at the workspace root.

This document describes the Inventory & Warehouse System for Payless4Laptops. It is split into separate files ("tabs") so the frontend and backend teams can work completely independently:

- **Overview and sprints** (this file): shared decisions, the contract between the two sides, and the sprint plan.
- **Frontend** ([2-Frontend-Requirements.md](2-Frontend-Requirements.md)): everything the user sees and does.
- **Backend** ([3-Backend-Requirements.md](3-Backend-Requirements.md)): everything the server does.
- **DevOps** ([4-DevOps-Requirements.md](4-DevOps-Requirements.md)): how the code is hosted, deployed, backed up and released.
- **Tasks** (`tasks.md`, workspace root): the only task file. Do not create per-project task files.

## 0. Verified status (2026-11-30)

- **Built and verified:** Sprints 1 and 2 (MVP `v1.0.0`, `v1.0.1` on Railway production), with 3 partial rows in Sprint 1 and 4 in Sprint 2 (all DevOps or data-load items). Day 11 (first day of Sprint 3): F11.1 (Category Manager and Attribute Manager) and F11.2 (dynamic item form) are done; F11.3 (dynamic item list) is partial (columns from the first three attributes, no per-attribute filters).
- **Pushed, not merged:** the Day 11 work is on `origin/sprint/3-cr-implementation`. Production still runs `v1.0.0` / `v1.0.1`. No `v1.1.0` tag exists.
- **Reopened by change requests:** the built frontend still uses the pre-change model in places: fixed Brand field, a single selling price, "cancel" instead of void, shortfalls for rejected stock, `central_warehouse` role, no customer data, no receipts, no reports, a `/warehouse` stub. These are re-planned in Sprint 3 (see the status table in [2-Frontend-Requirements.md](2-Frontend-Requirements.md)).
- **Contract:** `contract/openapi.yaml` is version 0.9.0 and identical to the backend copy. Planned: 0.10.0 (Sprint 3 Day 14, F14.2) and 1.0.0 (release).

## 1. Decisions made

| # | Decision | Outcome |
|---|---|---|
| 1 | Branch access | Front staff select their working branch after login and every screen then uses that branch's data (CR2). Other users have one permanent branch; temporary access elsewhere needs an approved request (Sprint 5). |
| 2 | Login IDs and roles | Super Admins have their own ID format (for example SA-0001). Every other user has a unique neutral ID (for example USR-0001). Only Super Admins can assign more than one role to a user (planned B22.1, F23.1). |
| 3 | Approving your own work | Super Admins can approve their own requests (for example price change requests), and each self-approval is flagged in the audit trail. All other users cannot approve their own requests. |
| 4 | Barcodes and POS | Out of scope. Barcodes, labels, scanning and POS integration are not part of this plan. |
| 5 | Stock counting | Quantity per item at each location (warehouse and each branch). Serial numbers are not tracked; recorded as a decision for owner review (D9). |
| 6 | Sales | Customer name and contact are required on every sale (email optional, prompted). The seller may lower the price per line inside the branch's price range (CR5a, CR8). |
| 7 | Cost and price | Cost price is visible to Super Admin and Warehouse Admin only. Every price has a minimum and a maximum; the maximum is the list price. A base range applies to all branches, with optional per-branch overrides set by Super Admin or Warehouse Admin (CR6, CR8). |
| 8 | Item specifications | No hard-coded categories or fields. Super Admin and Warehouse Admin create categories and attribute definitions (CR1). Brand, type, model and specs are ordinary attributes. A fresh install has no categories. |
| 9 | Interface | Minimalistic, with simple icons, the same simple layout for every role. |
| 10 | Sprints | Each sprint is 5 working days. The MVP was released at the end of Sprint 2 (day 10). Sprint 3 delivers every change request (D19). |
| 11 | Scope kept | Cross-branch stock lookup, CSV import with opening balances, e-receipts, reports, price ranges and branch overrides, warehouse module, price change requests and the website API are in scope in the sprints below. Used-laptop grading moves to Sprint 11 (F52.1). |
| 12 | Combined roles | A user with more than one role gets a role switcher (planned F23.1). Every action records the role used. |
| 13 | Transfer rejection (CR3) | When a receiving Branch Admin rejects a transfer, the stock returns to the sender (warehouse for warehouse-to-branch, sending branch for branch-to-branch). A reason is required, the status becomes Rejected and the event is audit-logged. Rejected stock no longer stays "reserved as a shortfall". Partial or short receipts keep the manual resolution path for now (D13). |
| 14 | Sale status words | A completed sale is never edited in place. Super Admin or Branch Admin (own branch) can void or reverse it with a reason, which issues a new receipt or credit note (CR5b). The exact status words after the change are UNKNOWN until contract 0.10.0; the built screen still says "Cancelled". Refunded and Exchanged come with returns in Sprint 6 (F29.1). |
| 15 | Permissions | The final matrix is CR2 (see section 2 and [3-Backend-Requirements.md](3-Backend-Requirements.md)). It replaces the per-person permission grants for prices and receiving (D12). |
| 16 | Development gate | Authorised by the owner; Rule 0.1 and the other rules in `tasks.md` still apply. |
| 17 | Audit access (CR4) | Front Staff have no audit access. Branch Admin sees own-branch users' actions, Warehouse Admin sees warehouse users' actions, Super Admin sees everything with filters. Read-only for everyone. |
| 18 | Hosting | Railway production and staging are live (O1.1). The older "hosting on hold" note is stale (D22). |

Other decisions D1 to D22 (attribute storage, report formats, receipt numbering, range enforcement, notifications, scheduler, PDF engine, retention, release label) are in the decisions section of `tasks.md`.

### Assumptions

- **Currency and time:** GHS and Africa/Accra.
- **Payments:** cash, mobile money and card at sale time. Split payments come in Sprint 6.
- **Taxes and levies on receipts:** to be confirmed with an accountant before the receipt format is finalised. UNKNOWN until then.
- **Connectivity:** online-only. Offline mode can be revisited if outages are frequent.
- **Data protection:** customer details are personal data under the Ghana Data Protection Act 2012. Retention period is a placeholder pending owner and legal confirmation (D17).

## 2. Roles at a glance (CR2)

- **Super Admin (SA):** everything, in every branch. Manages users and branches, categories and items, price ranges and overrides, warehouse, assigns stock between branches, approves or rejects receipts, sells, voids sales, sees all reports and the whole audit log, approves price change requests (including their own).
- **Warehouse Admin (WA):** manages categories, attributes and items, sets price ranges and overrides, runs the warehouse (intake, adjustments, assign to branches), approves or rejects price change requests, sees stock reports for all branches and the warehouse. Does not sell, does not approve receipts, no sales reports. Audit: warehouse users only.
- **Branch Admin (BA):** runs one branch. Sees own-branch effective price range only, own-branch assignments in the warehouse page, assigns own-branch stock to another branch, approves or rejects incoming receipts, sells, voids sales (own branch), downloads and shares e-receipts, sees sales and stock reports for the own branch, submits and tracks price change requests, sees own-branch users' audit entries.
- **Front Staff (FS):** selects a branch after login. Sells at that branch and downloads or shares its e-receipts, sees items, specs, stock (own and other branches) and the effective range of the selling branch. No warehouse page, no reports, no audit, no approvals, no void.
- **Cross-branch lookup:** every role can see other branches' stock; other branches show the maximum price only, never the range.
- **`central_warehouse`:** exists in code but is not in CR2; kept read-only and outside the matrix pending owner review (D10).

How the rules are enforced is in the Backend tab. How the screens look is in the Frontend tab.

## 3. The contract between Frontend and Backend

- One API contract (an OpenAPI document) is the only link between the two sides. The Backend publishes it first (`eqp4l-backend/docs/api/openapi.yaml`). The Frontend keeps its own copy at `contract/openapi.yaml`, updated only by a deliberate "sync contract" step that also regenerates the typed client and the MSW mocks (F14.2 for 0.10.0).
- Current version is 0.9.0 (identical in both repos). Planned: 0.10.0 (Sprint 3) and 1.0.0 (release). The public website API returns the maximum price only, never the minimum.
- The Frontend never hard-codes business rules. Item forms and lists are built from the category and attribute definitions the Backend returns. Menus and buttons are built from what the user is permitted to do (`/auth/me/` permissions and menu). Messages come from the Backend's error responses.
- The Backend never depends on how screens look. Responses carry data and plain-language errors that name the field at fault.
- Shared conventions: one error format, paginated lists, session-based login, versioned URLs, idempotency keys on writes.
- Changing the contract: propose, agree, update the contract file, then both sides adjust. Breaking changes happen only at a sprint boundary.
- Integration check: each sprint ends with the Frontend running in real-API mode against the real Backend (locally, and on staging).

## 4. Sprint structure

Each sprint is 5 working days. The authoritative plan, task IDs, status and acceptance criteria are in `tasks.md`; this table is a summary.

| Sprint | Days | Goal | Release | Status (2026-11-30) |
|---|---|---|---|---|
| 1 | 1 to 5 | MVP part 1: setup, login, users and branches, items and stock, warehouse flow | None (demo) | Done, verified (3 partial, many reopened by CRs) |
| 2 | 6 to 10 | MVP part 2: sales, find, CSV import, dashboard and activity log, hardening | `v1.0.0` | Done, verified (4 partial, many reopened by CRs) |
| 3 | 11 to 15 | Deliver every change request CR1 to CR9: generic categories, final permissions, transfer rejection, scoped audit log, customer info, e-receipts, reports, branch pricing and price ranges, warehouse module, every screen end to end | `v1.1.0` | In progress (Day 11 partly done) |
| 4 | 16 to 20 | Branch-level adjustments and reversals, notification centre, reminders, carry-over | `v1.2.0` | Not started |
| 5 | 21 to 25 | Branch access requests, SA-only multi-role assignment, security review. Phase 1 complete | `v1.3.0` | Not started |
| 6 | 26 to 30 | Selling part 2: split payments, daily close, partial returns and refunds | `v2.1.0` | Not started |
| 7 | 31 to 35 | Role dashboards, sales history filters, price history and activity history screens | `v2.2.0` | Not started |
| 8 | 36 to 40 | Extended reports: ageing, valuation, margin, operational history | `v2.3.0` | Not started |
| 9 | 41 to 45 | Audited exports, structured logging, media policy and release | `v2.4.0` | Not started |
| 10 | 46 to 50 | Website integration: hashed API keys, rate limits, product detail and caching on the public API; cleanup | `v2.5.0` | Not started |
| 11 | 51 to 55 | Inspection and grading, supplier records, final hardening, Phase 2 acceptance | `v2.6.0` | Not started |

Phase 1 is Sprints 1 to 5. Phase 2 is Sprints 6 to 11. Release tags follow DevOps section 4 and are applied to `main` in both repos at the same time.

Out of scope: barcodes, labels and scanning, POS integration, per-piece serial tracking, bundles, repair tracking, SMS notifications (see Backend section 14).

### Things to watch

- Sprint 3 holds all change-request work by owner instruction and exceeds one sprint's capacity (D19); anything that slips is recorded, not hidden.
- Backend contract steps gate the frontend: the 0.10.0 sync (F14.2) must precede most Sprint 3 frontend screens. The frontend can build against MSW mocks from its contract copy in the meantime.
- Start preparing the product and category list for the CSV import and the one-off data migration early.
