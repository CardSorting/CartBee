# ADR-0006: Make operator authority deployable

Status: Proposed

Date: 2026-09-28

## Context

The CartBee-operated sample host uses static API keys and the admin accepts an operator key in the browser. That is a development bootstrap, not a production operator identity lifecycle.

## Decision proposal

Define an injectable identity-to-store-and-grants contract, credential revocation and rotation behavior, and attribution for administrative mutations. Select the concrete deployment identity mechanism in this ADR before acceptance. Keep storefront public keys and cart capabilities separate. Remove sample credential defaults from the operator login flow and specify session expiry, logout, secret handling, and audit retention.

## Alternatives

Shipping the sample static secret as production login prevents individual attribution and controlled revocation. Choosing an identity vendor before deployment requirements are known would create an unsupported dependency.

## Consequences and open decisions

Identity mechanism and audit storage/retention are open decisions, so this ADR remains proposed. Browser sessions need explicit CSRF/cookie or token rules appropriate to the selected mechanism. Never record secrets in audit data.

## Acceptance evidence

Tests prove revoked/expired authority fails, grants and store isolation hold, unauthorized browser flows are blocked, secrets are absent from logs, and sensitive mutations have an attributable audit record.

## Reversal or supersession

If evidence invalidates this decision, stop dependent work, record the failure in the iteration report, and propose a superseding ADR. Preserve this file and link both decisions. Do not change persisted contracts without the upgrade and recovery gates.

## Repository evidence

- [apps/server/runtime.mjs](../../apps/server/runtime.mjs)
- [apps/admin/app/page.tsx](../../apps/admin/app/page.tsx)
- [packages/api/src/node.ts](../../packages/api/src/node.ts)
- [packages/domain/src/index.ts](../../packages/domain/src/index.ts)
- [test/admin.test.mjs](../../test/admin.test.mjs)

## Commercial product scope

Apply this decision within [ADR-0014](0014-commercial-managed-product.md): managed CartBee service plus developer SDK. Engine/runtime details are internal; SDK/HTTP and approved operator contracts remain the integration boundary. Reliability requirements belong to CartBee operators. This is not public engine distribution or customer self-hosting work.
