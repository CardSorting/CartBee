# ADR-0015: Managed environment and integration boundaries

Status: Proposed

Date: 2026-09-28

## Context

The current implementation has store-scoped authority and a sample host configured with static credentials. The managed product needs test/live separation and CartBee-owned integration operations. Existing store isolation is not by itself a full account/environment control plane.

## Decision proposal

Define the minimum managed provisioning model: account reference, store, environment identity, credentials and allowed providers. Begin with explicit CartBee-operated provisioning and configuration where sufficient; do not build speculative billing or a general hierarchy. Decide whether environments use separate deployments/databases and how credentials are bound to them before accepting this ADR. Each queue workspace has one runtime owner.

Demonstrate that a credential or entity from test cannot act on production, including when local store/resource IDs collide. Bind provider identities, callbacks, operation keys and recovery discovery to the correct environment. Test/live environment separation must cover durable state and workers, not just API labels. Establish rotation, revocation and environment teardown behavior without orphaning real money work.

Treat runtime plugins as CartBee-operated trusted code. Publish only explicitly approved external API/event/webhook contracts. API inspection of installed integration metadata does not authorize customer code installation. Outbound event delivery, retention, replay and signatures need a separate contract if that feature is selected; current internal subscriptions do not imply it.

## Alternatives

Relying on key prefixes or private source does not enforce authority. A full multi-service account/billing platform exceeds the present requirement. Executing arbitrary customer TypeScript introduces an isolation/sandboxing product not authorized by the existing plugin API.

## Consequences and open decisions

Resolve deployment isolation, credential binding, provider-account mapping and credential issuance in the smallest architecture consistent with managed operations. Preserve current API contracts unless a separately reviewed additive change is required. Account/metering attribution may be recorded, but no prices, tiers, fees or billing behavior are implied.

## Acceptance evidence

R13 must document responsibilities and prove cross-environment negative tests for public/operator credentials, cart tokens, resource IDs, callbacks and recovery. R05 uses the approved sandbox/provider boundary; R08 cannot start real transactions until R13 and its other prerequisites pass. Existing Admin and SDK isolation tests remain mandatory.

## Supersession or reversal

If the isolation model fails a negative test, block dependent rollout and repair the boundary; do not relabel the environment or loosen the test. A different model requires an ADR with migration and recovery evidence.

## Related decisions

[Commercial product](0014-commercial-managed-product.md), [operator authority](0006-operator-authority.md), [provider conformance](0007-payment-provider-conformance.md), [security](0013-security-and-supply-chain.md).
