import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, cpSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { validateRoadmap, validateHistory, rollingWindow, renderRoadmap, criterionHash } from '../scripts/roadmap-lib.mjs'

const now = new Date('2026-09-29T00:00:00Z')
const adr = 'Status: Accepted\nReviewed by: Reviewer\nReviewed on: 2026-09-28\nReview rationale: Existing contract reviewed against failure scenarios.\n'
function fixture() {
  const item = (id, deps) => ({ id, title: `Iteration ${id}`, outcome: 'Demonstrate an invariant', status: 'queued', owner: null, dependsOn: deps, adr: `docs/adr/0001-${id}.md`, blockedReason: null, revision: 1, risk: 'high', horizon: 'now', size: 'Review at five working days', gates: [{ id: `${id}-G1`, kind: 'test', criterion: 'Invariant holds after crash', status: 'pending', evidence: null }] })
  return { version: 2, updated: '2026-09-28', items: [item('R01', []), item('R02', ['R01'])] }
}
function receipt(item, gate) {
  return { version: 1, itemId: item.id, gateId: gate.id, iterationRevision: item.revision, criterionSha256: criterionHash(gate), outcome: gate.status, testedCommit: 'a'.repeat(40), observedAt: '2026-09-28T12:00:00Z', environment: 'Isolated test fixture', method: 'Run failure injection', artifact: `docs/iterations/${item.id}.md`, reviewer: 'Reviewer', reviewedAt: '2026-09-28T13:00:00Z', notes: 'Invariant held through injected failure; fixture only.' }
}
function setup() {
  const data = fixture(), files = {}
  const read = path => {
    if (path in files) return files[path]
    if (path.startsWith('docs/adr/')) return adr
    if (path.endsWith('.md')) return 'Recorded experiment and review.'
    throw new Error(`Missing evidence file: ${path}`)
  }
  const validate = () => validateRoadmap(data, read, now)
  const finish = item => {
    item.status = 'done'; item.owner = 'Implementer'
    for (const gate of item.gates) {
      gate.status = 'passed'; gate.evidence = `docs/iterations/${gate.id}.json`
      files[gate.evidence] = JSON.stringify(receipt(item, gate))
    }
  }
  return {data, files, read, validate, finish}
}

test('rolls only after completed dependencies; blocked work retains the WIP slot', () => {
  const f=setup(), first=f.data.items[0]
  f.validate(); assert.equal(rollingWindow(f.data).next.id,'R01')
  first.status='blocked'; first.owner='Implementer'; first.blockedReason='Awaiting database fixture; owner will provision it'
  f.validate(); assert.equal(rollingWindow(f.data).next,undefined)
  first.blockedReason=null; f.finish(first); f.validate()
  assert.equal(rollingWindow(f.data).next.id,'R02')
  f.finish(f.data.items[1]); f.validate(); assert.equal(rollingWindow(f.data).next,undefined)
})

test('allows independent ready work without fabricating dependency chains', () => {
  const f=setup(); f.data.items[1].dependsOn=[]
  assert.deepEqual(rollingWindow(f.data).eligible.map(x=>x.id),['R01','R02'])
  f.data.items.reverse(); assert.equal(rollingWindow(f.data).next.id,'R02')
})

test('rejects cycles, missing/duplicate dependencies, and premature activation', () => {
  for(const [mutate, pattern] of [
    [d=>d.items[0].dependsOn=['R02'], /cycle/],
    [d=>d.items[1].dependsOn=['R99'], /Unknown dependency/],
    [d=>d.items[1].dependsOn=['R01','R01'], /Incomplete item/],
    [d=>{d.items[1].status='active';d.items[1].owner='Implementer'}, /Unfinished dependency/]
  ]) {const f=setup();mutate(f.data);assert.throws(f.validate,pattern)}
})

test('rejects evidence stubs, near-matching IDs, and altered criteria/revisions', () => {
  const f=setup(); f.finish(f.data.items[0]);const g=f.data.items[0].gates[0], valid=f.files[g.evidence]
  f.files[g.evidence]='Status: Reviewed\nR01-G10'; assert.throws(f.validate)
  const r=JSON.parse(valid);r.gateId='R01-G10';f.files[g.evidence]=JSON.stringify(r);assert.throws(f.validate,/match current gate/)
  f.files[g.evidence]=valid;g.criterion='Weakened criterion';assert.throws(f.validate,/match current gate/)
  g.criterion='Invariant holds after crash';f.data.items[0].revision=2;assert.throws(f.validate,/match current gate/)
})

test('requires real calendar dates and typed fields; rejects unknown schema keys', () => {
  for(const mutate of [d=>d.updated='2026-99-99',d=>d.updated='2026-02-30',d=>d.updated='2027-01-01',d=>d.version=1,d=>d.items[0].revision=0,d=>d.items[0].gates={},d=>d.items[0].owner=42,d=>d.items[0].surprise=true,d=>d.items[0].gates[0].id='R01-G1suffix']) {
    const f=setup();mutate(f.data);assert.throws(f.validate)
  }
})

test('requires matching outcome, SHA, timestamps, environment, reviewer, and method', () => {
  for(const mutate of [r=>r.outcome='failed',r=>r.testedCommit='HEAD',r=>r.testedCommit='0'.repeat(40),r=>r.observedAt='2026-02-30T00:00:00Z',r=>r.reviewedAt='2026-09-28T11:00:00Z',r=>r.reviewedAt='2027-01-01T00:00:00Z',r=>r.environment='',r=>r.reviewer='',r=>r.method='TBD',r=>r.unexpected=true,r=>r.artifact='http://example.com/result',r=>r.artifact='https://user:secret@example.com/result']) {
    const f=setup();f.finish(f.data.items[0]);const g=f.data.items[0].gates[0],r=JSON.parse(f.files[g.evidence]);mutate(r);f.files[g.evidence]=JSON.stringify(r);assert.throws(f.validate)
  }
})

test('money/security/release gates require independent review', () => {
  for(const kind of ['money','security','release']) {
    const f=setup();f.data.items[0].gates[0].kind=kind;f.finish(f.data.items[0]);const g=f.data.items[0].gates[0],r=JSON.parse(f.files[g.evidence]);r.reviewer=' implementer ';f.files[g.evidence]=JSON.stringify(r);assert.throws(f.validate,/Independent review/)
  }
})

test('pending evidence is rejected, failed gates are recorded, incomplete work cannot finish', () => {
  const f=setup(),item=f.data.items[0],g=item.gates[0]
  g.evidence='docs/iterations/R01-G1.json';assert.throws(f.validate,/Pending gate/)
  f.finish(item);g.status='failed';f.files[g.evidence]=JSON.stringify(receipt(item,g));assert.throws(f.validate,/Incomplete gate/)
  item.status='active';f.validate()
})

test('ADR review, owner, blocked reason, and WIP policy are enforced', () => {
  const f=setup(),item=f.data.items[0];item.status='active';assert.throws(f.validate,/Missing owner/)
  item.owner='Implementer';f.files[item.adr]='Status: Proposed';assert.throws(f.validate,/accepted ADR/)
  f.files[item.adr]='Status: Accepted';assert.throws(f.validate,/review record/)
  f.files[item.adr]=adr;item.status='blocked';assert.throws(f.validate,/Missing blocker/)
  item.blockedReason='Investigating';f.data.items[1].dependsOn=[];f.data.items[1].status='active';f.data.items[1].owner='Another owner';assert.throws(f.validate,/Only one/)
})

test('receipt and ADR paths cannot traverse; missing files fail closed', () => {
  const f=setup();f.finish(f.data.items[0]);const g=f.data.items[0].gates[0]
  for(const path of ['docs/iterations/../other.json','docs/iterations/TEMPLATE.receipt.json','/tmp/result.json']) {g.evidence=path;assert.throws(f.validate,/evidence path/)}
  g.evidence='docs/iterations/missing.json';assert.throws(f.validate,/Missing evidence/)
  f.data.items[0].adr='docs/adr/../0001-secret.md';assert.throws(f.validate,/ADR path/)
})

test('reopening a prerequisite invalidates completed dependents', () => {
  const f=setup();f.data.items.forEach(f.finish);f.validate();f.data.items[0].status='queued';assert.throws(f.validate,/Unfinished dependency/)
})

test('history prevents deleting IDs and changing contracts without revision bumps', () => {
  const before=fixture()
  for(const mutate of [d=>d.items.pop(),d=>d.items[0].gates=[],d=>d.items[0].outcome='Changed',d=>d.items[0].dependsOn=['R02'],d=>d.items[0].risk='low',d=>d.items[0].gates[0].kind='review',d=>d.updated='2026-09-27']) {
    const after=structuredClone(before);mutate(after);assert.throws(()=>validateHistory(before,after))
  }
  const after=structuredClone(before);after.items[0].outcome='Changed';after.items[0].revision++;validateHistory(before,after)
})

test('renderer is deterministic and exposes risk, appetite, gate kind, and receipts', () => {
  const f=setup();const before=renderRoadmap(f.data);assert.equal(before,renderRoadmap(f.data));assert.match(before,/State \/ horizon \/ risk/);assert.match(before,/Appetite:/)
  f.finish(f.data.items[0]);assert.notEqual(before,renderRoadmap(f.data));assert.match(renderRoadmap(f.data),/R01-G1.json/)
})

test('CLI fails stale output, unknown modes, unknown Git bases, and symlink escape', () => {
  const root=fileURLToPath(new URL('../',import.meta.url)),temp=mkdtempSync(join(tmpdir(),'cartbee-roadmap-'))
  try {
    mkdirSync(join(temp,'scripts'));mkdirSync(join(temp,'docs'))
    for(const name of ['roadmap.mjs','roadmap-lib.mjs'])cpSync(join(root,'scripts',name),join(temp,'scripts',name))
    cpSync(join(root,'docs/roadmap.json'),join(temp,'docs/roadmap.json'));cpSync(join(root,'docs/adr'),join(temp,'docs/adr'),{recursive:true})
    const run=(...args)=>spawnSync(process.execPath,[join(temp,'scripts/roadmap.mjs'),...args],{encoding:'utf8'})
    assert.equal(run('--write').status,0);assert.equal(run('--check').status,0)
    writeFileSync(join(temp,'ROADMAP.md'),'stale');assert.equal(run('--check').status,1)
    assert.equal(run('--bogus').status,1);assert.equal(run('--check','--base','unknown-reference').status,1)
    const data=JSON.parse(readFileSync(join(temp,'docs/roadmap.json'))),adrPath=join(temp,data.items[0].adr)
    rmSync(adrPath);symlinkSync(join(root,data.items[0].adr),adrPath)
    const escape=run('--write');assert.equal(escape.status,1);assert.match(escape.stderr,/Path outside repository/)
  } finally {rmSync(temp,{recursive:true,force:true})}
})
