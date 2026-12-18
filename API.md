# CRM API reference (generated from the code)

Base URL: `/api/v1`. Send `Authorization: Bearer <token>` on every call except login and webhooks. Errors are `{ error, details? }` (400 validation, 401 token, 402 plan limit, 403 role/subscription, 404 not found or out of your scope, 409 conflict, 413 body too large, 429 rate limit).

**Roles:** `AGENT` sees only his own customers/deals/tasks · `MANAGER` sees himself + his team and can import/export, delete, assign, set invoice status · `COMPANY_ADMIN` sees the whole company and manages settings, users and the audit log.

## Auth

| Method | Path | Who |
|---|---|---|
| POST | `/api/v1/auth/login` | public (rate limited) |
| GET | `/api/v1/auth/me` | any signed-in user |
| POST | `/api/v1/auth/change-password` | any signed-in user |

## Customers

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/customers` | any signed-in user |
| GET | `/api/v1/customers/export` | manager + admin |
| GET | `/api/v1/customers/template` | manager + admin |
| GET | `/api/v1/customers/trash` | manager + admin |
| POST | `/api/v1/customers/import` | manager + admin |
| POST | `/api/v1/customers/bulk-assign` | manager + admin |
| POST | `/api/v1/customers` | any signed-in user |
| GET | `/api/v1/customers/:id` | any signed-in user |
| PATCH | `/api/v1/customers/:id` | any signed-in user |
| POST | `/api/v1/customers/:id/whatsapp` | any signed-in user |
| DELETE | `/api/v1/customers/:id` | manager + admin |
| POST | `/api/v1/customers/:id/restore` | manager + admin |
| DELETE | `/api/v1/customers/:id/permanent` | company admin |

## Deals (pipeline)

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/deals` | any signed-in user |
| POST | `/api/v1/deals/stale/follow-ups` | manager + admin |
| GET | `/api/v1/deals/:id/history` | any signed-in user |
| POST | `/api/v1/deals` | any signed-in user |
| PATCH | `/api/v1/deals/:id` | any signed-in user |
| DELETE | `/api/v1/deals/:id` | any signed-in user |

## Tasks

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/tasks` | any signed-in user |
| POST | `/api/v1/tasks` | any signed-in user |
| PATCH | `/api/v1/tasks/:id` | any signed-in user |
| DELETE | `/api/v1/tasks/:id` | any signed-in user |

## Timeline

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/activities` | any signed-in user |
| POST | `/api/v1/activities` | any signed-in user |

## Invoices

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/invoices` | any signed-in user |
| GET | `/api/v1/invoices/:id` | any signed-in user |
| POST | `/api/v1/invoices` | any signed-in user |
| PATCH | `/api/v1/invoices/:id` | any signed-in user |
| DELETE | `/api/v1/invoices/:id` | manager + admin |

## Commissions

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/commissions` | any signed-in user |
| GET | `/api/v1/commissions/:userId/invoices` | any signed-in user |

## Message templates

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/templates` | any signed-in user |
| POST | `/api/v1/templates` | manager + admin |
| PATCH | `/api/v1/templates/:id` | manager + admin |
| DELETE | `/api/v1/templates/:id` | manager + admin |

## Messages (SMS / WhatsApp API)

| Method | Path | Who |
|---|---|---|
| POST | `/api/v1/messages/send` | any signed-in user |

## Dashboard

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/dashboard` | any signed-in user |

## Company settings

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/tenant` | any signed-in user |
| PATCH | `/api/v1/tenant` | company admin |
| POST | `/api/v1/tenant/rotate-webhook-secret` | company admin |
| GET | `/api/v1/tenant/audit-logs` | company admin |
| GET | `/api/v1/tenant/custom-fields` | any signed-in user |
| POST | `/api/v1/tenant/custom-fields` | company admin |
| DELETE | `/api/v1/tenant/custom-fields/:id` | company admin |
| GET | `/api/v1/tenant/stages` | any signed-in user |
| POST | `/api/v1/tenant/stages` | company admin |
| POST | `/api/v1/tenant/stages/reorder` | company admin |
| PATCH | `/api/v1/tenant/stages/:id` | company admin |
| DELETE | `/api/v1/tenant/stages/:id` | company admin |

## Team

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/users` | any signed-in user |
| POST | `/api/v1/users` | company admin |
| PATCH | `/api/v1/users/:id` | company admin |

## Platform admin

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/admin/plans` | super admin |
| PATCH | `/api/v1/admin/plans/:id` | super admin |
| GET | `/api/v1/admin/stats` | super admin |
| GET | `/api/v1/admin/tenants` | super admin |
| POST | `/api/v1/admin/tenants` | super admin |
| PATCH | `/api/v1/admin/tenants/:id` | super admin |
| POST | `/api/v1/admin/tenants/:id/rotate-webhook-secret` | super admin |

## Webhooks

| Method | Path | Who |
|---|---|---|
| POST | `/api/v1/webhooks/invoices/:slug` | accounting system (x-webhook-secret header) |

## Business rules the UI must know

**Customers.** Delete is soft (trash): `DELETE /customers/:id` -> `GET /customers/trash` -> `POST /customers/:id/restore`; permanent delete is admin-only and only from the trash. A phone that exists in the trash returns 409 with a message telling the user to restore it. Agents cannot reassign, cannot change the opening balance. `GET /customers/:id` also returns `whatsappUrl`.

**Deals.** Every deal from `GET /deals` carries `daysInStage`, `daysSinceContact`, `isStale`, `staleThresholdDays` and `stage` (use `isStale` to colour the card; `?stale=true` filters). `PATCH /deals/:id` with a new `stageId` moves it (history row + timeline entry). **Moving to a Lost stage requires `lostReason`** (400 otherwise). A deal cannot be created in a Lost stage. History: `GET /deals/:id/history`. When the company enabled `autoInvoiceOnWin`, moving to Won returns `draftInvoiceNumber`.

**Forgotten deals.** An open deal is stale when it has neither moved stage nor had a call/note/email/message for `staleDealDays` (company default 7; per-stage override `staleAfterDays`). A background job (every `JOBS_INTERVAL_MINUTES`, default 60) creates ONE follow-up task per stale deal per threshold period (`source = "STALE_DEAL"`, assigned to the owner). Managers can trigger it now with `POST /deals/stale/follow-ups`. Company switch: `autoFollowUps`.

**Invoices.** Draft never counts toward `totalPurchases`/tier; SENT and PAID do. Invoices that came from the accounting system (`externalId`) are read-only. Agents may create DRAFT/SENT and move DRAFT->SENT; only managers can create or set PAID. Only drafts can be deleted. `GET /invoices` is paged: `{ items, total, page, pageSize }`.

**Commissions.** Only PAID invoices earn. Seller = the customer's agent when the invoice became paid; the seller's `commissionRate` (set via `POST/PATCH /users`, percent) is snapshotted on the invoice. Month = month of `paidAt`. A refund/revert (leaving PAID) removes the commission. `GET /commissions?month=2026-11` returns one row per seller visible to the caller.

**WhatsApp button.** `POST /customers/:id/whatsapp` with `{ templateId? , text? }` returns `{ url, text }` (open `url` in a new tab) and logs a MESSAGE on the timeline, which counts as contact. Template placeholders: `{{name}} {{company}} {{agent}} {{tenant}}`. Local numbers are converted with the company's `defaultCountryCode` (20 Egypt, 966 KSA, 971 UAE...).

**Company settings (`PATCH /tenant`, admin).** `staleDealDays`, `autoFollowUps`, `autoInvoiceOnWin`, `defaultCountryCode`, `vipThreshold`/`normalThreshold` (changing them re-tiers every customer; response has `reclassified`), `sms`/`whatsapp` (`apiUrl` https only, `apiKey` stored encrypted, send `apiUrl: ""` to remove), `defaultAssigneeId` (owner of customers created by the invoicing webhook).

**Environment.** `DATABASE_URL`, `JWT_SECRET` (32+ chars in production), `SETTINGS_ENCRYPTION_KEY` (64 hex chars), `CORS_ORIGIN` (comma separated), `PORT`, `TRUST_PROXY_HOPS`, `JOBS_ENABLED`, `JOBS_INTERVAL_MINUTES`.
