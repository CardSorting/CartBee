# ADR-0014: Commercial SDK-first managed commerce

Status: Accepted

Date: 2026-09-28

Reviewed by: Product owner via explicit product decision directive

Reviewed on: 2026-09-28

Review rationale: The owner explicitly superseded the original open-source/self-hosted distribution mandate while preserving the working architecture and customer application autonomy.

## Context

The implementation and roadmap were positioned as an open-source engine with customer-operated deployment. The owner has changed the product model. Existing source licenses and third-party notices require explicit separation from prospective distribution policy.

## Decision

CartBee is a commercial managed commerce capability. The developer application integrates through `@cartbee/sdk` or HTTP; CartBee operates the engine and its infrastructure. SDK/API contracts are the product boundary. Preserve the architecture, commerce engine, Broccoli integration, Admin client boundary, API behavior and operator grants.

Engine source, persistence, provider implementations, internal plugins, recovery tooling and topology remain private. SDK, public DTOs, docs, examples and selected adapters are reviewed individually for developer distribution. Existing SDK MIT metadata is retained while publication remains blocked. Implementation packages are private/UNLICENSED; third-party licenses and historical notices are preserved. This does not purport to revoke prior licenses.

Developer ownership of frontend, framework, routing, rendering and application deployment remains absolute. No pricing, billing hierarchy, frontend conventions, managed customer-code runtime or service domain is introduced. The service must remain secure regardless of whether its external behavior is understood.

## Alternatives rejected

Rebuilding the architecture is unnecessary. Publishing all workspace packages exposes internal contracts. Closing every artifact by default would undermine SDK adoption without improving the engine boundary. Selling self-hosting as the primary promise preserves the operational burden the managed product is intended to remove.

## Consequences

The release target is managed service plus developer SDK. Move engine setup into internal documentation. Preserve migrations, recovery, restore, secrets, logs/correlation, browser certification and deployment gates as CartBee-owned responsibilities. Remove public engine distribution/community-extension promises. Test the SDK as an isolated artifact so private dependencies cannot be hidden by workspace links.

Account/store/environment attribution and test/live separation are product requirements. Actual control-plane design, selected public integration contracts and final developer-artifact publication remain separately gated, not silently implemented here.

## Supersession scope

This supersedes the initial README's open-source/self-hosted product mandate and any distribution interpretation to that effect. It does **not** supersede ADR-0001's architecture or turn ordinary internal library exports into public compatibility promises. Historical roadmap evidence remains historical; current release criteria follow this decision.

## Evidence

- [Product directive](../product-decision.md)
- [Distribution matrix](../distribution-policy.md)
- [Developer positioning](../../README.md)
- [Internal engine setup](../internal/engine-development.md)
