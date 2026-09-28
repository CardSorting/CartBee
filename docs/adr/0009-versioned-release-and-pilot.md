# ADR-0009: Release a versioned integration and run a bounded pilot

Status: Proposed

Date: 2026-09-28

## Context

The SDK is a local workspace dependency and the engine has no demonstrated external-package release or live operational pilot.

## Decision proposal

Define SDK/API/event compatibility and a managed-service/SDK release checklist. Only curated developer artifacts are published; engine, provider and plugin implementation packages remain private. Prove an external consumer can install packed artifacts, build without server dependencies, and complete a sandbox lifecycle. Record package contents and licenses. Gate a live pilot on accepted prior ADRs, provider readiness, operator controls, restoration evidence, monitoring, and an explicit deployment decision. Choose traffic/transaction limits and abort thresholds before starting.

## Alternatives

Publishing packages is not proof of operational readiness. Broad feature expansion before a limited pilot hides integration and recovery weaknesses. A successful pilot does not prove horizontal scalability.

## Consequences and open decisions

Package publication, credentials, provider account activation, and deployment require concrete release actions; the roadmap does not perform them. Keep one queue owner and document fallback to the previous compatible application build.

## Acceptance evidence

Packed SDK passes a clean external fixture; release notes declare compatibility and known limits; pilot has named owner, observation window, maximum exposure, abort thresholds, recovery steps, and a recorded go/no-go review.

## Reversal or supersession

If evidence invalidates this decision, stop dependent work, record the failure in the iteration report, and propose a superseding ADR. Preserve this file and link both decisions. Do not change persisted contracts without the upgrade and recovery gates.

## Repository evidence

- [packages/sdk/package.json](../../packages/sdk/package.json)
- [test/boundaries.test.mjs](../../test/boundaries.test.mjs)
- [test/fixtures/external-app.mjs](../../test/fixtures/external-app.mjs)
- [README.md](../../README.md)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
