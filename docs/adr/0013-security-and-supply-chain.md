# ADR-0013: Risk-based application and release security

Status: Proposed

Date: 2026-09-28

## Context

Operator credentials, commerce callbacks, public cart APIs, dependencies, and publish credentials form distinct trust boundaries. Existing functional tests do not establish a comprehensive security baseline.

## Decision proposal

Adopt a scoped threat model and a version-pinned applicable OWASP ASVS checklist. Use NIST SSDF practices to organize dependency review, build/release integrity, and vulnerability response. Record each applicable control, test evidence, and justified exclusion. Keep untrusted PR checks credential-free; restrict publish/deploy credentials to protected release contexts. Require artifact inspection, license inventory, dependency/secret scans, and an incident response drill before the pilot.

## Alternatives

Treating a scanner score as certification misses domain abuse and authority boundaries. Implementing every standard control regardless of scope adds noise. No payment compliance certification is asserted by this ADR.

## Consequences and open decisions

Select the applicable standard versions and verification scope at acceptance; record exact control IDs. Findings need impact, exploitability, owner, fix or mitigation, and expiry. Money/security/release gates require independent review; application to a small project should stay proportionate.

## Acceptance evidence

Meet every gate for R12 in [the roadmap](../../ROADMAP.md), using revision-bound evidence receipts. A source describes an established practice; the application to CartBee is our proposed decision, not an assertion that those companies use CartBee's architecture.

## Reversal or supersession

Record rejected assumptions and a superseding ADR if this decision fails. Reopen affected gates and dependents; preserve history and demonstrate recovery for persisted or externally executed operations.

## Sources reviewed 2026-09-28

- [OWASP ASVS](https://owasp.org/projects/asvs)
- [NIST SSDF 1.1](https://csrc.nist.gov/pubs/sp/800/218/final)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
