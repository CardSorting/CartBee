# Roadmap audit: second pass

Product update: [ADR-0014](adr/0014-commercial-managed-product.md) supersedes the original distribution framing. The following findings remain engineering history; current acceptance criteria target managed CartBee service plus developer SDK. Public engine distribution/self-hosting are no longer objectives. R13 adds managed test/live isolation and approved integration boundaries.

Reviewed: 2026-09-28

Scope: local roadmap/ADR tooling, repository contracts and tests, and primary-source delivery practices. This is an audit of planning and enforcement; it does not claim a production security assessment or certify the commerce runtime.

## Findings and disposition

| Severity | Finding in first pass | Evidence | Disposition |
| --- | --- | --- | --- |
| High | A report stub could complete a gate without a tested revision, procedure, reviewer, or artifact. | Reproduced completion with `Status: Reviewed` and strings `R01-G10 R01-G20 R01-G30`; substring matching accepted them for gates G1/G2/G3. | Implemented typed per-gate receipts with exact IDs, outcome, revision, criterion digest, tested SHA, timestamps, method, environment and artifact reference. |
| High | Changing acceptance text did not invalidate prior evidence. | The checker only searched for gate ID text in a Markdown file. | Criterion digest and iteration revision must match. Optional base comparison requires revision bumps for contract changes. |
| Medium | Most work was an artificial serial chain; external-user feedback arrived late. | R01 → R02 → R03 → R04 → R05 → R06 → R07 → R08, even where no technical dependency existed. | Revised dependency graph; early external sandbox journey, independent packaging/authority work, early service signals. |
| Medium | Blocking the active item effectively freed capacity without explicit replanning. | Selector filtered only `active`. | Active and blocked together consume the single WIP slot; replan explicitly to queued to free it. |
| Medium | Schema validation was partial; impossible dates and field mistakes were accepted. | `2026-99-99` passed; gate IDs used prefix checks; gate arrays/types were not validated consistently. | Strict shapes, calendar/timestamp checks, gate-ID patterns, path constraints, and adversarial tests. |
| Medium | ADR acceptance was a label, not a review record. | An `Accepted` line alone allowed activation. | Activation/completion requires reviewer/date/rationale metadata; decision authenticity remains review responsibility. |
| Medium | History could be deleted or criteria weakened silently. | There was no comparison with a reviewed Git base. | `--base` checks stable IDs, contract revisions and nondecreasing dates/revisions. R01 must enable it against the actual PR base in CI. |
| Medium | Release, merge, and pilot readiness were bundled too loosely. | CI enforcement depended on external settings inside R01, while pilot criteria lacked explicit exposure/observation requirements. | R01 proves repeatable CI; R09 proves enforcement/stop behavior; R08 requires all release prerequisites, limits and a reviewed go/no-go. |
| Medium | No explicit application/supply-chain control mapping or realistic pilot boundary. | Static operator keys and an in-browser admin bootstrap exist; no live provider is bundled. | Added R12/ADR-0013 for risk-based controls and R11 for pilot business assumptions; no compliance claim. |
| Low | Future rollout safeguards were not tied to a safe money-operation stop path. | A generic rollback can conflict with already-executed external operations. | Proposed stable cohorts and stop-new-work while retaining callbacks/reconciliation/refunds; sandbox rehearsal required. |

“Implemented” above refers only to local governance controls. Application changes, CI configuration, GitHub rulesets, real payment adapters, feature flags, telemetry, and live release controls remain pending roadmap work.

## Repository facts that changed prioritization

- `packages/database/src/index.ts` already uses `schema_migrations` and a transaction advisory lock for migrations 001–003. The next task is upgrade/integrity evidence, not inventing a ledger.
- `packages/core/src/commerce.ts` already models uncertain provider outcomes, durable operation keys and reconciliation. Provider integration must prove those boundaries rather than replace them with gateway-specific core states.
- `test/commerce.test.mjs` and `test/integration.test.mjs` exercise orderly worker recreation. A SIGKILL fallback in host test cleanup does not demonstrate the commit/enqueue/acknowledgement crash windows.
- `apps/server/start.mjs` awaits HTTP and runtime closure. R03 should demonstrate a defined shutdown deadline under hung clients and external operations.
- `apps/server/runtime.mjs` uses sample static-key authority. `apps/admin/app/page.tsx` has a sample operator key default. R04 addresses a production identity/session contract rather than merely changing the default string.
- `docs/operations.md` and `docs/second-pass-audit.md` contain initial-engine statements superseded by later code. R01 must reconcile or clearly label these historical claims.
- The initial local `npm run check` passed 33 tests, application builds and a host smoke test. That evidence predates this governance change and did not run the browser command. No new runtime-readiness claim follows from governance tests.

## Primary-source comparison and CartBee adaptation

These are well-known documented practices, not one universal standard or evidence that CartBee matches those organizations' maturity.

| Source | Documented pattern | CartBee adaptation | What we deliberately avoid |
| --- | --- | --- | --- |
| [GitHub merge queues](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) | Validate changes with the target branch and queued changes; Actions require `merge_group` when queueing. | Protected PRs with current required checks first; adopt a queue only when merge volume and repository capability justify it. | Installing queue ceremony for one workstream or assuming a YAML file configures protection. |
| [GitLab feature flags](https://docs.gitlab.com/development/feature_flags/) | Owned, typed flags with rollout/lifecycle conventions. | Stable store cohorts, explicit safe default, audit, removal owner and both-path tests. | Authorization behind flags; random request routing for in-flight money operations. |
| [Google SRE canarying](https://sre.google/workbook/canarying-releases/) | Limit exposure and judge a candidate with observations. | Preregistered cohort, exposure cap, representative count and time window, hold/abort/promote. | Treating low traffic as proof or creating multiple owners of one queue directory. |
| [Google SRE error-budget policy](https://sre.google/workbook/error-budget-policy/) | Reliability budget affects release decisions. | Measure first; pause expansion when agreed budgets are exhausted. Money and isolation invariants are separate stop conditions. | Inventing a loss allowance or copying an availability percentage without operating evidence. |
| [Stripe idempotency](https://docs.stripe.com/api/idempotent_requests), [webhooks](https://docs.stripe.com/webhooks) | Parameter-sensitive idempotency and bounded retention; events may be duplicated and delivered out of order. | Provider capability matrix, durable local identity, callback verification and canonical remote reconciliation. | Assuming one retry key lasts forever, callbacks arrive in order, or Stripe is already the selected provider. |
| [Basecamp Shape Up scopes](https://basecamp.com/shapeup/3.3-chapter-12) | Integrated scopes support independently understandable progress. | Early storefront-to-operator journey and reviewable vertical PRs; bounded appetite checkpoint. | Copying a particular cycle length or postponing all integration until infrastructure is finished. |
| [MADR](https://adr.github.io/madr/) | Explicit context, alternatives, decisions and consequences. | Short ADRs with review and later gate evidence; supersede rather than silently rewrite decisions. | Writing an ADR for every implementation detail or labeling proposals as finished features. |
| [OWASP ASVS](https://owasp.org/projects/asvs), [NIST SSDF](https://csrc.nist.gov/pubs/sp/800/218/final) | Verifiable application controls and secure-development lifecycle practices. | Version-pin applicable controls, map evidence/exclusions, inspect artifacts, plan vulnerability response. | Claiming certification or substituting a dependency scanner for an application threat model. |
| [DORA metrics](https://dora.dev/guides/dora-metrics/) | Delivery throughput and instability measures support improvement. | Service trends plus time-to-first-order and operational recovery measures feed reprioritization. | Individual performance quotas, arbitrary “elite” targets or optimizing commit volume. |

Sources reviewed on 2026-09-28. Concrete provider/identity choices and applicable security-control versions must be revisited at ADR acceptance. The repository remains the source of truth for implemented behavior.

## Risk and dependency map

```mermaid
flowchart TD
  R01[Repeatable CI] --> R11[External sandbox journey]
  R01 --> R02[Upgrade integrity]
  R01 --> R10[Service signals]
  R01 --> R04[Operator authority]
  R02 --> R03[Crash recovery]
  R10 --> R03
  R04 --> R13[Managed environments]
  R13 --> R05[Provider conformance]
  R03 --> R05
  R11 --> R05
  R03 --> R06[Replay and restore]
  R04 --> R06
  R10 --> R06
  R11 --> R07[Versioned SDK]
  R04 --> R12[Security review]
  R07 --> R12
  R01 --> R09[Release controls]
  R10 --> R09
  R12 --> R09
  R02 --> R08[Bounded live pilot]
  R03 --> R08
  R04 --> R08
  R05 --> R08
  R06 --> R08
  R07 --> R08
  R09 --> R08
  R12 --> R08
  R13 --> R08
```

This diagram explains the current manifest; `docs/roadmap.json` owns executable dependency checks. Priority can change among ready work without falsifying technical prerequisites. Roadmap review must keep the diagram synchronized if the graph changes.

## Residual limits and next verification

A local checker cannot prove a reviewer identity, the existence of a claimed commit in an external CI service, truth of a report, authenticity of remote artifacts, adequacy of an acceptance criterion, or applied GitHub settings. String-shaped evidence is stronger traceability, not attestation. CI/base-diff review and independent review remain necessary. Ordinary source changes do not automatically invalidate every affected receipt; reviewers must identify scope and refresh evidence. Future artifact/provenance verification belongs to R12/R09.

ADR edits remain visible in Git and must be reviewed for semantic changes. The checker rejects malformed/status-only acceptance but does not bind receipts to every ADR byte, allowing historical supersession without rewriting past results. Changes that invalidate behavior require reopening affected gates and dependent items.

This pass adds adversarial tests for gate/receipt matching, criterion/revision changes, invalid dates and shapes, independent review, dependency/WIP rules, history preservation, stale generated output, bad Git bases and symlink escapes. Full commerce/browser suites are not rerun for these governance-only edits. Next implementation remains R01; no runtime iteration has been silently marked complete.
