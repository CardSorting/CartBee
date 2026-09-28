# CartBee vendor administration

CartBee Admin is a client of the managed service using SDK/operator contracts. Vendor operators do not need engine/database access. Managed account onboarding and environment credential issuance remain release-gated; this guide describes implemented commerce workflows.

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

## 2. Connect the Admin

Use the CartBee-provided Admin and the operator authority issued for the intended store/environment. Keep it separate from storefront credentials. Production identity/session controls are a release gate; the current static-key developer bootstrap is not a production login service.

CartBee engineers can use [internal development setup](internal/engine-development.md) to run the API/Admin locally. Engine migrations and deployment are CartBee responsibilities, not vendor onboarding steps.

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

## 4. Internal engineering verification

```bash
# Run unit and integration tests including boundary assertions
npm test

# Run build verification for all packages, server, storefront, and admin
npm run check

# Run browser automated smoke tests for storefront and admin UI
npm run test:browser
```
