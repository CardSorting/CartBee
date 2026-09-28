# ADR-0003: Establish repeatable integration and browser gates

Status: Proposed

Date: 2026-09-28

## Context

Local npm run check passed 33 tests, three application builds, and a production host smoke test on 2026-09-28. There is no root application CI workflow in this baseline.

## Decision proposal

Build a reproducible CI job using the repository Node floor and lockfile, PostgreSQL binaries for isolated test databases, and an explicitly provisioned browser. Run governance validation, npm run check, and browser smoke tests before merge. Use least-privilege CI permissions, pinned actions, stable check names and durable failure artifacts. Run roadmap history validation against the PR base SHA. Document required checks; R09 separately verifies repository rulesets, so external settings do not block safe development of unrelated slices.

## Alternatives

Local-only verification cannot give every pull request the same evidence. A matrix across many runtimes before one reliable baseline would increase maintenance without defining the supported deployment.

## Consequences and open decisions

CI needs loopback networking and temporary writable disk. Browser provisioning must be reproducible. Preserve failure logs and do not mask failures with continue-on-error. A checked-in workflow alone does not enforce branch protection.

## Acceptance evidence

A clean checkout passes all commands in CI; an intentionally failing test fails the CI job; current operations documentation agrees with implemented migrations and lifecycle behavior.

## Reversal or supersession

If evidence invalidates this decision, stop dependent work, record the failure in the iteration report, and propose a superseding ADR. Preserve this file and link both decisions. Do not change persisted contracts without the upgrade and recovery gates.

## Repository evidence

- [package.json](../../package.json)
- [test/helpers/postgres.mjs](../../test/helpers/postgres.mjs)
- [test/browser-smoke.mjs](../../test/browser-smoke.mjs)
- [test/admin-browser-smoke.mjs](../../test/admin-browser-smoke.mjs)
- [docs/operations.md](../../docs/operations.md)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
