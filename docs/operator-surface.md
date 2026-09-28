# CartBee Operator Surface & Headless Admin

CartBee Admin (`apps/admin`) is an operator client of CartBee. It answers the primary question:

> *"Can a vendor operate CartBee without touching the database, writing scripts, or adopting CartBee's storefront conventions?"* — **YES.**

---

## 1. Architectural Invariant

**The admin is a client of CartBee.**

- The admin lives in `apps/admin` and consumes only `@cartbee/sdk` and public shared types.
- It contains **zero** imports from:
  - `@cartbee/database`
  - private `@cartbee/core` internals
  - repository implementations
  - migration code
  - direct SQL helpers
- The admin is enforced by a hard test in `test/boundaries.test.mjs`.
- If an admin operation is required, the public/operator API and SDK contract are extended; private shortcuts are forbidden.

---

## 2. Store Bootstrap

A fresh CartBee deployment has a bounded path from empty database to operable store:

```bash
# 1. Run migrations and provision store
npm run db:migrate

# 2. Start server runtime (API + background queues + test payment provider)
npm run dev

# 3. Start operator admin interface
npm run admin
```

Open `http://localhost:3001` in your browser. Configure the API endpoint (`http://localhost:3000/v1`) and operator key (from your `.env`, e.g. `CARTBEE_OPERATOR_KEY`). The admin immediately verifies store authority and loads the store name and single-currency invariant.

---

## 3. Operator Workflows

### Overview
- Answers: *"Does my store require attention?"*
- Displays:
  - Operational health badge
  - Exceptional items needing reconciliation
  - Recent orders
  - Stock alerts
  - First-class empty states when the store is fresh

### Product Management
- Create, edit, archive, and unarchive products.
- Fields: Title, Slug, Description, Status (`active` / `archived`), Variants (Title, SKU, Price, initial inventory).
- Enforces single-store currency and unique SKUs.
- SDK Parity: `cartbee.admin.products.*`

### Inventory
- View real-time available quantity vs reserved stock.
- Atomic stock adjustments with either a delta (`+/- count`) or exact quantity, requiring an audit reason.
- Inspect active bounded reservations with countdown timers.
- Emits `inventory.changed` domain events.
- SDK Parity: `cartbee.admin.inventory.*`

### Orders & Fulfillments
- Independent display of lifecycle states:
  - **ORDER**: `open`, `confirmed`, `completed`, `cancelled`
  - **PAYMENT**: `pending`, `requires_action`, `authorized`, `captured`, `failed`, `cancelled`, `partially_refunded`, `refunded`
  - **FULFILLMENT**: `pending`, `processing`, `fulfilled`, `cancelled`
- Legal order cancellation (only legal when unpaid/open, or when 100% refunded and fulfillment is not in progress).
- Advance fulfillment: Request → Begin → Resolve (marks order `completed`).
- SDK Parity: `cartbee.admin.orders.*`, `cartbee.fulfillments.*`

### Serious Refund Workflow
- Strict multi-step refund dialog:
  - Displays Captured Amount, Already Refunded, and Maximum Refundable Amount.
  - Requires refund amount and explanation reason.
  - Requires explicit confirmation checkbox before submission.
  - Correctly reflects provider outcomes: `SUCCESS`, `KNOWN_FAILURE`, or `UNKNOWN`.
  - Rejects over-refunds at both UI and API levels.

### Operations & Reconciliation
- Surfaces exceptional states:
  - `UNKNOWN` payments or refunds
  - Failed background jobs
  - Expired inventory holds
- Allows authorized operators to trigger manual reconciliation (`cartbee.payments.reconcile`, `cartbee.refunds.reconcile`).
- Displays operation key, entity ID, state, attempts, next action, and provider errors.

### Minimal CMS Primitives (Structured Content)
- Portable content entries: `ContentType` and `ContentEntry`
- Fields: `id`, `storeId`, `type`, `slug`, `status` (`draft` | `published` | `archived`), `data`, `metadata`, `createdAt`, `updatedAt`
- Storefronts read published content entries via `cartbee.content.getBySlug(...)`.
- Operators create, update, publish, and archive content without template or theme coupling.
- SDK Parity: `cartbee.content.*`

### Plugins
- Read-only visibility into installed plugins, active status, and granted event/payment capabilities.
- SDK Parity: `cartbee.admin.plugins.*`

### Settings
- Store Name and metadata management.
- Currency inspection (immutable invariant).
- Inventory reservation timeout configuration (in milliseconds).
- SDK Parity: `cartbee.admin.settings.*`

---

## 4. Verification

```bash
# Run unit and integration tests including boundary assertions
npm test

# Run build verification for all packages, server, storefront, and admin
npm run check

# Run browser automated smoke tests for storefront and admin UI
npm run test:browser
```
