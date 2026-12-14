# Frontend Requirements

**Status:** Current. Applies to the `p4linventory-frontend` repo only. Updated 2026-11-30 to the verified state and change requests CR1 to CR9 (change requests win over older text).

> **Document set.** [README](README.md) · [1 Overview and Sprints](1-Overview-and-Sprints.md) · [2 Frontend](2-Frontend-Requirements.md) · [3 Backend](3-Backend-Requirements.md) · [4 DevOps](4-DevOps-Requirements.md) · [SKILLS](SKILLS.md) · [Gaps and actions](PROJECT_GAPS_AND_ACTIONS.md). Superseded background: [5](5-Detailed-Requirements.md), [6](6-Functional-Workflow-Specification.md).

Everything the user sees and does. Business rules, data, permissions, stock logic and security are in the Backend tab ([3-Backend-Requirements.md](3-Backend-Requirements.md)). Shared decisions, the API contract and the sprint overview are in [1-Overview-and-Sprints.md](1-Overview-and-Sprints.md). Tasks are the `F` and `X` rows in `tasks.md` (workspace root, the only task file); this document cites those IDs. The frontend never decides a business rule: it shows what the API allows and reports what the API rejects.

Labels: **built** means verified in the 2026-11-30 audit (static review of code; tests were not re-run). **partial** means built but with parts that contradict the change requests. **planned** carries the task ID. Anything not verified is UNKNOWN.

## 1. Principles

- One task per screen, with one big primary button.
- Minimalistic: few fields, plain words, no clutter, no jargon, simple icons.
- Mobile-first (360 px), because branch staff often use phones or tablets. Works well on desktop.
- Every icon has a short text label beside it.
- The same simple layout and behaviour for every role. Menus and buttons come from what the API says the user may do; direct URLs to forbidden screens show a Forbidden page.
- No hard-coded categories, fields, roles or business rules (CR1, CR2).

## 2. Look and feel

- **Colour:** white background, grey text and borders, one orange accent (a WCAG AA fill with white text, a light tint, a mid tone for borders and focus). Green, amber and red appear only for status. Details in [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md).
- **Type:** Bebas Neue for headings, brand and big numbers; Inter for body, forms, tables, IDs and prices; both self-hosted via `@fontsource`. Large tap targets (at least 44 px).
- **Icons:** one simple outline style, always with a text label. The code uses `@ant-design/icons` today; Lucide was the original proposal and is not installed.
- **Lists:** tables become simple cards on phones.
- **Feedback:** short confirmations, friendly empty screens, errors in plain words.
- **Mode:** light mode only for now.

## 3. Layout and navigation

- **Top bar:** current branch name, user ID, switch-branch control (Front Staff), notification bell (planned F15.9; the bell in the code is a template leftover, not verified as wired), and logout.
- **Navigation:** built from the menu and home links returned by `/auth/me/` (built). A bottom tab bar on phones and a slim rail on desktop, at most 5 items, extra entries under "More" / "Configure". There is no client-side role table.
- **Planned menu per role (CR2, CR9; task F13.2, F12.1, X13.1):**

| Role | Menu entries (planned) |
|---|---|
| Super Admin | Home, Items, Categories, Warehouse, Stock, Sales, Reports, Audit log, Users, Branches, Price requests |
| Warehouse Admin | Home, Items, Categories, Warehouse, Stock, Reports (stock), Price requests, Audit log (warehouse users) |
| Branch Admin | Home, Items, Warehouse (own assignments), Receive, Transfer, Sell, Sales, Stock, Reports, My price requests, Audit log (own branch users) |
| Front Staff | Sell, Sales (own branch), Find, Stock, Items |

The real `/me` menu per role is UNKNOWN until X13.1 verifies it. The Category Manager has no icon key in the code today (`byKey` has no `categories`), so it is reachable only if the server menu lists it or by URL; F13.2 fixes that.

- **Role switcher** for users with more than one role: planned F23.1 (Sprint 5).

## 4. Definition of finished for every screen (CR9)

A screen counts as finished only when all of these hold. F15.15 adds one test per screen and a checklist; X15.9 fails CI on a `ComingSoon` placeholder or mock data in production paths.

1. Appears in the menu of the roles that may use it, and in no other role's menu.
2. Route guard with a Forbidden page for roles without permission (direct URL).
3. Uses the real API through the typed client. Mock handlers exist only for tests and opt-in dev mode; production builds force real mode.
4. Handles loading, empty, error and forbidden states (loading skeleton, friendly empty state, retry on error, Forbidden).
5. Form validation with plain-language errors mapped from the API, no business rule duplicated in the frontend.
6. Minimalistic design with simple, labelled icons.
7. Works at 360 px, tap targets at least 44 px, keyboard operable, axe check passes.
8. At least one frontend test (vitest and MSW).
9. Included in the 10-step end-to-end flow (X15.4 to X15.8).

## 5. Screens (full CR9 list with verified status)

Status as of 2026-11-30. "Built" rows still need CR rework where noted.

| Screen | Status | Task IDs and notes |
|---|---|---|
| App shell (role menu, Front Staff branch selector) | Built (menu from `/me`; Front Staff branch picker). Categories entry missing | F13.2, F12.1, X13.1 |
| Login, forced password change, account password | Built | Sprint 1 |
| Branches, Users (one-time password shown once) | Built | Sprint 1; role assignment F23.1 |
| Category Manager (create, rename, reorder, deactivate and reactivate, empty state) | Built (F11.1), not in menu | F13.2 |
| Attribute Manager | Partial: label, key, type, options, required, active and reorder built; unit, searchable, show-in-list, help text and date type missing | F13.5 |
| Dynamic item list (columns and filters from attributes) | Partial: columns only for the first three attributes when a category is chosen; no attribute filters; fixed Brand column and filter; single "Selling price" column | F11.3 (remainder), F14.3 |
| Add and Edit Item (dynamic fields) | Partial: dynamic category attributes built (F11.2); wrong parts are the mandatory Brand select, the single "Selling price" field, one image only, no notes | F14.3, F14.6, F15.14 |
| Item detail | Partial: shows brand, single price, average cost for permitted roles and branch availability; no range, no branch prices | F14.5 |
| Price section and branch overrides on the item form | Planned | F14.6, F15.2 |
| BA Request price change; BA My requests (withdraw); SA and WA requests list with approve and reject | Missing (P2) | F15.10 |
| Warehouse page (total, unassigned, in transit, assigned per item; attribute search and filters; low and zero flags) | Missing: `/warehouse` is a "Not built yet" placeholder | F14.7 |
| Intake form (creates unassigned stock) | Partial: goods receipts screen built on the old supplier and cost model | F14.8 |
| Assign to branches (several branches in one action, over-assignment blocked) | Partial: single-destination dispatch form | F14.11 |
| Assignments list (with status) | Partial: dispatches list | F15.3 |
| Adjustment form (damage, loss, found, count) and movement history | Missing (the contract has `/stock/movements/`, no screen uses it) | F15.4 |
| BA incoming assignments: approve or reject | Partial: receive screens built, reject needs a reason; outcome wording still follows the old shortfall model | F13.1, F15.3 |
| BA branch transfer (own-branch stock to another branch) | Partial: same dispatch form | F14.4 |
| Receipt approve or reject screen | Partial, see incoming assignments | F13.1, F14.4 |
| Sell screen (customer info, price per line) | Partial: lines, quantity and payment method built; no customer fields, no per-line price, price comes from the single price list | F14.10, F15.12, F15.11 (P2 repeat-customer picker) |
| Sale confirmation | Partial: inline summary, no receipt number | F14.10, F15.5 |
| Sales list and sale detail | Partial: list with expandable lines; no detail route, no customer column | F15.5 |
| E-receipt view and PDF download | Missing | F15.5 |
| Share by email and by secure link | Missing | F15.6 |
| Public receipt page (no login, no navigation, mobile friendly, expired-link message) | Missing | F15.6 |
| Void screen (reason, new receipt or credit note) | Partial: "Cancel" with reason built, no reversal receipt | F15.7 |
| Reports page (Sales and Stock tabs per role, history daily, weekly, monthly, on-demand range, PDF and CSV or Excel download) | Missing (only an audit-log CSV export exists) | F15.8 |
| Audit log screen (per-role scope, SA filters, before and after) | Partial: built with filters user, branch, action, target, date and CSV export; scope is server-side; missing job-type and role filter, before and after rendering and the new event kinds | F14.1, F14.9 |
| Notifications (bell wired to the single notification system) | Missing | F15.9, later F19.1 |
| Dashboard (built) | Built, with two "planned" placeholder cards (Stock value at cost, Items without a selling price) to remove | F16.1 |
| Find, CSV import, Stock, Shortfalls | Built. Import still expects laptop-era columns; Shortfalls follows the old model | F15.13, F13.1 |
| Fresh-install empty states | Partial: categories and items have them; no "create a category" / "ask an admin" prompt on Add Item, Home, Stock, Warehouse | F13.3 |
| Role-by-screen test matrix | Missing | X15.3, F15.15 |
| 10-step end-to-end flow | Missing | X15.4, X15.5, X15.6, X15.7, X15.8, X15.10 |

## 6. Screen requirements in detail

### 6.1 Login and branch selection (built)

Login with user ID and password, clear errors, throttling message. Front Staff pick their working branch after login; the top bar shows it and the switch control changes it. Switching drops cached branch-scoped data. Other users go to their default workspace. Forced password change at first login (built).

### 6.2 Category Manager and Attribute Manager (CR1; Category Manager built, Attribute Manager partial)

- Visible to Super Admin and Warehouse Admin only (CR2). Others get Forbidden.
- Fresh install: no categories. SA and WA see "Create your first category"; everyone else sees "Ask an admin to set up categories" (F13.3).
- Categories: create, rename, reorder, deactivate and reactivate. A category with items is never hard-deleted.
- Attributes per category: label, internal key (auto, unique in the category), type (text, number, yes or no, date, single-select, multi-select), required, unit, options, searchable or filterable, show-in-list, order, help text. Deactivate instead of delete. The type is locked once values exist. Options can be added; removing an option in use is blocked and the server message is shown clearly. Brand, type, model and specs are ordinary attributes (F13.5, F14.3).

### 6.3 Dynamic item list, Add and Edit Item, item detail (CR1, CR6, CR8)

- **List:** search (name, SKU, searchable attributes), category filter, status, and type-aware filters for the category's searchable attributes (select, multi-select, yes or no, number range, date). Columns come from show-in-list attributes. Changing the category changes columns and filters. No hard-coded field (F11.3 remainder).
- **Add and Edit:** core fields name, SKU, category, status, pictures (several, F15.14) and notes, plus the category's attributes rendered by type, with unit and help text, validated by the server. **Price section:** base minimum and maximum (0 < min <= max; the maximum is the list price) and "Different price for specific branches" with a bulk branch picker and per-branch min and max, prefilled from the base range, reason required for each override (F14.6). Visible to Super Admin and Warehouse Admin only. With zero categories the form shows the first-run prompt.
- **Detail:** specs, stock per branch, effective price by branch, history, deactivate item (F14.5). Super Admin and Warehouse Admin see all ranges; Branch Admin and Front Staff see only the effective range of their own selling branch; other branches show the maximum only. The frontend never fetches base ranges for roles that must not see them (CR8, X14.1).
- **Cost** is shown only when the API returns it (Super Admin and Warehouse Admin).

### 6.4 Warehouse module (CR7)

- **Warehouse page** (SA, WA full; BA only own-branch assignments; FS Forbidden): per item total, unassigned, in transit, assigned; search and filters by category attributes; low and zero flags (F14.7).
- **Intake** (SA, WA): creates unassigned stock (F14.8).
- **Assign to branches** (SA, WA): one action, one or more branches with a quantity each; over-assignment is blocked with a clear message; assigned stock stays with the warehouse until the receiving Branch Admin approves (F14.11).
- **Assignments list** with status (F15.3).
- **Adjustments** (damage, loss, found, count) with a mandatory reason, append-only, and the **movement history** (F15.4).
- **Incoming assignments** for Branch Admin: approve or reject; rejection needs a reason, the status becomes Rejected and the stock returns to the sender. The wording says so (F13.1, F15.3).
- **Branch transfer** (SA; BA own-branch stock only): assign own-branch stock to another branch (F14.4). WA and FS do not see it.

### 6.5 Sell, sales, e-receipts (CR5, CR8)

- **Sell** (SA, BA own branch, FS at the selected branch; not WA): item lines with quantity and a price per line prefilled with the maximum; the seller may lower it. The range hint is shown only to roles allowed to see it; an out-of-range price shows the server's error inline. The sale is rejected server-side if any line is outside the effective range, and no role is exempt. Customer block: name and contact required, email optional but prompted, format validation, consent wording shown (F14.10, F15.12). A repeat-customer picker by phone is P2 (F15.11).
- **Sale confirmation** shows the receipt number and links to the e-receipt.
- **Sales list and detail** (scoped per role): lines, totals, customer details only for roles that can view the sale (F15.5).
- **E-receipt** view and PDF download (anyone who can view the sale); it never shows the minimum price or a discount against the range (F15.5). **Share** by email and by a secure, expiring, revocable link (F15.6). **Public receipt page** outside the login, mobile friendly, no navigation, with an expired or revoked link message (F15.6).
- **Void or reverse** (SA, BA own branch): reason required, shows the new receipt or credit note; FS and WA do not see it. Completed sales are never edited in place (F15.7).

### 6.6 Reports (CR5c, F15.8)

One Reports page. Tabs per role: Sales (SA all branches with branch, category and staff filters; BA own branch) and Stock (SA, WA all branches and warehouse; BA own branch). WA sees Stock only; FS has no Reports. History lists for daily, weekly and monthly reports with download, an on-demand form for any range, PDF and CSV or Excel downloads, and a generating status. Reports are immutable and downloads are audit-logged by the server.

### 6.7 Audit log (CR4, F14.1, F14.9)

Super Admin: everything with filters (job type or role, date range, branch, action type, user). Warehouse Admin: warehouse users only. Branch Admin: own-branch users only. Front Staff: no menu entry, no page, 403 shows Forbidden. Read-only, with who, what, when and before and after values. No audit widget, link or export for roles outside their scope (the Dashboard renders no audit data today; to be confirmed by F14.9).

### 6.8 Price change requests (CR6b, P2, F15.10)

Branch Admin submits for the own branch (item, proposed max and min, reason), sees "My requests" and can withdraw. Super Admin and Warehouse Admin list pending requests and approve or reject (reason required on reject). One pending request per item per branch. Decisions notify through the single notification system.

### 6.9 Notifications (F15.9, F19.1)

One in-app notification system (D14): assignments, decisions and requests. The bell and unread badge are wired to it; the center page follows in Sprint 4.

### 6.10 Find, Stock, Import, Users and branches (built)

- **Find:** search by name, SKU and searchable attributes; stock at the working branch plus other branches with branch name, quantity and maximum price only.
- **Stock:** stock by location with a low-stock flag and search.
- **Import:** CSV upload, preview, error report with row numbers, confirm. Must move to generic category and attribute columns, no `condition` (F15.13).
- **Users and branches:** lists, forms, auto-generated ID, deactivate, reset password with a one-time password shown once.

### 6.11 Fresh install and empty states

A fresh install has no categories, items or stock. Every list and the Home screen show a friendly empty state with the next step for the role (F13.3). No seeded categories in production code or mocks (F13.4).

### 6.12 Store content (CR17, FST5.1)

A "Store" section in the drawer (`/store`, `/store/blocks/:id`) for the website content the backend keeps in `/cms/blocks/`: banners, slider slides, promo blocks, the announcement bar, collections and static pages. It opens only for a holder of `shop.content.manage` (Super Admin and Website Admin); the menu entry and both routes follow that action in `/me`, never a role name, and the server answers 403 to anyone else.

- **List:** kind, state in words (Draft, Scheduled, Live, Ended), schedule, filters by kind and state, a "New block" form that starts a draft.
- **Editor:** text fields, link, button label, slug, position, SEO fields; a collection also holds a searchable, orderable item list. Save sends the `version`; a stale one shows the server message with "Load the latest version".
- **Picture:** upload (JPEG, PNG, WebP, up to 5 MB) with required alt text, change alt text, remove after a confirm. The screen asks for alt text before sending; the server still decides.
- **Publishing:** "Publish now" (no dates) or "Schedule" (go-live and take-down times, shown in the browser's time zone), "Unpublish". Incomplete content is the server's `content_incomplete` answer, shown as it says.
- **Preview:** "Make a preview link" shows the secret link once (24 hours, a new link replaces the old), with Copy.
- **Versions:** newest first, "Go back to this version" or "the previous version" after a confirm (a new version; publish state and dates stay).
- 360 px, tap targets of 44 px or more, every action has a text label, state is never colour alone.

## 7. Forms and messages

- Inline validation next to each field, with plain-language messages taken from the API's errors.
- Confirmation messages after saving, friendly empty states, and a confirm step for risky actions (void a sale, deactivate a user, deactivate a category).
- Session expiry sends the user to login with a clear message.
- No personal data (customer name, contact, email) in the console, in URLs or in logs (X15.1).

## 8. Responsive design and accessibility

- Works at 360 px phone width, on tablets and on desktop, with no sideways scrolling.
- Tap targets of at least 44 px, full keyboard navigation, readable colour contrast, status never shown by colour alone.
- Every icon has a text label. English only for now.

## 9. Performance and reliability

- Lists are paginated and search is debounced. Loading states are shown, and errors offer a retry.
- No business logic is duplicated in the frontend. Money is handled as strings and cents, never floats. Writes carry idempotency keys.

## 10. Frontend tests

- **Component and integration tests** (vitest, React Testing Library, MSW, axe): about 35 test files exist covering the built features. Planned: one test per CR9 screen and a role-by-screen matrix (F15.15, X15.3).
- **End-to-end:** Playwright specs exist per feature, in mock mode and in real-API mode against the local backend. Planned: the 10-step CR9 flow in real-API mode (X15.4 to X15.8): create category and attributes, item with range and branch range, warehouse intake, assign to two branches (one approves, one rejects), sale with customer details and range checks, PDF, email and link share, reports per role, price change request, audit per role, and forbidden screens per role.
- Security tests: minimum-price leak (X14.1), customer PII leak (X15.1), public link abuse (X15.2).
- Tests run against mock responses in CI and against the real backend at the end of each sprint. Mocks must be empty by default, with no laptop-era fixtures (F13.4).

## 11. Frontend plan by sprint

The plan and day schedule live in `tasks.md`; this is a summary.

- **Sprints 1 and 2 (Days 1 to 10):** built and verified; MVP `v1.0.0`.
- **Sprint 3 (Days 11 to 15), `v1.1.0`:**
  - Day 11 (done or partial): F11.1, F11.2 done; F11.3 partial; F11.4 and X11.1 close-out open.
  - Day 13: F13.2 shell, F13.3 empty states, F13.4 neutral mocks, F13.5 attribute fields.
  - Day 14: F14.2 contract 0.10.0 sync, F14.3 remove Brand, F11.3 filters, F12.1 role guards, F13.1 rejection UI, F14.1 audit screen, F14.4 branch transfer and approval, F14.5 item detail, F14.6 price section, F14.7 warehouse page, F14.8 intake, F14.9 audit sweep, F14.10 sell screen, F14.11 assign to branches.
  - Day 15: F15.2 effective price, F15.3 assignments, F15.4 adjustments and history, F15.5 sales and e-receipt, F15.6 share and public page, F15.7 void, F15.8 reports, F15.9 notifications, F15.10 price requests, F15.11 repeat customer, F15.12 consent and masking, F15.13 CSV, F15.14 pictures, F15.15 screen tests, F15.1 release check, and X15.x end-to-end flows.
- **Sprint 4 (Days 16 to 20), `v1.2.0`:** F16.1 remove dashboard placeholders, F16.2 exclude the MSW worker from dist, F18.1 branch adjustments and reversals, F19.1 notification centre.
- **Sprint 5 (Days 21 to 25), `v1.3.0`:** F22.1 branch access requests, F23.1 role assignment and role switcher, F24.1 paginated pickers.
- **Sprint 6 (Days 26 to 30), `v2.1.0`:** F27.1 split payments, F28.1 daily close, F29.1 returns and refunds.
- **Sprint 7 (Days 31 to 35), `v2.2.0`:** F32.1 role dashboards and sales history filters, F33.1 price history, F34.1 activity and movement history.
- **Sprint 8 (Days 36 to 40), `v2.3.0`:** F37.1, F38.1, F39.1 extended report screens.
- **Sprint 9 (Days 41 to 45), `v2.4.0`:** F42.1 export buttons.
- **Sprint 10 (Days 46 to 50), `v2.5.0`:** F47.1 API key management, F48.1 remove template baggage and unused dependencies.
- **Sprint 11 (Days 51 to 55), `v2.6.0`:** F52.1 inspection and grading, F53.1 supplier screens, F55.1 final acceptance.

## 12. Frontend acceptance criteria

### Sprint 3 (`v1.1.0`, CR9 exit criteria, X15.10)

- Every screen in section 5 meets the definition of finished in section 4 and is reachable from the menu of the right roles only.
- A fresh install shows empty states; a Super Admin creates a category and attributes, then an item with a base range and a branch range.
- Warehouse intake, assignment to two branches, approval and rejection (stock returns to the sender) work through the screens.
- A sale with customer details is validated against the branch range (out of range blocked, in range completes), produces an e-receipt with PDF download, email and link share, and the public page opens without login.
- Reports and audit logs show per-role scope; Front Staff see neither.
- No `brand`, `condition` or laptop-era field remains in production code; no placeholder screens; no mock data in production paths.
- The signed checklist is recorded in `tasks.md`.

### Phase 1 complete (`v1.3.0`)

- Role switcher, notification centre, branch access requests and branch-level adjustments work end to end.

### Phase 2 complete (`v2.6.0`)

- Split payments, daily close, returns and refunds, extended reports and exports, API key management, inspection and grading, and supplier records are built and tested.
