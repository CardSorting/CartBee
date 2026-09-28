# Managed-service and developer-SDK release policy (proposed)

The [commercial decision](product-decision.md) governs this policy. Managed deploy artifacts stay internal. Only curated SDK/types/docs/examples are developer distribution candidates, each reviewed separately. Customers do not deploy the engine or operate its recovery. There is no pricing or public engine release plan.

This is the execution contract proposed by ADRs 0010–0013. Runtime flags, SLO enforcement, release pipelines, and GitHub branch protections are **not implemented by this planning change**. R09 proves controls and R08 records a specific live go/no-go.

## Distinct gates

| Stage | Entry evidence | Exit decision |
| --- | --- | --- |
| Merge | Accepted ADR, bounded diff, required checks for final revision, review | Compatible code can enter main; no live exposure implied. |
| Build | Locked inputs, tests, artifact contents/licenses, dependency findings | Identify immutable candidate and provenance; preserve digest and source SHA. |
| Sandbox | Provider conformance, browser journey, fault/restore drills, telemetry | Candidate may be considered for a bounded live pilot. |
| Limited live pilot | All roadmap prerequisites, named operator, reviewed exposure/observation limits | Hold, stop, or explicitly expand based on observed results. |
| Broader rollout | Representative evidence, closed blocking incidents, cleanup ownership | New reviewed cohort plan; no automatic full launch. |

## The release record

Before any live exposure, fill every field with an actual decision: candidate SHA/artifact digest; configuration revision; intended store cohort; maximum concurrent/unresolved operations and monetary exposure; observation duration **and** minimum representative transaction count; checkout latency/success objectives; outbox/recovery-age bounds; RPO/RTO; provider limits; operator and independent reviewer; exact abort and restoration commands. These are configuration-specific values to agree before observing results, not universal numbers invented by the roadmap.

Unintended duplicate money movement, cross-store access, corrupt inventory, or unaccounted durable data loss cause an immediate stop to new exposure regardless of aggregate availability. Ordinary latency/availability degradation follows the agreed error-budget policy. Google SRE documents release restrictions when reliability budgets are exhausted; CartBee adapts that principle while treating commerce correctness separately. [Google SRE error-budget policy](https://sre.google/workbook/error-budget-policy/).

## Safe rollout on the current architecture

Deploy compatible code with the new behavior disabled. Enable only a stable, named store cohort. Hold for the preregistered count and time window; evaluate both business invariants and operational signals. Low traffic is inconclusive, not successful. Compare against a suitable baseline where available, and disclose when a statistically meaningful comparison is impossible. This adapts the observation/limited-exposure approach in [Google SRE canarying](https://sre.google/workbook/canarying-releases/).

Do not run two processes against one queue workspace to create a canary. Do not shadow-write charges or refunds. Freeze provider/behavior assignment for an in-flight operation so a flag change cannot replay it through another implementation. On an abort, stop **new** affected checkouts/payment initiation while continuing verified callbacks, refunds, reconciliation, and already-durable recovery work. Choose application rollback only when schema and external-operation compatibility allow it; otherwise use forward repair.

Each temporary flag needs owner, purpose, safe default, cohort definition, audit trail, both-path tests, and an expiry/removal issue. Flag state is separate from authorization and tenant grants. These lifecycle controls adapt [GitLab's documented feature flag practices](https://docs.gitlab.com/development/feature_flags/); no flag service is selected yet.

## Secure release and incident handling

Pin applicable OWASP ASVS control identifiers and their version at security review. Maintain a scoped threat model and explain exclusions. Use SSDF as a lifecycle checklist for preparation, protected artifacts, secure implementation, and vulnerability response, not a certification claim. Scanning complements explicit authorization, callback, concurrency and abuse tests. [OWASP ASVS](https://owasp.org/projects/asvs), [NIST SSDF](https://csrc.nist.gov/pubs/sp/800/218/final).

A release-blocking finding requires repair or a reviewed mitigation with explicit scope, owner, expiry and residual risk. Unresolved exploitable critical findings block release. Incidents get a narrow recovery change, factual timeline, impact accounting, and follow-up actions. Emergency access does not rewrite failed gates as successes.

## Feedback into the roadmap

Track time from code to production, deployment frequency, recovery from failed deployments, change failures, and rework as service trends. Add operator-facing measures: time to first sandbox order, time to resolve an uncertain payment, overdue recovery age, and checkout completion for valid attempts. Avoid individual quotas and arbitrary elite targets; use observations to prioritize improvements. [DORA's current delivery metrics](https://dora.dev/guides/dora-metrics/).

At pilot review, record actual counts and distributions, incidents, operator/integrator feedback, rejected hypotheses, and the next priority. Reopen affected gates after a regression. Preserve historical evidence; create a new release record for expansion.

## Managed environment gate

R13 must prove test/live separation for credentials, state, callbacks, provider identities and recovery. Private source is not an enforcement mechanism. Test/live controls and managed provisioning are prerequisites for the live pilot; no account/billing hierarchy is implied. Internal plugins stay CartBee-operated. Public integrations require stable approved external contracts rather than runtime code upload.
