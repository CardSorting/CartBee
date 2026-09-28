# Architecture decision stack

ADRs 0001–0002 record the current architecture and this development workflow. They are accepted as the repository baseline for this planning change. Acceptance is not a claim that a future feature or production gate has passed. ADRs 0003–0013 and 0015 are proposals; ADR-0014 is accepted from the explicit commercial product directive. Their unresolved choices must be settled before their implementation item starts.

| ADR | Status | Iteration | Decision |
| --- | --- | --- | --- |
| [ADR-0001](0001-preserve-commerce-boundaries.md) | Accepted | Baseline | Preserve the existing commerce architecture |
| [ADR-0002](0002-gated-rolling-delivery.md) | Accepted | Baseline | Use evidence-gated rolling iterations |
| [ADR-0003](0003-repeatable-quality-gates.md) | Proposed | R01 | Establish repeatable integration and browser gates |
| [ADR-0004](0004-forward-schema-evolution.md) | Proposed | R02 | Strengthen forward schema evolution |
| [ADR-0005](0005-crash-recovery-contract.md) | Proposed | R03 | Prove crash recovery and bounded shutdown |
| [ADR-0006](0006-operator-authority.md) | Proposed | R04 | Make operator authority deployable |
| [ADR-0007](0007-payment-provider-conformance.md) | Proposed | R05 | Integrate one real payment provider through conformance tests |
| [ADR-0008](0008-operations-and-replay.md) | Proposed | R06 | Make failures observable and recovery actionable |
| [ADR-0009](0009-versioned-release-and-pilot.md) | Proposed | R07–R08 | Release a versioned integration and run a bounded pilot |
| [ADR-0010](0010-progressive-delivery.md) | Proposed | R09 | Progressive delivery and safe stop path |
| [ADR-0011](0011-service-objectives.md) | Proposed | R10 | Service objectives and reliability signals |
| [ADR-0012](0012-vertical-slices.md) | Proposed | R11 | Early external journey and vertical slices |
| [ADR-0013](0013-security-and-supply-chain.md) | Proposed | R12 | Application and supply-chain security |
| [ADR-0014](0014-commercial-managed-product.md) | Accepted | Governing product decision | Commercial SDK-first managed commerce |
| [ADR-0015](0015-managed-environment-boundaries.md) | Proposed | R13 | Managed environments and integration boundary |

## Lifecycle

Proposed → Accepted → Superseded (or Deprecated). A rejected proposal is marked Rejected with its reason. Acceptance records the reviewer, date, resolved open choices, and evidence expected from implementation. Never relabel a proposal Accepted to make validation pass without this review.

Keep stable numbers. New cross-cutting decisions get a new ADR; corrections that do not change the decision can update the existing record. Link superseding and superseded files both ways. Completed iteration evidence remains historical even if its ADR is later superseded; evaluate whether dependent unfinished work must be reopened.

Use [the template](TEMPLATE.md), [development gates](../development.md), and the [rolling roadmap](../../ROADMAP.md). These ADRs belong to CartBee; the vendored projects retain their own decision histories.

The second-pass [audit](../roadmap-audit.md) maps these choices to primary sources and distinguishes implemented governance from proposed runtime work. [Release policy](../release-policy.md) separates merge, deploy and exposure gates.
