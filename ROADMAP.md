# CartBee rolling roadmap

Generated from [docs/roadmap.json](docs/roadmap.json). Edit that file, then run `npm run roadmap:update`; do not edit this view directly. Last curated: 2026-09-28.

## Current window

- **Active:** None.
- **Blocked (still consumes capacity):** None.
- **Dependency-ready candidates:** R01.
- **Next eligible for decision review:** R01: Establish a trustworthy development baseline
- **Implementation limit:** one active or blocked iteration. Eligibility does not imply ADR acceptance or release authorization.

## Product and release target

**Commercial managed CartBee service + developer SDK.** The [product decision](docs/product-decision.md) supersedes public-engine/self-hosted distribution. Keep the working architecture. Customers own their application; CartBee owns operating commerce. Only reviewed SDK/types/docs/examples are developer artifacts; engine, persistence, plugins and recovery internals remain private. No pricing, billing hierarchy or customer-code runtime is implied.

## Why this order

The current code already implements catalog, checkout, payment/refund lifecycle, reservations, fulfillment, structured content, and an admin. Migrations 001–003 already have a ledger. Establish repeatable evidence, then validate an external sandbox journey early. Introduce service signals before crash experiments. Use actual technical dependencies rather than a single artificial chain: SDK packaging need not wait for a live gateway, and operator identity need not wait for crash testing. Prove managed test/live separation before the real provider adapter. Converge managed-service and SDK release prerequisites before the pilot. This is an evidence order, not a delivery-date promise.

Baseline evidence: `npm run check` passed on 2026-09-28 at the initial project snapshot (commits fa9bce8 and 6065147): 33 tests, all three application builds, and one host smoke test. Browser smoke tests were not rerun in that baseline check. Existing server build output included a dynamic filesystem-tracing warning. Prior checks do not satisfy future iteration gates.

## Ordered backlog

| ID | Outcome | State / horizon / risk | Depends on | Decision |
| --- | --- | --- | --- | --- |
| R01 | Establish a trustworthy development baseline | queued / now / medium | None | [ADR](docs/adr/0003-repeatable-quality-gates.md) |
| R11 | Validate an external customer and operator journey early | queued / next / medium | R01 | [ADR](docs/adr/0012-vertical-slices.md) |
| R02 | Prove schema upgrades and integrity | queued / next / high | R01 | [ADR](docs/adr/0004-forward-schema-evolution.md) |
| R10 | Define service signals before reliability experiments | queued / next / medium | R01 | [ADR](docs/adr/0011-service-objectives.md) |
| R03 | Prove hard-crash recovery and shutdown bounds | queued / next / high | R02, R10 | [ADR](docs/adr/0005-crash-recovery-contract.md) |
| R04 | Introduce production operator authority | queued / next / high | R01 | [ADR](docs/adr/0006-operator-authority.md) |
| R13 | Prove managed test/live and integration boundaries | queued / next / high | R04 | [ADR](docs/adr/0015-managed-environment-boundaries.md) |
| R05 | Ship one sandbox payment adapter | queued / next / high | R03, R11, R13 | [ADR](docs/adr/0007-payment-provider-conformance.md) |
| R06 | Make recovery operable and rehearse restoration | queued / next / high | R03, R04, R10 | [ADR](docs/adr/0008-operations-and-replay.md) |
| R07 | Release the standalone developer SDK and HTTP contract | queued / next / medium | R11 | [ADR](docs/adr/0009-versioned-release-and-pilot.md) |
| R12 | Review application and release supply-chain risks | queued / later / high | R04, R07 | [ADR](docs/adr/0013-security-and-supply-chain.md) |
| R09 | Enforce release controls and rehearse progressive delivery | queued / later / high | R01, R10, R12 | [ADR](docs/adr/0010-progressive-delivery.md) |
| R08 | Run a bounded managed-service pilot | queued / later / high | R02, R03, R04, R05, R06, R07, R09, R12, R13 | [ADR](docs/adr/0009-versioned-release-and-pilot.md) |

## Acceptance gates

### R01: Establish a trustworthy development baseline

Make CartBee internal development and managed releases repeatably verifiable without preparing a public engine distribution.

Revision: 2. Appetite: Split into independently reviewable slices; reassess after five working days without gate evidence.

Owner: Unassigned — assign before starting.

- [ ] **R01-G1** (test; pending): Root CI runs governance checks, npm run check, and both browser smoke tests from a clean checkout.
- [ ] **R01-G2** (test; pending): CI uses stable required-check names, read-only default permissions, pinned actions, final-revision checks, and failure artifacts. Verify a deliberately failing test causes the CI job to fail; repository ruleset enforcement is R09.
- [ ] **R01-G3** (test; pending): Developer docs lead with SDK/HTTP integration; deployment/recovery/internal-plugin docs stay internal. Distribution checks reject accidental engine publication and preserve Admin-as-client boundaries and third-party notices.

### R11: Validate an external customer and operator journey early

Prove an existing application can consume a CartBee-operated test environment without adopting CartBee UI, routing, deployment or internal infrastructure.

Revision: 2. Appetite: One reviewable vertical slice per PR; split the iteration if acceptance cannot be demonstrated within five working days.

Owner: Unassigned — assign before starting.

- [ ] **R11-G1** (test; pending): An isolated external SDK consumer and Admin use a CartBee-operated test endpoint to create stock, purchase, refresh/resume the cart, reconcile uncertainty, refund and fulfill separate orders. The developer installs only the SDK and never runs database/queue/migration tooling.
- [ ] **R11-G2** (test; pending): Exercise empty catalog, out-of-stock, network retry, duplicate submit, invalid cart credentials, and rejected cross-origin requests. UI flow has keyboard/focus and actionable error checks; browser assertions verify outcomes, not screenshots alone.
- [ ] **R11-G3** (review; pending): Record developer integration friction and time-to-first-sandbox-order; verify plain HTTP escape hatches and framework independence. Bound pilot tax/shipping/data needs, without treating customer self-hosting or engine modification as onboarding.

### R02: Prove schema upgrades and integrity

Protect existing commerce state during every subsequent iteration.

Revision: 1. Appetite: Split into independently reviewable slices; reassess after five working days without gate evidence.

Owner: Unassigned — assign before starting.

- [ ] **R02-G1** (test; pending): Fresh install, historical-schema upgrade, repeat migration, concurrent migrators, and failed migration are covered.
- [ ] **R02-G2** (test; pending): Applied-migration integrity and legacy-ledger adoption are explicit and tested.
- [ ] **R02-G3** (test; pending): A rollback-compatible upgrade or an isolated restore rehearsal preserves commerce invariants.

### R10: Define service signals before reliability experiments

Make degraded behavior visible before fault injection and provider rollout.

Revision: 1. Appetite: One reviewable vertical slice per PR; split the iteration if acceptance cannot be demonstrated within five working days.

Owner: Unassigned — assign before starting.

- [ ] **R10-G1** (test; pending): Define numerator/denominator and exclusions for valid checkout success, latency, outbox age, overdue recovery, and unresolved money. Separate provider declines from platform faults and prevent secret or unbounded-cardinality labels.
- [ ] **R10-G2** (test; pending): Controlled queue/provider/database faults change the intended signals and trigger actionable alerts. Distinguish liveness from dependency readiness and verify the operator can locate the affected store/operation.
- [ ] **R10-G3** (review; pending): Record baseline workload and measured latency/throughput/queue age with environment and sample size; set pilot targets before rollout. Money duplication and tenant leakage remain zero-tolerance invariants, not an error budget.

### R03: Prove hard-crash recovery and shutdown bounds

Close the gap between graceful restart tests and interrupted durable work.

Revision: 1. Appetite: Split into independently reviewable slices; reassess after five working days without gate evidence.

Owner: Unassigned — assign before starting.

- [ ] **R03-G1** (test; pending): Subprocess crash tests cover commit/enqueue/acknowledgement and provider-success/local-resolution boundaries.
- [ ] **R03-G2** (test; pending): Fault injection at each named persistence boundary proves zero duplicate external money effects, zero lost committed events, no overselling, and no double inventory release; report seeds, repeated runs, and any nondeterminism.
- [ ] **R03-G3** (test; pending): Hung requests and providers respect a documented shutdown deadline.

### R04: Introduce production operator authority

Make managed vendor/operator actions attributable, revocable, and store-scoped through the same SDK/operator contracts used by Admin.

Revision: 2. Appetite: Split into independently reviewable slices; reassess after five working days without gate evidence.

Owner: Unassigned — assign before starting.

- [ ] **R04-G1** (test; pending): Accept the minimum managed operator identity/session and audit design; preserve account/store attribution without inventing billing, plans, or a general account hierarchy.
- [ ] **R04-G2** (test; pending): Test credential rotation, revocation, expiry, per-store grants, browser session protection, and secret redaction.
- [ ] **R04-G3** (test; pending): Remove sample operator credential defaults and record sensitive actions with an attributable actor.

### R13: Prove managed test/live and integration boundaries

Establish minimum managed environment authority and state separation without speculative billing or customer-code execution.

Revision: 1. Appetite: Decide the smallest provisioning/isolation slice; validate it before expanding a control plane.

Owner: Unassigned — assign before starting.

- [ ] **R13-G1** (review; pending): Accept a minimal account/store/environment/credential/provider mapping and CartBee-owned provisioning responsibility. Explicitly exclude pricing, billing tiers and arbitrary customer server-code execution.
- [ ] **R13-G2** (security; pending): Negative tests prove test/live credential, cart capability, entity, callback, provider operation and recovery isolation even with colliding store/resource IDs; key prefixes alone cannot satisfy the gate.
- [ ] **R13-G3** (test; pending): CartBee can provision and rotate/revoke environment credentials using documented internal procedures while Admin remains an SDK client. Inventory which external integration contracts actually exist; do not infer outbound webhooks from internal plugins.

### R05: Ship one sandbox payment adapter

Operate one real sandbox provider inside CartBee while developers use stable SDK/HTTP payment contracts.

Revision: 2. Appetite: Split into independently reviewable slices; reassess after five working days without gate evidence.

Owner: Unassigned — assign before starting.

- [ ] **R05-G1** (test; pending): Record provider selection, environment/account mapping and capability contracts. The adapter is a CartBee-operated internal plugin, not a customer-uploaded runtime.
- [ ] **R05-G2** (test; pending): A recorded provider capability matrix covers raw-body signature verification, replay tolerance, duplicate and out-of-order callbacks, key/parameter conflicts, provider idempotency retention, unknown outcomes, authorization/capture, and partial/full refunds; unsupported capabilities are explicit.
- [ ] **R05-G3** (money; pending): Sandbox recovery evidence demonstrates no duplicate charges/refunds across retries and process death.

### R06: Make recovery operable and rehearse restoration

CartBee operators detect, diagnose, replay and restore managed commerce failures without requiring customers to operate recovery infrastructure.

Revision: 2. Appetite: Split into independently reviewable slices; reassess after five working days without gate evidence.

Owner: Unassigned — assign before starting.

- [ ] **R06-G1** (test; pending): Readiness, outbox/queue age, exhausted recovery, uncertain money, and overdue holds have actionable signals.
- [ ] **R06-G2** (test; pending): Internal audited dry-run and scoped recovery/replay tooling rejects unauthorized, cross-store and cross-environment actions; developers receive safe errors and request correlation rather than internal recovery credentials.
- [ ] **R06-G3** (test; pending): An isolated paired PostgreSQL/queue restore demonstrates measured RPO/RTO against targets agreed before the drill; reconcile pending money against remote canonical state without duplicating effects.

### R07: Release the standalone developer SDK and HTTP contract

Ship only curated developer artifacts, consumable without the private engine or CartBee-specific frontend conventions.

Revision: 2. Appetite: Split into independently reviewable slices; reassess after five working days without gate evidence.

Owner: Unassigned — assign before starting.

- [ ] **R07-G1** (test; pending): API/SDK/event versioning, cursor pagination, structured errors, retry/idempotency guidance, and supported runtime policy have consumer contract tests and release notes; published events remain decodable across a supported upgrade.
- [ ] **R07-G2** (test; pending): An isolated consumer installs the actual packed SDK, type-checks and runs it without private workspace links, engine dependencies or framework requirements; browser and plain HTTP flows remain certified.
- [ ] **R07-G3** (test; pending): Review SDK-specific licensing/publication, artifact allowlist, contract compatibility, data-portability expectations and developer-only docs. Engine packages/source, internal plugins, topology and tooling are excluded; publish no internal workspace packages.

### R12: Review application and release supply-chain risks

Verify managed-service authority, environment isolation and SDK-only distribution; private source is not a security mechanism.

Revision: 2. Appetite: One reviewable vertical slice per PR; split the iteration if acceptance cannot be demonstrated within five working days.

Owner: Unassigned — assign before starting.

- [ ] **R12-G1** (security; pending): Produce a scoped threat model and a version-pinned applicable OWASP ASVS control list with evidence or reasoned exclusions for operator sessions, tenant boundaries, public API abuse, callback authenticity, and secret handling.
- [ ] **R12-G2** (security; pending): Record dependency and secret scanning, locked reproducible install, artifact/license inventory, and release provenance plan. Triage findings by exploitability with owners and expiry; unresolved critical exploitable findings block a release.
- [ ] **R12-G3** (security; pending): Exercise credential compromise/revocation and vulnerable-release response; isolate untrusted CI from managed-deploy and SDK-publish credentials. Inspect developer artifacts for private engine code, infrastructure details, secrets and unintended internal packages.

### R09: Enforce release controls and rehearse progressive delivery

Enforce private engineering/release controls and prove CartBee-managed rollout and recovery, separately from SDK publication.

Revision: 2. Appetite: One reviewable vertical slice per PR; split the iteration if acceptance cannot be demonstrated within five working days.

Owner: Unassigned — assign before starting.

- [ ] **R09-G1** (release; pending): Verify private-repository release protections and final-revision checks using controls available to the repository plan; document equivalent enforcement if a hosted feature is unavailable. These are internal service safeguards, not open-source contributor governance.
- [ ] **R09-G2** (release; pending): A sandbox rollout rehearses deploy-disabled, named stable store cohort, hold, promote, disable-new-checkouts, and compatible rollback. Existing callbacks, refunds, and reconciliation continue after disabling new transactions.
- [ ] **R09-G3** (review; pending): Each temporary flag has owner, purpose, safe default, cohort semantics, expiry/removal task, audit trail, and both-path tests. Error-budget/abort policy and break-glass incident follow-up are written and exercised.

### R08: Run a bounded managed-service pilot

Validate that developers add commerce while CartBee owns its operational burden, before wider commercial availability.

Revision: 2. Appetite: Split into independently reviewable slices; reassess after five working days without gate evidence.

Owner: Unassigned — assign before starting.

- [ ] **R08-G1** (release; pending): A reviewed pilot record specifies one named owner, eligible store cohort, maximum monetary exposure, observation duration and minimum representative transaction count, numeric latency/availability/recovery targets, and zero-tolerance money/isolation invariants.
- [ ] **R08-G2** (release; pending): CartBee managed-service candidate and standalone SDK have final checks, configured production provider, proven test/live separation, CartBee-owned restore/incident response and a reviewed go/no-go. Developers are not required to deploy the engine or operate workers.
- [ ] **R08-G3** (release; pending): Review pilot outcomes and incident/rollback evidence against the preregistered thresholds. Insufficient traffic is inconclusive, never a pass; expansion requires explicit review and a fresh rollout record.

## Automatic rolling rules

`npm run roadmap` derives the current window without modifying files. `npm run roadmap:update` validates records and regenerates this view. `npm run roadmap:check` rejects inconsistent state or a stale view. Completing prerequisites changes the next eligible item on regeneration; nothing automatically passes gates, accepts ADRs, assigns an owner, commits changes, or deploys.

After every completed iteration, incident, or failed release gate: record evidence, reassess dependencies and priority, add newly discovered work with a stable ID, and regenerate. Review at least weekly while development is active; this is a team cadence, not an installed scheduler. Blocked work stays visible, consumes the WIP slot, and never counts as a completed dependency. Replanning it to queued requires recording the reason in review history before selecting other work. If all remaining items are blocked, resolve the blocker or explicitly revise the dependency decision rather than skipping it.

Completed entries and their evidence stay in history. Reopening a completed item requires reopening or blocking any active/done dependents whose evidence is invalidated, so the manifest cannot claim a valid dependency chain after a regression.

## Deferred until evidence justifies them

Public engine distribution, customer self-hosting as onboarding, public internal package publication and arbitrary customer plugin execution are outside the product scope. Other deferred work: multi-replica queues, fine-grained locking, subscriptions, marketplace semantics, advanced tax/shipping engines, visual storefront builders, and additional payment providers. Reconsider with a concrete pilot need, a measured bottleneck, and a new ADR; do not silently expand an active iteration.

Planning horizons express confidence, not dates. Each iteration has a five-working-day review checkpoint, not an invented delivery estimate. Only the next slice is shaped in detail; split broad outcomes before implementation. Read the [audit and source comparison](docs/roadmap-audit.md) and [release policy](docs/release-policy.md).

See [the development workflow](docs/development.md), [ADR stack](docs/adr/README.md), and [iteration report template](docs/iterations/TEMPLATE.md).
