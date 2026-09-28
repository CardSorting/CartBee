# Product decision: commercial SDK-first managed commerce

Status: Accepted by explicit product-owner directive

Date: 2026-09-28

This decision supersedes the original open-source/self-hosted distribution mandate. It does not replace the existing architecture, commerce engine, HTTP contracts, SDK boundary, Admin client boundary, operator model, or Broccoli integrations.

## Governing promise

“I already built the experience. I just need commerce.”

CartBee is commercial managed commerce infrastructure. The developer keeps their frontend, framework, architecture, routing, rendering, design system, customer experience and application deployment. CartBee operates catalog, carts, checkout, inventory, orders, payments, refunds, fulfillment, reconciliation, durable execution, recovery, vendor administration and the infrastructure supporting them.

The product boundary is **developer application → SDK/HTTP API → CartBee-operated commerce service**. Customers should not need to understand or operate CartBee's databases, queues, migrations, workers, or deployment topology.

## Preserved engineering boundaries

The SDK stays small, portable, predictable, versioned and framework-independent. HTTP is fundamental; the SDK is convenience over contracts. Mobile, server, browser, agent and custom clients are legitimate consumers. Keep stable commerce concepts, structured errors, request correlation and escape hatches.

Admin remains an SDK/operator-API client. Ordinary commerce operations do not get direct database shortcuts because the source is private. Preserve authority, tenant isolation, idempotency, callback authentication, safe money semantics, bounded retries, secret management, validation and auditability. Private source is not a security control.

## Distribution decision

The engine repository and internal implementation are private. Public candidates include the SDK, appropriate public types, API contracts/docs, examples, and optional adapters. Decide licensing and publication per artifact. Do not publish internal packages or a source tree merely because they already exist.

Keep internal plugins as CartBee-operated integrations. External integrations need approved API/event/webhook contracts; no arbitrary customer TypeScript execution is promised. Outbound webhooks or a managed plugin runtime are separate product decisions, not capabilities implied by internal plugin machinery.

## Account and environment model

The product model is developer/vendor → CartBee account → stores → credentials → environments → commerce API. This establishes responsibility, not an instruction to build billing, a general account hierarchy, or a new control plane now.

Development/test commerce must be isolated from production credentials, state, providers, callbacks and operation identities. Managed provisioning and environment enforcement require demonstrated release gates. Naming a key `test` or `live` is not an authority boundary. CartBee engineers may run the current host locally for engineering; customers are not required to do so.

## Non-decisions

No pricing tiers, transaction fees, GMV percentages, plans, usage allowances, identity vendor, payment provider, service domain, or public-launch date is selected by this decision. Do not claim that onboarding or environment control-plane APIs already exist. Keep future metering/account attribution compatible with this model without encoding speculative billing.

Do not add frontend conventions, theme requirements, CartBee routing, React/Next.js requirements, application-hosting requirements, or customer-code execution. Monetization is for managed commerce capability and removed operational burden, not ownership of the customer's application.

## Release consequence

Target: **CartBee managed service + developer SDK**.

Retain managed deployment, migrations, secrets/configuration, startup/shutdown, crash recovery, paired backups/restoration, SDK packaging, isolated consumer tests, API compatibility, errors, correlation, logs, browser certification and production release gates. Remove engine publication, customer self-hosting setup as product onboarding, community engine contribution requirements and arbitrary internal extension compatibility promises.

The initial public candidates remain release-gated. Internal engineering documentation and third-party notices stay in the private repository. [ADR-0014](adr/0014-commercial-managed-product.md) records this decision; [distribution policy](distribution-policy.md) names each artifact boundary.
