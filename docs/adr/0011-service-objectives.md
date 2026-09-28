# ADR-0011: Service objectives and actionable recovery signals

Status: Proposed

Date: 2026-09-28

## Context

Fault experiments and a live pilot need observable outcomes before they begin. A generic request-success percentage can hide stuck paid orders or confuse legitimate provider declines with platform failures.

## Decision proposal

Define checkout success/latency, pending outbox age, recovery age, and uncertain-money signals with explicit populations, exclusions, windows, owners, and runbooks. Establish workload baselines before setting targets. Keep business correctness invariants outside the availability budget. Stop feature rollout when the agreed reliability budget is exhausted; use incident/security fixes to restore service. Measure delivery throughput and instability trends at the service level, not individual developer quotas.

## Alternatives

An arbitrary 99.99% target without operating data is not evidence. Using a money-loss allowance as an error budget is unacceptable. Metrics without operator action or controlled-cardinality labels create noise.

## Consequences and open decisions

Record proposed and accepted targets separately. Low pilot volume may be inconclusive; minimum counts and scenario drills supplement elapsed time. Exact SLO, RPO, RTO, and alert windows remain open until deployment requirements and baseline measurements exist.

## Acceptance evidence

Meet every gate for R10 in [the roadmap](../../ROADMAP.md), using revision-bound evidence receipts. A source describes an established practice; the application to CartBee is our proposed decision, not an assertion that those companies use CartBee's architecture.

## Reversal or supersession

Record rejected assumptions and a superseding ADR if this decision fails. Reopen affected gates and dependents; preserve history and demonstrate recovery for persisted or externally executed operations.

## Sources reviewed 2026-09-28

- [Google SRE error budget policy](https://sre.google/workbook/error-budget-policy/)
- [DORA software delivery metrics](https://dora.dev/guides/dora-metrics/)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
