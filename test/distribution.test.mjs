import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import ts from 'typescript'

const root = process.cwd()
const readJson = async path => JSON.parse(await readFile(path, 'utf8'))
function typecheck(files, host) {
  const options = { strict: true, noEmit: true, skipLibCheck: false, types: [], target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext }
  const program = ts.createProgram(files, options, host?.(options))
  const diagnostics = ts.getPreEmitDiagnostics(program)
  assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, { getCurrentDirectory: () => root, getCanonicalFileName: x => x, getNewLine: () => '\n' }))
}

test('CartBee implementation workspaces cannot be accidentally published', async () => {
  const rootPkg = await readJson('package.json')
  assert.equal(rootPkg.private, true); assert.equal(rootPkg.license, 'UNLICENSED')
  for (const folder of ['packages', 'apps']) {
    for (const name of await readdir(folder)) {
      const pkg = await readJson(`${folder}/${name}/package.json`)
      assert.equal(pkg.private, true, `${pkg.name} must be publication-blocked until individually reviewed`)
      assert.equal(pkg.license, pkg.name === '@cartbee/sdk' ? 'MIT' : 'UNLICENSED')
    }
  }
  const sdk = await readJson('packages/sdk/package.json')
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) assert.equal(Object.keys(sdk[field] ?? {}).length, 0)
})

test('SDK public DTOs preserve the existing domain contract without importing it', async () => {
  execFileSync(process.execPath, ['scripts/sdk-types.mjs', '--check'], { cwd: root, stdio: 'pipe' })
  const names = await readJson('scripts/sdk-public-types.json')
  const file = resolve('test/__sdk_contract_check__.mts')
  const assertions = names.map(name => `type Check_${name} = Assert<Equal<S.${name}${name === 'Page' ? '<string>' : ''}, D.${name}${name === 'Page' ? '<string>' : ''}>>;`).join('\n')
  const source = `import type * as S from '../packages/sdk/dist/types.js';\nimport type * as D from '../packages/domain/dist/index.js';\ntype Equal<A,B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;\ntype Assert<T extends true> = T;\n${assertions}`
  typecheck([file], options => {
    const host = ts.createCompilerHost(options), original = host.getSourceFile
    host.getSourceFile = (name, language, onError, shouldCreate) => name === file ? ts.createSourceFile(name, source, language, true) : original(name, language, onError, shouldCreate)
    return host
  })
  const types = await readFile('packages/sdk/dist/types.d.ts', 'utf8')
  assert.doesNotMatch(types, /CommerceRepository|CommerceTransaction|RecoveryWork|PaymentProvider|RuntimePrimitives|EventOutbox|StoredCart/)
  assert.doesNotMatch(types, /@cartbee\/domain|from ['"](?:node:|pg|next|react|broccoli)/)
})

test('packed SDK type-checks and runs outside the monorepo without private dependencies', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'cartbee-sdk-consumer-'))
  try {
    const packed = JSON.parse(execFileSync('npm', ['pack', './packages/sdk', '--ignore-scripts', '--json', '--pack-destination', temp, '--cache', join(temp,'npm-cache')], { cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }))[0]
    const files = packed.files.map(file => file.path).sort()
    assert.deepEqual(files, ['LICENSE','README.md','dist/index.d.ts','dist/index.js','dist/types.d.ts','package.json'].sort())
    const install = join(temp, 'node_modules/@cartbee/sdk')
    await mkdir(install, {recursive:true})
    execFileSync('tar', ['-xzf', join(temp,packed.filename), '--strip-components=1', '-C', install])
    const consumer = join(temp,'consumer.mts')
    await writeFile(consumer, `import { createCartBee, type PaymentInput, type RefundInput, type FulfillmentResolution } from '@cartbee/sdk';
const client = createCartBee({ endpoint: 'https://example.invalid/v1', key: 'fixture-public' });
const payment: PaymentInput = { provider: 'test' };
const refund: RefundInput = { paymentId: 'pay', amount: 100 };
const resolution: FulfillmentResolution = { outcome: 'SUCCESS' };
void client; void payment; void refund; void resolution;
`)
    typecheck([consumer])
    await writeFile(join(temp,'consumer.mjs'), `import assert from 'node:assert/strict';
import { createCartBee } from '@cartbee/sdk';
let called = false;
const client = createCartBee({ endpoint: 'https://example.invalid/v1', key: 'fixture-public', fetch: async (url, options) => {
 assert.equal(url, 'https://example.invalid/v1/products');
 assert.equal(options.headers.authorization, 'Bearer fixture-public');
 called = true; return Response.json({items: [], nextCursor: null});
}});
assert.deepEqual(await client.products.list(), {items: [], nextCursor: null});
assert.equal(called, true);
`)
    execFileSync(process.execPath, [join(temp,'consumer.mjs')], { cwd: temp, stdio: 'pipe' })
  } finally { await rm(temp,{recursive:true,force:true}) }
})
