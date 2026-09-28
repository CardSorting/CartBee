# Operating the managed CartBee service

Audience: CartBee engineering and service operators. Customers integrate through SDK/HTTP; they do not operate these components. This runbook documents the current host; managed onboarding and production certification remain roadmap gates.


## Deployment contract

Run `apps/server/start.mjs` through its npm workspace script as one long-lived
Node process. It hosts Next.js and one BroccoliQueue/BroccoliDB runtime together.
Use PostgreSQL or a server-side Supabase PostgreSQL connection for commerce.

Do not use a serverless filesystem, ephemeral queue disk, `next start` instead
of the supplied host, or multiple processes/replicas opening the same queue
workspace. BroccoliQueue's duplicate-owner detection is process-local, **not** a
cross-process lock. API portability does not imply this embedded queue is distributed.

Terminate TLS at your reverse proxy. Configure body/header/time limits and rate
limits there before exposing anonymous cart creation to the internet. The sample
host binds loopback by default. Auth is deliberately injected and minimal:
production credential issuance, rotation, user login, audit policies, and
operator administration are not implemented.

## Setup and migration

Build workspaces, set `.env`, then run `npm run db:migrate`. The current migrator applies numbered migrations 001–003 under a transactional advisory lock and records names in `cartbee.schema_migrations`. Upgrade fixtures, applied-SQL integrity and restore evidence remain hardening work; do not rewrite already-applied migrations.

The host verifies that the configured store exists; it does not run schema DDL on
request. Currency is fixed at initial store provisioning, and existing store
configuration is not silently overwritten.

The private `cartbee` schema should not be added to Supabase's exposed Data API
schemas. Use a dedicated server DB role with only the necessary schema/table/
sequence privileges. Never give database credentials to a browser or operator credentials to a customer-facing storefront. CartBee Admin uses the authorized operator contract; production session handling is a separate managed release gate.

## Keys, metadata, logs

- Use distinct random operator and cart-HMAC secrets of at least 32 characters.
- Public keys identify a store; they are expected to be visible.
- Cart tokens and cart-creation idempotency keys are shopper capabilities. Do not
  log them or put them in URLs. Store only token hashes.
- The HMAC secret must remain stable for retrying cart creation after deploy.
- Catalog metadata is returned publicly. It is not a secret store.
- Logs include request IDs or event/order IDs, not authorization headers.
- The bundled order-log plugin demonstrates asynchronous delivery; its log lines
  may repeat and must not be treated as exactly-once accounting.

Use a separate SDK instance for each shopper/session in shared servers. SDK token
maps are convenience state, not an authentication boundary.

## Backups, retention and recovery

Back up PostgreSQL commerce state **and** the BroccoliDB queue directory. The
outbox's dispatched flag means jobs were durably handed to the local queue;
deleting that disk after dispatch loses pending deliveries. PostgreSQL events
remain available for a deliberate replay/reconciliation operation, but this
milestone does not include an automatic replay CLI.

Queue terminal records retain seven days by default. Producer deduplication
expires with them. External effects need their own durable idempotency. Commerce
events and HTTP idempotency records currently have no automatic retention policy;
plan archival/deletion for your deployment before unbounded use.

Monitor `worker.queue.getOverview()` and reported errors. Inspect failed jobs and
decide whether to retry them after repairing the underlying cause. Queue handlers
have bounded attempts; repeated failures do not silently disappear.

BroccoliDB WAL grows until checkpointing. Its public `checkpoint()` and backup
procedures remain available to a host-owned database through the queue's database
reference; schedule maintenance appropriate to your workload, outside requests.
Do not checkpoint/restore with another process writing the workspace. Consult the
existing BroccoliDB operations documentation for corruption recovery; never
delete a corrupt WAL merely to make startup succeed.

SIGINT/SIGTERM stops HTTP intake, drains requests, closes queue work and flushes
BroccoliDB before closing the server. Persistent storage, backup consistency and
crash-recovery drills remain operator responsibilities.

## Correctness and deliberate limitations

- One currency per store; no currency conversion or float money.
- Inventory is not reserved by carts or checkout. It is consumed atomically when
  the unpaid order is placed. Concurrent buyers may receive `out_of_stock`.
- A started checkout locks its cart and freezes its quote. No expiry/reopen flow.
- Checkout completion creates an open order with a bounded inventory reservation. Payment, refund, cancellation and fulfillment lifecycles are implemented; a real provider integration remains release-gated.
- The bundled provider is deterministic test-only. Advanced tax/shipping and customer/address collection are not implied by the managed-service decision; validate the intended pilot business scope.
- Coarse per-store locks serialize reads and writes. Measure before optimizing.
- Plugin grants constrain provided capabilities, not Node's ambient permissions.
- Admin is an existing SDK client. The managed-service product does not require customers to operate a database, queue, message broker or container orchestrator.

The integration suite uses real PostgreSQL and local persistent queue files. It
proves tested transaction/delivery boundaries, not payment readiness, horizontal
scalability, disaster recovery completeness, or production security certification.

## Managed environments

CartBee owns store provisioning, secrets, persistence, backups, runtime identity and provider configuration. Keep test and production credentials, databases/queue workspaces and provider identities separated by the managed environment decision before a live pilot. Do not infer enforcement from a `pk_` name or rely on private source for security. The current sample host is not a completed account/billing/environment control plane.
