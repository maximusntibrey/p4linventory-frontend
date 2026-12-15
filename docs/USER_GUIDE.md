# Quick User Guide

Status 2026-11-30: flows marked **Built** work today in `v1.0.0` / `v1.0.1`. Flows marked **Planned** are change requests delivered in Sprint 3 (`v1.1.0`) and are not available yet; the task IDs are in `tasks.md` (workspace root). A flow marked Built may still change when its change request lands.

## Sign in (Built)

Open the app, enter the Login ID and password provided to you, and complete a forced password change when prompted. Front Staff then choose their working branch.

## Navigation (Built)

The menu shows only what your role may do. The top bar shows the active branch and your Login ID. Front Staff choose a branch after login and can switch it. If you open a page you may not use, you see a Forbidden page.

## Built flows

1. **Items:** Super Admin or Warehouse Admin adds and edits items, sets status and uploads a permitted image. The Category Manager and the category-driven item form are built (F11.1, F11.2); the form still asks for a Brand and a single selling price, which Sprint 3 replaces.
2. **Categories and attributes:** Super Admin or Warehouse Admin creates categories and attributes. A new system has none: create the first one. (Unit, help text and "show in list" settings are planned, F13.5.)
3. **Receive stock:** Warehouse Admin records a supplier receipt, reviews the lines and confirms.
4. **Dispatch:** Warehouse Admin selects a destination branch and dispatches available stock.
5. **Receive a delivery:** Branch Admin enters received quantities, reviews shortfalls and confirms, or rejects with a reason.
6. **Sell:** find an item, enter whole quantities, choose payment and confirm. Today the price comes from the single price list.
7. **Find:** search an item and compare branch quantities without seeing costs.
8. **Audit log and shortfalls:** authorised users open them from the menu. A shortfall cannot be resolved without a note.
9. **Import:** upload a CSV, preview, fix the row errors and confirm.
10. **Services (when switched on):** Services > a job number opens the job screen. It shows the status in words, what the customer owes and has paid, the device and fault, and the quote revisions (edit the draft, issue it, record the customer's approval or decline). Parts are taken from the branch stock and can be returned or written off with a reason. Payments are recorded as a deposit, part payment, final payment or refund; a mistake is corrected with a reversing entry, never by editing. Each payment has a receipt PDF and the job has an intake receipt PDF, both drawn by the server. "Move this job" lists only the moves the system offers you; if one is refused, the reason is shown. Cost, margin and the audit trail appear only for people the system allows to see them.

## Planned flows (Sprint 3, `v1.1.0`)

- **Price ranges (F14.6):** items get a minimum and a maximum price, with optional different prices for specific branches. The maximum is the list price.
- **Warehouse page (F14.7):** per item total, unassigned, in transit and assigned stock; intake (F14.8); assign to several branches at once (F14.11); adjustments for damage, loss, found and count, and the movement history (F15.4).
- **Rejecting a delivery (F13.1):** the stock goes back to the sender and the status is Rejected.
- **Sell with customer details (F14.10):** customer name and contact are required, email is optional; the price on each line starts at the maximum and can be lowered within your branch's range. A price outside the range is refused.
- **E-receipts (F15.5, F15.6):** every sale gets a numbered receipt. Download the PDF, share by email or by a secure link; the customer opens the link without logging in and the link can expire or be revoked.
- **Void a sale (F15.7):** Super Admin or Branch Admin (own branch) reverses a sale with a reason and a new receipt or credit note is issued.
- **Reports (F15.8):** Sales and Stock tabs by role, daily, weekly and monthly history, on-demand ranges, downloads. Warehouse Admin sees stock reports only; Front Staff have no reports.
- **Price change requests (F15.10, P2):** a Branch Admin asks for a new price for the own branch; Super Admin or Warehouse Admin approves or rejects.
- **Notifications (F15.9):** the bell shows assignments, decisions and requests.
- **Audit log by role (F14.1):** Front Staff see none; Branch Admin sees own-branch users; Warehouse Admin sees warehouse users; Super Admin sees everything with filters.

## What each role sees (final matrix, CR2)

Super Admin: everything. Warehouse Admin: categories, items, ranges, warehouse, stock reports, price requests; no selling, no receipt approval. Branch Admin: own branch only; sells, approves receipts, transfers own stock, voids own sales, own reports. Front Staff: sells and shares receipts at the chosen branch, finds items; no warehouse page, no reports, no audit log.

## Accessibility

The interface works at 360 px phone width, uses 44 px minimum targets, labels icons and fields, shows status with words and icons, and supports keyboard navigation.

## Local test access

Use only the local development Login IDs and passwords from `.env`. Do not reuse production credentials or enter real customer or payment data into the local environment. A Word copy (`USER_GUIDE.docx`) exists and is out of date; it is not updated here.
