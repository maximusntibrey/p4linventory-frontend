# contract/

This folder holds the frontend's own copy of the backend's OpenAPI contract (`openapi.yaml`).

It is filled **only** by a deliberate "sync contract" step:

```
npm run contract:sync -- <path-or-url-of-published-openapi.yaml>
```

which copies the file here and runs `npm run contract:gen` (openapi-typescript -> `src/api/schema.d.ts`).

Never edit `openapi.yaml` by hand and never hand-write API types. To change the contract: propose, agree with the owner, update the backend's published file, then sync here. No imports, symlinks or relative paths into the backend folder.

## Status (verified 2026-11-30)

- Current contract version: **0.9.0**, identical to the backend copy at `docs/api/openapi.yaml` in the backend repo. It adds generic categories and attributes; everything else is still the pre-change model (a single `selling_price`, five roles including `central_warehouse`, "dispatches", "shortfalls", "activity-log", sale "cancel").
- Planned: **0.10.0** in Sprint 3 Day 14 (task F14.2, after the backend publishes it in B14.2): permission codes per the final matrix, price ranges and overrides, warehouse, assignments and rejection, customers, receipts and sharing, reports, price change requests, notifications, scoped audit; removes the legacy `/item-categories/`, `/item-field-definitions/` and `/brands/` endpoints. Then **1.0.0** at release.
- Syncing is a deliberate step: propose, agree, backend publishes, then `npm run contract:sync` here, regenerate the client and the MSW mocks, and run the drift check. Breaking changes only at a sprint boundary. Never edit `openapi.yaml` by hand.
- The public website API returns the maximum price only, never the minimum. Branch Admin and Front Staff responses must carry only the own branch's effective range.
- No imports, symlinks or relative paths into the backend folder.
