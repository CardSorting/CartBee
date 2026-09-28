import { readFileSync, writeFileSync, realpathSync } from 'node:fs'
import { resolve, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { validateRoadmap, validateHistory, rollingWindow, renderRoadmap } from './roadmap-lib.mjs'

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
function readText(path) {
  if (typeof path !== 'string') throw new Error('Expected repository-relative file path')
  const target = realpathSync(resolve(root, path))
  const rel = relative(root, target)
  if (rel === '..' || rel.startsWith('../') || isAbsolute(rel)) throw new Error(`Path outside repository: ${path}`)
  return readFileSync(target, 'utf8')
}
try {
  const args = process.argv.slice(2)
  const mode = args[0] ?? '--next'
  if (!['--next', '--write', '--check'].includes(mode) || (args.length > 1 && (mode !== '--check' || args.length !== 3 || args[1] !== '--base'))) throw new Error('Usage: roadmap.mjs [--next|--write|--check [--base COMMIT]]')
  const data = validateRoadmap(JSON.parse(readText('docs/roadmap.json')), readText)
  if (args[1] === '--base') {
    const base = execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${args[2]}^{commit}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    const paths = execFileSync('git', ['ls-tree', '--name-only', base, '--', 'docs/roadmap.json'], { cwd: root, encoding: 'utf8' }).trim()
    if (paths) {
      const previous = JSON.parse(execFileSync('git', ['show', `${base}:docs/roadmap.json`], { cwd: root, encoding: 'utf8' }))
      validateHistory(previous, data)
      console.log(`Validated roadmap history against ${base}.`)
    } else console.log('Base commit has no roadmap; treating this as initial introduction.')
  }
  const generated = renderRoadmap(data)
  if (mode === '--write') {
    writeFileSync(resolve(root, 'ROADMAP.md'), generated)
    console.log('Updated ROADMAP.md')
  } else if (mode === '--check') {
    if (readText('ROADMAP.md') !== generated) throw new Error('ROADMAP.md is stale; run npm run roadmap:update')
    console.log('Roadmap records, evidence references, and generated view are consistent.')
  } else {
    const { active, blocked, next } = rollingWindow(data)
    console.log(blocked ? `Blocked: ${blocked.id} — ${blocked.blockedReason}` : active ? `Active: ${active.id} — ${active.title}` : next ? `Next for ADR review: ${next.id} — ${next.title}` : 'No eligible iteration. Review blockers or curate new work.')
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
