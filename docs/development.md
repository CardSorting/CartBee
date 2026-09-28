# Gated iterative development

The [roadmap](../ROADMAP.md) records outcomes and real dependencies. [ADRs](adr/README.md) record decisions. Evidence receipts identify exactly what was tested and reviewed. [The audit](roadmap-audit.md) distinguishes controls implemented here from future application/release work.

## Product boundary

The governing [commercial decision](product-decision.md) targets a managed service and standalone SDK. Reliability/operations gates are CartBee responsibilities; engine self-hosting, community modification and internal package publication are not developer onboarding. Preserve Admin as an SDK/operator client. The SDK artifact must be tested outside workspace links.

## Working stack and proportionality

Retain the existing TypeScript ESM npm workspaces, Node 22.12+ baseline, PostgreSQL commerce authority, transactional outbox, embedded BroccoliQueue/BroccoliDB runtime, long-lived Node/Next.js host, and framework-independent HTTP/SDK contract. Check the supported runtime policy in R01/R07 rather than assuming a version remains supported forever.

Use small protected PRs and thin vertical slices. The current capacity limit is **one active or blocked iteration**. Blocking work does not silently create more capacity: resolve it or explicitly replan it to queued, preserve the blocker/disposition in an iteration report, and then select another dependency-ready item. Manifest order expresses priority; dependency edges express technical prerequisites. Now/Next/Later express planning confidence, not promised dates. A five-working-day checkpoint without gate evidence triggers scope review, not automatic failure or extension. These are CartBee policy choices adapted from [Basecamp's integrated scopes](https://basecamp.com/shapeup/3.3-chapter-12), not a claim that a specific team size or cycle is an industry standard.

## Definition of ready

Before moving queued → active:

1. Dependencies are done; assign a named owner and bounded acceptance slice.
2. Resolve open decisions in the linked ADR, then record `Reviewed by:`, `Reviewed on: YYYY-MM-DD`, and `Review rationale:` as exact top-level metadata lines. Mark it Accepted only after actual review. Draft ADRs remain Proposed; do not fabricate reviewer identity.
3. Define failure scenarios, contract compatibility, upgrade/recovery steps, gate kinds, and the minimum meaningful demonstration. Split a broad iteration if one slice cannot be reviewed independently.
4. Set `status: active` and update `updated`. Run `npm run roadmap:update`.

MADR informs decision context, alternatives, consequences, and later confirmation; an ADR is not a second implementation specification. See the [MADR project](https://adr.github.io/madr/).

## Definition of done

Run appropriate checks on the final implementation revision. Create a narrative report from `docs/iterations/TEMPLATE.md`, then create one JSON receipt per passed or failed gate using `TEMPLATE.receipt.json`. Record:

- Exact item and gate IDs, iteration revision, and SHA-256 of the exact criterion text.
- Full tested commit SHA, observation/review timestamps in UTC, environment, exact command or review procedure, and durable CI URL or repository report.
- Actual outcome, reviewer identity, and explanatory notes. Money, security, and release gates require a reviewer distinct from the iteration owner.

Set the gate's `evidence` to the receipt's repository-relative path. Pending gates must have `evidence: null`; failed gates retain evidence too. Mark the item done only after all gates pass and its prerequisites are done. Regenerate and validate the roadmap. A known incomplete mandatory check blocks its gate; it is not a waiver.

The tested SHA references the implementation commit. A following documentation-only commit can add its receipts without a circular requirement to test its own future hash. Any later behavior change requires renewed affected evidence; the checker does not prove source equivalence. For release gates, the artifact and tested SHA must identify the actual immutable release candidate, including its configuration.

Example criterion digest, using the actual manifest rather than retyping the criterion:

```sh
node --input-type=module -e "import fs from 'node:fs'; import { criterionHash } from './scripts/roadmap-lib.mjs'; const d=JSON.parse(fs.readFileSync('docs/roadmap.json')); console.log(criterionHash(d.items.find(i=>i.id==='R01').gates[0]))"
```

## Executable checks

```sh
npm run roadmap                          # Current work or next decision candidate
npm run roadmap:update                   # Validate and regenerate ROADMAP.md
npm run roadmap:check                    # Validate records and generated view
npm run roadmap:check -- --base BASE_SHA # Also compare with reviewed Git base
node --test test/roadmap.test.mjs         # Adversarial governance tests
```

Base comparison prevents removal of historical items/gates, backwards revisions/dates, and changes to scope, dependencies, risk, ADR, gate kind, or criteria without an iteration revision bump. Bumping a revision invalidates that item's old receipts; archive them and re-review. New work gets new IDs; do not recycle IDs. In the initial introduction, a base commit with no manifest is explicitly reported as bootstrap. Unknown Git revisions fail. R01 must wire this command to the actual PR base SHA in CI; default local checking does not compare history.

ADR content changes and receipt authenticity still need human diff review. Do not modify an accepted decision's meaning in place; supersede it and reopen affected unfinished work. Historical accepted decisions can be Superseded/Deprecated for completed items, but cannot start new active work. The checker verifies status/review metadata, not reviewer authority or a cryptographic attestation.

## Gate matrix

| Change | Required evidence |
| --- | --- |
| Governance/docs only | Roadmap validation, relevant governance tests, local-link verification. |
| Runtime | `npm run check` and targeted behavior/failure tests on final code. |
| Browser/auth/CORS/SDK browser behavior | Runtime gate plus `npm run test:browser`; keyboard/focus, session, empty/error/retry outcomes. |
| Persistence/queue | Upgrade, concurrency, crash windows, restart, paired restore and data invariants appropriate to the change. |
| Money | Durable operation identity, parameter conflict handling, provider retention limits, duplicate/unordered callbacks, uncertainty, recovery, sandbox conformance and independent review. |
| Security | Applicable control evidence, threat/abuse cases, secret/dependency findings, expiry of mitigations and independent review. |
| Release | Immutable artifact, final checks, compatibility/recovery, rollout/stop rehearsal, observation thresholds and independent go/no-go. |

`npm run check` includes governance checks and all runtime builds/tests except browser smoke tests. R01 proposes the full CI baseline; R09 separately verifies GitHub enforcement. Neither this document nor a workflow file alone configures protected branches. If merge queues become justified, required workflows must handle `merge_group`, per [GitHub's documentation](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue).

## Replanning and exceptions

Review after every completed iteration, serious incident, or failed release gate, and weekly while development is active. A blocked item needs a concrete reason/next action and retains its owner. An incident affecting money, tenant isolation, or durable state stops dependent rollout. Reopen impacted evidence and dependents, preserve failed records, and explain changes in the PR/report. Do not delete acceptance criteria to obtain a pass.

An emergency repair uses a narrow incident PR with scope, actor, reason, available checks, rollback/repair plan, and a follow-up review deadline. It does not mark bypassed gates passed. Normal releases resume only after missing evidence and the incident review are complete. Capability/security controls must never be implemented as optional feature flags.

There is no installed scheduler, GitHub issue synchronization, automatic status promotion, or automatic deployment. Automatic rolling means deterministic selection/regeneration after explicit evidence updates. GitHub enforcement, artifact attestation and runtime controls remain roadmap deliverables.
