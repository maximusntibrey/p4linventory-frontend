# Backend Requirements

**Status:** Current. Applies to the `eqp4l-backend` repo only; this is the frontend's working copy. Updated 2026-11-30 to the verified state and change requests CR1 to CR9 (change requests win over older text). Wherever it differs from the backend repo's copy, the backend copy is authoritative.

> **Document set.** [README](README.md) · [1 Overview and Sprints](1-Overview-and-Sprints.md) · [2 Frontend](2-Frontend-Requirements.md) · [3 Backend](3-Backend-Requirements.md) · [4 DevOps](4-DevOps-Requirements.md) · [SKILLS](SKILLS.md) · [Gaps and actions](PROJECT_GAPS_AND_ACTIONS.md). Task IDs refer to `tasks.md` at the workspace root (the only task file). Superseded background: [5 Detailed Requirements](5-Detailed-Requirements.md), [6 Functional Workflow Specification](6-Functional-Workflow-Specification.md).

Everything the server must do: data, rules, APIs, security, reports and deployment. Screens and interface are in the Frontend tab ([2-Frontend-Requirements.md](2-Frontend-Requirements.md)). Shared decisions, the API contract and the sprint overview are in the Overview and sprints tab ([1-Overview-and-Sprints.md](1-Overview-and-Sprints.md)). Hosting, deployment and backups are in [4-DevOps-Requirements.md](4-DevOps-Requirements.md). Step-by-step tasks are the `B` steps in `tasks.md` (workspace root).

> **How to read this.** Items marked **[NEW]** are not in the specification ([6-Functional-Workflow-Specification.md](6-Functional-Workflow-Specification.md)) and are added here.

## 1. Decisions and shared rules

Decisions, confirmed assumptions, the roles summary and the API contract are in the Overview and sprints tab. This tab covers the backend only.

## 2. Locations, roles and access

- **Locations:** one central warehouse and multiple branches. Each location holds its own stock balances.
- **Roles:** Super Admin, Warehouse Admin, Branch Admin and Front Staff. One account per person. Only Super Admins can assign a user more than one role.
- **[NEW] Login IDs:** Super Admins use their own ID format (for example SA-0001). All other users get a unique, system-generated neutral ID (for example USR-0001) that never changes and is never reused.
- **[NEW] Super Admin powers:** a Super Admin can do everything any user can do in every branch, plus manage accounts, roles, branches and prices. Each action is recorded under the Super Admin's own ID with the role and branch used. Super Admins can approve their own requests, and every self-approval is flagged in the audit trail.
- **[NEW] Front staff work at any branch:** once a front staff member has chosen a working branch, the server scopes every request to that branch. They can switch branches during the day, and each switch is logged.
- **Other users:** one permanent branch. Temporary access to another branch needs a request with a reason and approval by the destination Branch Admin or a Super Admin.
- **Active context:** after login the user works in one workspace and, if branch-based, one active branch. Every action records the user, role and branch.
- **Combined roles:** a user with more than one role switches between them; the server then returns the menu, dashboard data and permissions of the selected role only, and records the switch.
- **Server-side enforcement:** every protected action is checked by the backend against role, active branch and any approved access.
- **Permission matrix (CR2), enforced server-side with 403 and tests for every role and action:** manage categories, attributes and items: Super Admin, Warehouse Admin. Set price ranges and branch overrides: Super Admin, Warehouse Admin. View items, specs and maximum price: all. View minimum and maximum: Super Admin and Warehouse Admin all branches; Branch Admin and Front Staff own branch only. View stock of own and other branches: all. Warehouse page and levels: Super Admin, Warehouse Admin; Branch Admin own branch's assignments only; Front Staff no. Warehouse intake, adjust, assign to branches: Super Admin, Warehouse Admin. Assign stock between branches: Super Admin; Branch Admin own branch's stock only; Warehouse Admin no; Front Staff no. Approve or reject a receipt: Super Admin; Branch Admin own branch only; Warehouse Admin no. Sell: Super Admin; Branch Admin own branch; Front Staff own selected branch; Warehouse Admin no. Actual sale price within the range: Super Admin, Branch Admin, Front Staff. E-receipt download and share: Super Admin all; Branch Admin and Front Staff own branch. Void or reverse a sale: Super Admin; Branch Admin own branch. Sales reports: Super Admin all branches; Branch Admin own; Warehouse Admin no; Front Staff no. Stock reports: Super Admin and Warehouse Admin all branches and warehouse; Branch Admin own; Front Staff no. Submit a price change request: Branch Admin own branch only. Approve or reject price change requests: Super Admin, Warehouse Admin. View price change requests: Super Admin and Warehouse Admin all; Branch Admin own. View audit logs: Super Admin all; Warehouse Admin warehouse users only; Branch Admin own-branch users only; Front Staff none. Super Admins can approve their own requests. The `central_warehouse` role is the all-warehouses role (owner decision 2026-11-30): Super-Admin-level view and management of every warehouse, no selling, no user management; exact action list to be confirmed (B12.1, D10).
- **[NEW] Cross-branch stock lookup:** any logged-in user can pick a product and see the quantity available at other branches (branch name and quantity only). It excludes prices, costs, customers and sales. This is an explicit exception to branch isolation, and the isolation tests must allow it.
- **Account administration:** create, edit, activate, deactivate and suspend accounts; reset credentials; assign roles and branches; view last login, session history and activity. Historical records are preserved when an account is deactivated.

## 3. Inventory item requirements

### 3.1 Item structure (CR1)

There are no hard-coded categories, sub-types, fields, brands or condition lists. Nothing is seeded: a fresh install has no categories.

- **Category:** created, renamed, reordered, deactivated and reactivated by Super Admin and Warehouse Admin. Never hard-deleted once it has items.
- **Attribute definition per category:** label; internal key (auto-generated, unique in the category); type (text, number, yes or no, date, single-select, multi-select); required; unit; options; searchable or filterable; show-in-list; order; help text. Brand, type, model and specs are ordinary attributes. Attributes are deactivated, not deleted. The type is fixed once values exist. Options can be added; removing an option in use is blocked.
- **Item core:** name, SKU, category, status, base price range (min and max), pictures and notes, plus the category's attributes, validated server-side. Storage of attribute values: JSONB values with relational attribute definitions, with GIN or expression indexes and a filter layer (D1).
- Stock is counted as a quantity per SKU at each location (D9).
- The existing laptop, accessory and part data is moved into the generic model by a one-off migration task (B11.4, D2), reviewed and approved before it runs.

Status in code (2026-11-30): generic categories and attributes exist (B11.1, B11.2); the legacy `Item.key_specs`, catalog module, `/item-field-definitions/` and the mandatory Brand remain in B11.3 and are removed by B11.3, B14.3 and B14.2.

### 3.2 Fields common to every item

| Field | Required | Rule |
|---|---|---|
| SKU | Yes | Unique, system-generated or imported, never reused, immutable once used in a transaction |
| Name | Yes | Clear display name |
| Category | Yes | A user-defined category (CR1) |
| Category attributes | Per attribute | Validated against the attribute definitions |
| Base price range | Yes before activation | Minimum and maximum (section 3.7) |
| Cost price | No | Recorded at receipt; visible to Super Admin and Warehouse Admin only |
| Currency | Yes | Ghana cedi (GHS) |
| Unit of measure | Yes | Piece by default |
| Pictures | Optional | Several, one marked primary; JPG, PNG or WebP; size limit enforced (F15.14) |
| Notes | No | Free text |
| Reorder level | No | Optional, per item per location |
| Status | Yes | Draft, Active or Discontinued (deactivated) |
| Audit fields | Auto | Created by, created at, last changed by, last changed at |

Warranty terms, supplier link and website visibility are later additions (see `tasks.md`); they are UNKNOWN in the current model.

### 3.3 Former fixed category sections (removed)

The earlier fixed Laptop, Laptop Part and Accessory field tables, sub-types, condition and grade lists were removed by CR1. They survive only as example attribute sets an admin may create, for instance in the first end-to-end test (category "Laptops" with a single-select Brand and a numeric RAM attribute in GB, X15.4).
### 3.6 Images and documents

- Multiple images per product, with a primary image.
- Accepted types and maximum sizes are enforced, and images are optimised for the website.
- A spec sheet or other document can be attached to a product.
- Images are removed from view, not deleted, once a product has transaction history.

### 3.7 Pricing

- **Price range (CR8):** every price record has a minimum and a maximum. The maximum is the list price; there is no separate price field. 0 < min <= max. There is one base range that applies to all branches, and Super Admin or Warehouse Admin can add branch overrides (own min and max; bulk branch selection; prefilled from the base range; reason required, D7). The effective range of a branch is its override, else the base.
- The effective range is used everywhere: items, stock views, sales, receipts, reports and the public API.
- **Visibility (D8):** Super Admin and Warehouse Admin see all ranges. Branch Admin and Front Staff see only the effective range of their own selling branch, enforced in the API response. Another branch's stock view shows that branch's maximum only. The public API returns the maximum only, never the minimum.
- Only Super Admin and Warehouse Admin set ranges and overrides (CR2); the per-person "Manage prices" grant is removed (D12). Every price change is audit-logged (who, item, branch, old and new values, reason).
- Branch Admin may submit a price change request for their own branch (item, proposed max and min, reason); Super Admin and Warehouse Admin approve or reject (reject reason). One pending request per item per branch, withdrawable, notified through the single notification system, audit-logged (CR6b, P2, B15.7). Effective-dated prices are P2.
- Price history screens come in Sprint 7 (B32.1, F33.1).
- Cost is recorded at warehouse receipt. An average-cost method is used for margin and valuation reports. Cost is visible to Super Admin and Warehouse Admin only.

### 3.8 Stock per location

Each SKU at each location carries: on hand, reserved, quarantined, and available, where available equals on hand minus reserved. In transit is derived from open assignments; the sender's stock stays with the sender until the receiving Branch Admin approves. On a rejection the stock returns to the sender (section 5). An optional bin or shelf label is kept on stock rows. An optional reorder level is set per item per location (Super Admin or Warehouse Admin, also via CSV); low-stock alerts fire when available quantity falls to or below it. Every change goes through one stock service with ledger and audit rows.

### 3.9 Item lifecycle

- Items are created as Draft, then made Active when complete. Only Active items can be received, assigned or sold.
- Edits are audited with before and after values.
- Items with transaction history cannot be deleted. They are marked Discontinued, which stops new transactions and keeps history.
- Duplicate warnings fire on matching SKU or near-identical name and model.

### 3.10 Search and filtering [NEW]

- Search by name, SKU and searchable attributes.
- Filter by category and by the category's searchable or filterable attributes (type-aware).
- Filter by stock availability, by branch and by low stock.
- The public API supports search and filter by category and searchable attributes, availability and branch prices (maximum only).

### 3.11 Bulk import and export [NEW]

- CSV import for any category: category plus its attribute keys as columns, no fixed laptop columns and no `condition` column (B14.10, F15.13).
- Import validates every row, reports errors with row numbers, and supports a dry run before committing.
- Opening balances: existing stock is loaded through an "opening balance" import that writes stock ledger movements, never by editing balances directly. Unit cost feeds average cost and is visible to Super Admin and Warehouse Admin only.
- Exports are audited. Audited exports of products, stock and ledger history arrive in Sprint 9.
- A one-off data migration of existing laptop, accessory and part data into the generic model is a task (B11.4, D2): review and approve before it runs; the destructive drop is a separate release.

### 3.12 Validation rules

- Quantities are positive whole numbers unless the unit of measure allows decimals.
- Required fields depend on the category's attribute definitions; the server validates every value against its type, options and required flag.
- Prices: 0 < minimum <= maximum for every price record; no negative prices.
- Select and multi-select values must be among the defined options.
- Stock balances cannot go negative.

## 4. Warehouse requirements (CR7)

- **Warehouse page** per item: total, unassigned, in transit, assigned; search and filters by category attributes; low and zero flags. Visible to Super Admin and Warehouse Admin; a Branch Admin sees only their own branch's assignments; Front Staff get 403.
- **Intake** (Super Admin, Warehouse Admin) creates unassigned warehouse stock. **Assign** to one or more branches in one action. **Adjustments** (damage, loss, found, count) with a reason, append-only. A **movement ledger** records every change. Notifications reuse the single notification system. Quantity-based tracking (D9). Concurrency-safe: every stock change goes through the one stock service with row locks, ledger and audit rows. Branch stock with no warehouse source is reconciled; reports include the warehouse.
- **Supplier records** with name, contacts and terms, plus attachments (Sprint 11).
- **Inspection and grading on receipt** for used and refurbished laptops: Sprint 11 (F52.1), as an ordinary category attribute set, not a fixed field.
- **Stock states:** on hand, reserved, quarantined, available (available equals on hand minus reserved); in transit is derived from open assignments.
- Receipts cannot be silently edited. Corrections use a reversal or adjustment. Duplicate submissions are prevented, and balances and ledger entries commit together.

## 5. Transfers and assignments

Warehouse to branch ("assign warehouse stock to branches": Super Admin and Warehouse Admin) and branch to branch ("assign stock to another branch": Super Admin, and Branch Admin for their own branch's stock only; D11). Warehouse Admin cannot assign between branches; Front Staff cannot assign.

1. The sender chooses the destination (one or several branches for a warehouse assignment), items and quantities. Over-assignment is blocked.
2. The system validates available stock. The stock stays with the sender (the warehouse or the sending branch) and shows as in transit until the receiving Branch Admin approves.
3. The destination is notified in the app (single notification system, D14).
4. The receiving Branch Admin of that branch (or Super Admin) approves or rejects. Front Staff and Warehouse Admin cannot approve receipts.
5. **Rejection (CR3):** the stock returns to the sender (the warehouse unassigned stock for a warehouse transfer, the sending branch for a branch transfer). A reason is required, the status becomes Rejected, and the event is audit-logged. Rejected stock does not stay reserved as a flagged discrepancy any more.
6. Only approved quantities are credited to the destination. Partial or short receipts keep the manual resolution path until decided otherwise (D13).
7. Transfers not confirmed within a configurable time (suggested 48 hours) trigger a reminder and appear on dashboards as overdue (Sprint 4).
8. Assignments are listed with their status; a Branch Admin sees only their own branch's assignments.

## 6. Sales

- Users record sales in the branch they are working in (Super Admin, Branch Admin of that branch, Front Staff at the selected branch; Warehouse Admin cannot sell). The system blocks a sale if any item's quantity is more than the stock available at that branch.
- **Price per line (CR8):** the line price is prefilled with the branch's effective maximum; the seller may lower it. The sale is rejected on the server if any line is outside the branch's effective [min, max] range, inclusive, and no role is exempt (Super Admin included; D6). Each line snapshots the maximum, minimum, actual price and discount. Entered against list price and blocked attempts are audit-logged.
- **Customer details (CR5a, D4):** name and contact required on every sale, email optional but prompted, formats validated, stored with the sale, visible only to roles that can view the sale, changes audit-logged. A repeat-customer match by phone is P2. Data protection (Ghana DPA 2012): consent wording stored with each sale, retention and role access (D17, UNKNOWN until the owner and legal confirm).
- **E-receipt (CR5b, D5):** a unique, sequential, gap-free, immutable receipt number (counter under a lock). Contents: shop, branch, date and time, number, served by, customer name and contact, items with name, category, key attributes, quantity and actual price, totals and a thank-you. A PDF is downloadable from the sale by anyone who can view the sale (Super Admin all, Branch Admin and Front Staff own branch). Sharing by email and by a secure, unguessable, expiring and revocable link to a mobile-friendly public page; downloads and shares are audit-logged. A receipt never shows the minimum price or a discount against the range.
- **Void or reverse (CR5b):** completed sales are never edited in place. Super Admin and Branch Admin (own branch) can void with a reason; this creates a reversal linked to the original and issues a new receipt or credit note.
- Payment methods: cash, mobile money, card; split payments in Sprint 6 (F27.1).
- Sale confirmation, stock deduction, ledger entry, receipt number and audit event succeed or fail together.
- **Daily close** (Sprint 6) and **returns and refunds** (partial, Sprint 6).
- Sales history filters by branch, staff, date, item and payment method (richer filters in Sprint 7).

## 7. Adjustments, returns and reversals

- Adjustment types: damage, loss, found stock, count variance (warehouse adjustments, CR7, Super Admin and Warehouse Admin) plus entry correction and restockable return (Sprint 4 and later).
- Every adjustment needs a mandatory reason and, where policy requires, approval.
- Reversals create a separate compensating movement linked to the original, which stays visible.
- **[NEW] Stock counts:** a basic stocktake workflow (count, compare, approve variances) is planned for after launch.

## 8. Notifications, dashboards and reports

**Notifications** (in app only; email and SMS are deferred, see section 14): incoming transfers, transfer status changes, access requests and decisions, low stock, discrepancies, overdue transfers, and pending approvals. Notifications never grant permissions or approve anything.

**Dashboard data:** endpoints return the figures each dashboard needs (stock per branch, quantities in transit, low stock, recent activity), scoped to the user's role and branch. How they are shown is described in the Frontend tab.

**Reports (CR5c, B14.15, B15.3):**

- **Sales reports:** by period, items, totals, staff, category and discount totals.
- **Stock reports:** levels per category and item, low and zero stock, transfers and assignments in and out, and warehouse stock and movements.
- Daily, weekly and monthly reports are generated on a schedule, kept as downloadable history, and can also be generated on demand for any range. Formats: PDF and CSV or Excel (D3). Stored immutably with a checksum; generation and download are audit-logged.
- **Scope:** Super Admin all branches (filters: branch, category, staff); Branch Admin own branch, sales and stock; Warehouse Admin stock only, all branches and the warehouse; Front Staff none.
- Later (Sprints 8 and 9): ageing, valuation, margin, operational history, audited exports.

## 9. Audit and tracking

- The audit trail is append-only and read-only for everyone. No application role can edit or delete it.
- Each event records user ID, role and workspace, active branch, action, reference, previous and new values (who, what, when, before, after), timestamp, and IP or device.
- **Access (CR4):** Front Staff have no audit access (403 on every audit endpoint). Branch Admin sees actions of users in their own branch. Warehouse Admin sees actions of warehouse users. Super Admin sees everything with filters (job type or role, date range, branch, action type, user). Scope is applied in the backend query, not the frontend. Menus, pages, endpoints, dashboard widgets and exports outside a role's scope are removed.
- Events include category, attribute, item, price and range changes; warehouse intake, adjustment, assignment, receipt and rejection; sales (entered price against list price, blocked out-of-range attempts); receipt downloads and shares; report generation and download; price change requests; user changes; and logins, role and branch changes, exports and sensitive admin changes.
- The stock ledger is append-only. Each movement references its source transaction and carries location, item, quantity, user and time.

## 10. Integrations [NEW]

- **Read-only API for the website:** product search by category and searchable attributes, product detail and availability by branch with the branch's maximum price, secured with an API key and rate limits (Sprint 10 hardening). It never returns the minimum price, costs, customers or sales data.
- **Lead capture and AI agent:** consume the same API so recommendations reflect live stock. Not scheduled in this plan.

## 11. Non-functional requirements

- **Security:** hashed passwords, secure sessions, login rate limiting, HTTPS, server-side permission checks, secrets kept out of code.
- **Data integrity:** database transactions and row-level locking for every stock change, idempotency keys to prevent duplicate submissions, timezone-aware timestamps (Africa/Accra).
- **Performance:** search results and the product list should respond within about two seconds under normal load.
- **Reliability:** automated daily backups, a tested restore process, error monitoring, and a staging environment before production.
- **Testing:** automated tests for permissions, branch isolation (with the cross-branch exception), partial receiving, concurrency and reversals.
- **DevOps:** the project has no established setup, so allow time for hosting, deployment, migrations, rollback and monitoring.

## 12. Backend plan by sprint

The authoritative plan (task IDs, days, dependencies, acceptance criteria) is `tasks.md` at the workspace root. This is a summary. In this working copy it is context for the frontend: the contract the backend publishes gates the frontend sync step (F14.2).

- **Sprints 1 and 2 (Days 1 to 10):** built and verified, MVP `v1.0.0`.
- **Sprint 3 (Days 11 to 15), `v1.1.0`: all change requests.** B11.1 and B11.2 done; B11.3 partial (legacy `Item.key_specs`, catalog and mandatory Brand remain); B11.4 migrations exist but the review and approval gate is missing. Then: B12.1 permission matrix (CR2), B12.2 to B12.5 generic categories and attributes (CR1), B12.6 warehouse model, B12.7 to B12.9 price ranges, overrides and notifications, B13.1 rejection returns stock (CR3), B13.2 permissions, B13.6 to B13.9 range enforcement and customer on sales, B13.10 to B13.14 warehouse assignment, adjustments and levels, B13.13 filter layer, B14.1 scoped audit (CR4), B14.2 contract 0.10.0, B14.10 CSV import for generic categories, B14.11 to B14.16 receipts, reports and void, B14.17 public API maximum price only, B15.x reports, scheduler, price change requests and release.
- **Sprint 4 (Days 16 to 20), `v1.2.0`:** B16.1 branch adjustments and reversals; reminders; carry-over.
- **Sprint 5 (Days 21 to 25), `v1.3.0`:** B21.1 branch access requests, B22.1 SA-only role assignment, security review.
- **Sprint 6 (Days 26 to 30), `v2.1.0`:** split payments, daily close, partial returns and refunds.
- **Sprints 7 to 9 (Days 31 to 45), `v2.2.0` to `v2.4.0`:** role dashboards and history, extended reports (ageing, valuation, margin), audited exports, structured logging, media policy.
- **Sprint 10 (Days 46 to 50), `v2.5.0`:** website integration with hashed API keys, rate limits, product detail and caching.
- **Sprint 11 (Days 51 to 55), `v2.6.0`:** inspection and grading, supplier records, final hardening.

## 13. Backend acceptance criteria

### Sprint 3 (`v1.1.0`, change requests CR1 to CR9)

- No hard-coded categories or fields; a fresh install has none; categories and attributes are managed by Super Admin and Warehouse Admin only; item attributes are validated server-side.
- The CR2 matrix is enforced by server-side 403 responses, with a test for every role and action.
- Every price has a minimum and maximum; a sale is rejected if any line is outside the branch's effective range (no role exempt); Branch Admin and Front Staff never receive a range other than their own branch's effective range; the public API returns the maximum only.
- Rejecting a transfer returns stock to the sender, with a reason and an audit entry.
- Every sale carries customer details; every completed sale has an immutable e-receipt with a sequential number; void creates a reversal with a new receipt or credit note.
- Reports (sales and stock) are generated on schedule and on demand, stored immutably and scoped per role; audit entries are scoped per role and Front Staff get 403.
- The warehouse module (intake, assignment to several branches, adjustments, movement ledger, levels) works with concurrency-safe stock changes.

### Later releases

- Phase 1 (`v1.3.0`): branch-level adjustments and reversals, notification centre, branch access requests, SA-only multi-role assignment, security review.
- Phase 2 (`v2.6.0`): split payments, daily close, returns and refunds, extended reports and exports, website API with hashed keys, inspection and grading, supplier records.
## 14. Deferred for a later update

These were specified earlier and are left out for now. They will be added in a later update.

- **Barcodes and labels:** a unique Code 128 barcode for every piece, label printing, and scanning at receiving, dispatch, transfers and sales.
- **Per-piece records:** one record per physical item, holding the manufacturer serial (unique for laptops), battery health, lock status, test results, grade, warranty dates, photos, location, status and full history. Existing stock quantities would be converted into per-piece records in one job. To make that possible, every stock ledger row carries a stable source reference and line ID now, and a unit reference can be added later as an optional link (decided 2026-11-18).
- Manufacturer barcode field, and search by barcode or serial.
- Per-piece warranty and repair tracking.
- **POS integration:** tills, receipt printers and scanners connected to the sales screen, to be planned.
- **Hardware:** a label printer and barcode scanners.
- **Bundles:** a bundle SKU that deducts each component when sold.
- **Stocktake workflow:** count, compare, approve variances (section 7).
- **Email and SMS notifications:** in-app notifications only for now (section 8).
- **Offline mode:** the system is online-only (Overview, confirmed assumptions).
