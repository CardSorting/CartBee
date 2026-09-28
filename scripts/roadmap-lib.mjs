import { createHash } from 'node:crypto'

const fail = message => { throw new Error(message) }
const text = value => typeof value === 'string' && value.trim().length > 0
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
const timestamp = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value.replace('Z', '.000Z')
const digest = value => createHash('sha256').update(value).digest('hex')
export const criterionHash = gate => digest(gate.criterion)
function shape(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`Invalid ${label}`)
  const actual = Object.keys(value)
  if (actual.some(key => !keys.includes(key)) || keys.some(key => !actual.includes(key))) fail(`Unexpected or missing field in ${label}`)
}
function repoPath(value, prefix, suffix) {
  return typeof value === 'string' && value.startsWith(prefix) && value.endsWith(suffix) && !value.includes('\\') && value.split('/').every(part => part && part !== '.' && part !== '..') && !/\s|[?#]/.test(value)
}
const workStates = ['active', 'blocked']

function validateReceipt(item, gate, readText, now) {
  if (!repoPath(gate.evidence, 'docs/iterations/', '.json') || gate.evidence.includes('TEMPLATE')) fail(`Invalid evidence path: ${gate.id}`)
  const receipt = JSON.parse(readText(gate.evidence))
  shape(receipt, ['version', 'itemId', 'gateId', 'iterationRevision', 'criterionSha256', 'outcome', 'testedCommit', 'observedAt', 'environment', 'method', 'artifact', 'reviewer', 'reviewedAt', 'notes'], `receipt ${gate.id}`)
  if (receipt.version !== 1 || receipt.itemId !== item.id || receipt.gateId !== gate.id || receipt.iterationRevision !== item.revision || receipt.criterionSha256 !== criterionHash(gate) || receipt.outcome !== gate.status) fail(`Evidence does not match current gate: ${gate.id}`)
  if (!/^[a-f0-9]{40}$/.test(receipt.testedCommit) || /^0+$/.test(receipt.testedCommit)) fail(`Missing tested commit: ${gate.id}`)
  for (const field of ['environment', 'method', 'reviewer', 'notes']) if (!text(receipt[field]) || /^(TBD|TODO|placeholder|unassigned)$/i.test(receipt[field].trim())) fail(`Missing ${field}: ${gate.id}`)
  if (!timestamp(receipt.observedAt) || !timestamp(receipt.reviewedAt) || receipt.observedAt > receipt.reviewedAt || Date.parse(receipt.reviewedAt) > now.getTime()) fail(`Invalid evidence timestamps: ${gate.id}`)
  if (['money', 'security', 'release'].includes(gate.kind) && receipt.reviewer.trim().toLowerCase() === item.owner?.trim().toLowerCase()) fail(`Independent review required: ${gate.id}`)
  if (typeof receipt.artifact !== 'string') fail(`Invalid artifact: ${gate.id}`)
  if (receipt.artifact.startsWith('https://')) {
    const url = new URL(receipt.artifact)
    if (url.username || url.password || !url.hostname.includes('.')) fail(`Invalid artifact URL: ${gate.id}`)
  } else {
    if (!repoPath(receipt.artifact, 'docs/iterations/', '.md') || receipt.artifact.includes('TEMPLATE') || !text(readText(receipt.artifact))) fail(`Invalid evidence artifact: ${gate.id}`)
  }
}

export function validateRoadmap(data, readText, now = new Date()) {
  shape(data, ['version', 'updated', 'items'], 'roadmap')
  if (data.version !== 2 || !date(data.updated) || data.updated > now.toISOString().slice(0, 10) || !Array.isArray(data.items) || !data.items.length) fail('Invalid roadmap header')
  const ids = new Set()
  for (const item of data.items) {
    shape(item, ['id', 'title', 'status', 'owner', 'dependsOn', 'adr', 'outcome', 'blockedReason', 'gates', 'revision', 'risk', 'horizon', 'size'], 'iteration')
    if (!/^R\d{2,}$/.test(item.id) || ids.has(item.id)) fail(`Invalid or duplicate ID: ${item.id}`)
    ids.add(item.id)
    if (!text(item.title) || !text(item.outcome) || !text(item.size) || !['queued', 'active', 'blocked', 'done'].includes(item.status) || !Array.isArray(item.dependsOn) || item.dependsOn.some(dep => typeof dep !== 'string') || new Set(item.dependsOn).size !== item.dependsOn.length || !Array.isArray(item.gates) || !item.gates.length) fail(`Incomplete item: ${item.id}`)
    if (!Number.isSafeInteger(item.revision) || item.revision < 1 || !['low', 'medium', 'high'].includes(item.risk) || !['now', 'next', 'later'].includes(item.horizon)) fail(`Invalid planning metadata: ${item.id}`)
    if (item.owner !== null && !text(item.owner)) fail(`Invalid owner: ${item.id}`)
    if (item.blockedReason !== null && !text(item.blockedReason)) fail(`Invalid blocker: ${item.id}`)
    if (item.status === 'blocked' && !text(item.blockedReason)) fail(`Missing blocker: ${item.id}`)
    if (item.status !== 'blocked' && item.blockedReason !== null) fail(`Unexpected blocker: ${item.id}`)
    if ([...workStates, 'done'].includes(item.status) && !text(item.owner)) fail(`Missing owner: ${item.id}`)
    if (!repoPath(item.adr, 'docs/adr/', '.md') || !/\/\d{4}-/.test(item.adr)) fail(`Invalid ADR path: ${item.id}`)
    const adr = readText(item.adr)
    const statuses = [...adr.matchAll(/^Status: (.+)$/gm)]
    const status = statuses[0]?.[1]
    if (statuses.length !== 1 || !['Proposed', 'Accepted', 'Superseded', 'Deprecated', 'Rejected'].includes(status)) fail(`Invalid ADR status: ${item.id}`)
    if (workStates.includes(item.status) && status !== 'Accepted') fail(`Work in progress requires an accepted ADR: ${item.id}`)
    if (item.status === 'done' && !['Accepted', 'Superseded', 'Deprecated'].includes(status)) fail(`Completed work requires an accepted or historical ADR: ${item.id}`)
    if ([...workStates, 'done'].includes(item.status)) {
      const reviewedOn = adr.match(/^Reviewed on: (.+)$/m)?.[1]
      if (!text(adr.match(/^Reviewed by: (.+)$/m)?.[1]) || !date(reviewedOn) || reviewedOn > data.updated || !text(adr.match(/^Review rationale: (.+)$/m)?.[1])) fail(`Missing ADR review record: ${item.id}`)
    }
    const gates = new Set()
    for (const gate of item.gates) {
      shape(gate, ['id', 'criterion', 'status', 'evidence', 'kind'], `gate ${item.id}`)
      if (!new RegExp(`^${item.id}-G[1-9][0-9]*$`).test(gate.id) || gates.has(gate.id) || !text(gate.criterion) || !['pending', 'passed', 'failed'].includes(gate.status) || !['test', 'review', 'money', 'security', 'release'].includes(gate.kind)) fail(`Invalid gate: ${item.id}`)
      gates.add(gate.id)
      if (gate.status === 'pending') {
        if (gate.evidence !== null) fail(`Pending gate cannot retain evidence: ${gate.id}`)
      } else {
        if (!text(item.owner) || !['Accepted', 'Superseded', 'Deprecated'].includes(status)) fail(`Evidence requires ownership and an accepted decision: ${gate.id}`)
        validateReceipt(item, gate, readText, now)
      }
      if (item.status === 'done' && gate.status !== 'passed') fail(`Incomplete gate: ${gate.id}`)
    }
  }
  const byId = new Map(data.items.map(item => [item.id, item]))
  const visiting = new Set(), visited = new Set()
  function visit(item) {
    if (visiting.has(item.id)) fail(`Dependency cycle: ${item.id}`)
    if (visited.has(item.id)) return
    visiting.add(item.id)
    for (const dep of item.dependsOn) {
      if (!byId.has(dep)) fail(`Unknown dependency: ${dep}`)
      visit(byId.get(dep))
      if ([...workStates, 'done'].includes(item.status) && byId.get(dep).status !== 'done') fail(`Unfinished dependency for ${item.id}: ${dep}`)
    }
    visiting.delete(item.id)
    visited.add(item.id)
  }
  data.items.forEach(visit)
  if (data.items.filter(item => workStates.includes(item.status)).length > 1) fail('Only one active or blocked iteration is allowed')
  return data
}

export function validateHistory(previous, current) {
  if (previous.version !== 2) fail('Base roadmap needs an explicit schema migration review')
  if (current.updated < previous.updated) fail('Roadmap review date moved backwards')
  for (const before of previous.items) {
    const after = current.items.find(item => item.id === before.id)
    if (!after) fail(`Historical item removed: ${before.id}`)
    if (after.revision < before.revision) fail(`Revision moved backwards: ${before.id}`)
    for (const gate of before.gates) if (!after.gates.some(g => g.id === gate.id)) fail(`Historical gate removed: ${gate.id}`)
    const contract = item => JSON.stringify({ outcome: item.outcome, dependsOn: [...item.dependsOn].sort(), adr: item.adr, risk: item.risk, gates: item.gates.map(({id, criterion, kind}) => ({id, criterion, kind})).sort((a,b) => a.id.localeCompare(b.id)) })
    if (contract(before) !== contract(after) && after.revision <= before.revision) fail(`Contract change requires revision bump: ${before.id}`)
  }
}

export function rollingWindow(data) {
  const done = new Set(data.items.filter(item => item.status === 'done').map(item => item.id))
  const active = data.items.find(item => item.status === 'active')
  const blocked = data.items.find(item => item.status === 'blocked')
  const eligible = data.items.filter(item => item.status === 'queued' && item.dependsOn.every(id => done.has(id)))
  return { active, blocked, next: active || blocked ? undefined : eligible[0], eligible }
}
export function renderRoadmap(data) {
  const { active, blocked, next, eligible } = rollingWindow(data)
  const line = item => `${item.id}: ${item.title}`
  const rows = data.items.map(item => `| ${item.id} | ${item.title} | ${item.status} / ${item.horizon} / ${item.risk} | ${item.dependsOn.join(', ') || 'None'} | [ADR](${item.adr}) |`).join('\n')
  const detail = data.items.map(item => `### ${line(item)}\n\n${item.outcome}\n\nRevision: ${item.revision}. Appetite: ${item.size}\n\nOwner: ${item.owner || 'Unassigned — assign before starting'}.${item.blockedReason ? ` Blocked: ${item.blockedReason}` : ''}\n\n${item.gates.map(gate => `- [${gate.status === 'passed' ? 'x' : ' '}] **${gate.id}** (${gate.kind}; ${gate.status}): ${gate.criterion}${gate.evidence ? ` [Evidence](${gate.evidence})` : ''}`).join('\n')}`).join('\n\n')
  return `# CartBee rolling roadmap

Generated from [docs/roadmap.json](docs/roadmap.json). Edit that file, then run \`npm run roadmap:update\`; do not edit this view directly. Last curated: ${data.updated}.

## Current window

- **Active:** ${active ? line(active) : 'None'}.
- **Blocked (still consumes capacity):** ${blocked ? line(blocked) + " — " + blocked.blockedReason : "None"}.
- **Dependency-ready candidates:** ${eligible.map(item => item.id).join(", ") || "None"}.
- **Next eligible for decision review:** ${next ? line(next) : active || blocked ? 'Finish or explicitly replan the current iteration before starting another.' : 'None — review blockers and dependencies, or curate the next iteration.'}
- **Implementation limit:** one active or blocked iteration. Eligibility does not imply ADR acceptance or release authorization.

## Product and release target

**Commercial managed CartBee service + developer SDK.** The [product decision](docs/product-decision.md) supersedes public-engine/self-hosted distribution. Keep the working architecture. Customers own their application; CartBee owns operating commerce. Only reviewed SDK/types/docs/examples are developer artifacts; engine, persistence, plugins and recovery internals remain private. No pricing, billing hierarchy or customer-code runtime is implied.

## Why this order

The current code already implements catalog, checkout, payment/refund lifecycle, reservations, fulfillment, structured content, and an admin. Migrations 001–003 already have a ledger. Establish repeatable evidence, then validate an external sandbox journey early. Introduce service signals before crash experiments. Use actual technical dependencies rather than a single artificial chain: SDK packaging need not wait for a live gateway, and operator identity need not wait for crash testing. Prove managed test/live separation before the real provider adapter. Converge managed-service and SDK release prerequisites before the pilot. This is an evidence order, not a delivery-date promise.

Baseline evidence: \`npm run check\` passed on 2026-09-28 at the initial project snapshot (commits fa9bce8 and 6065147): 33 tests, all three application builds, and one host smoke test. Browser smoke tests were not rerun in that baseline check. Existing server build output included a dynamic filesystem-tracing warning. Prior checks do not satisfy future iteration gates.

## Ordered backlog

| ID | Outcome | State / horizon / risk | Depends on | Decision |
| --- | --- | --- | --- | --- |
${rows}

## Acceptance gates

${detail}

## Automatic rolling rules

\`npm run roadmap\` derives the current window without modifying files. \`npm run roadmap:update\` validates records and regenerates this view. \`npm run roadmap:check\` rejects inconsistent state or a stale view. Completing prerequisites changes the next eligible item on regeneration; nothing automatically passes gates, accepts ADRs, assigns an owner, commits changes, or deploys.

After every completed iteration, incident, or failed release gate: record evidence, reassess dependencies and priority, add newly discovered work with a stable ID, and regenerate. Review at least weekly while development is active; this is a team cadence, not an installed scheduler. Blocked work stays visible, consumes the WIP slot, and never counts as a completed dependency. Replanning it to queued requires recording the reason in review history before selecting other work. If all remaining items are blocked, resolve the blocker or explicitly revise the dependency decision rather than skipping it.

Completed entries and their evidence stay in history. Reopening a completed item requires reopening or blocking any active/done dependents whose evidence is invalidated, so the manifest cannot claim a valid dependency chain after a regression.

## Deferred until evidence justifies them

Public engine distribution, customer self-hosting as onboarding, public internal package publication and arbitrary customer plugin execution are outside the product scope. Other deferred work: multi-replica queues, fine-grained locking, subscriptions, marketplace semantics, advanced tax/shipping engines, visual storefront builders, and additional payment providers. Reconsider with a concrete pilot need, a measured bottleneck, and a new ADR; do not silently expand an active iteration.

Planning horizons express confidence, not dates. Each iteration has a five-working-day review checkpoint, not an invented delivery estimate. Only the next slice is shaped in detail; split broad outcomes before implementation. Read the [audit and source comparison](docs/roadmap-audit.md) and [release policy](docs/release-policy.md).

See [the development workflow](docs/development.md), [ADR stack](docs/adr/README.md), and [iteration report template](docs/iterations/TEMPLATE.md).
`
}
