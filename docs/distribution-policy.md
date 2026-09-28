# Distribution policy

Audience: CartBee engineering and release operators

Governing decision: [commercial SDK-first product](product-decision.md).

| Artifact | Boundary | Current policy |
| --- | --- | --- |
| `@cartbee/sdk` | Developer-facing release candidate | Existing MIT metadata/license retained; `private: true` blocks accidental publication until SDK-only release review. Self-contained DTO declarations, no internal dependencies. |
| Public API/types, integration guide, selected examples | Developer-facing candidates | Review export contents individually. A file living in this repository is not permission to publish its parent directory. No standalone type package is required today. |
| `@cartbee/domain` | Internal | Includes authority, repository and runtime contracts; private and UNLICENSED. Public DTOs are copied from an explicit reviewed allowlist into the SDK build surface. |
| `@cartbee/core`, `@cartbee/database`, `@cartbee/api`, `@cartbee/queue` | CartBee-operated implementation | Private and UNLICENSED; no registry publication. HTTP contracts are public candidates; the routing implementation is internal. |
| `@cartbee/plugin-sdk`, `@cartbee/payment-test` | Internal integrations/testing | Private and UNLICENSED. The plugin SDK name does not imply a customer runtime product. |
| `apps/server`, `apps/admin` | CartBee-operated applications | Private and UNLICENSED. Admin remains a client of public/operator contracts. |
| `apps/reference-storefront` | Internal integration fixture; example candidate | Private for now. Release a curated example separately after review; do not distribute the monorepo as its dependency. |
| BroccoliDB / BroccoliQueue | Third-party/internal runtime dependencies | Preserve upstream source, licenses and notices. Their open licenses do not imply public CartBee engine distribution. |
| Internal docs, ADRs, roadmap, recovery/deployment scripts | Internal engineering | Keep useful documentation; exclude it from customer artifacts. |

All CartBee workspaces currently use `private: true`. Root and implementation packages use `UNLICENSED`; the SDK has its own existing MIT notice. These npm fields prevent accidental registry publication and describe current package policy; they do not secure source or revoke historical grants. See [npm's package metadata guidance](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/).

## SDK contract boundary

The SDK entry point exports the same public DTO names and methods as before this decision. Its types are a generated snapshot from the explicit `scripts/sdk-public-types.json` allowlist, verified by `scripts/sdk-types.mjs`. A new reference to an unapproved internal type fails generation. Updates require contract/distribution review, then regeneration; runtime packages and API behavior do not move.

Keep the SDK artifact limited to its client runtime, declarations, package metadata, README and license. Source maps and private engine source are excluded. Inspect the actual tarball and compile/run a consumer outside the monorepo so workspace links cannot conceal missing private dependencies. A public DTO may expose an existing API field; changing that field requires a separate compatibility decision rather than silently breaking callers here.

The SDK is currently publication-blocked even though it is a developer-facing candidate. R07 must review versioning, license choice, artifact contents, supported runtimes and consumer evidence before deliberately changing that package's publication state. Do not run blanket workspace publication. Third-party dependency publication is never part of a CartBee service release.

## Documentation boundary

Developer docs lead with connect/integrate and describe observable API behavior, errors, credentials and environment selection. Internal docs explain engine installation, persistence, provider implementation, backups, recovery, topology and incidents. Public docs export should use an explicit allowlist with link/artifact review; private repository links are not a public documentation hosting solution.

The repository is private as verified on 2026-09-28. Its README URL remains an internal repository link until an actual developer documentation website is selected. No public service URL or npm availability is inferred from this document.

## License history

The initial repository snapshot used MIT notices. `docs/internal/legacy-MIT-LICENSE.txt` preserves that notice, and Git history is retained. The current private-source policy is prospective and does not assert cancellation of prior permissions. Preserve third-party notices and package-specific licenses. Customer agreements, service terms and final public-artifact licensing require their own release review; do not invent them in implementation code.
