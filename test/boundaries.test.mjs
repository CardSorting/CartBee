import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { build } from 'esbuild'

test('SDK bundles for an ordinary browser with no server or framework imports', async () => {
  const result = await build({
    stdin: { contents: "export { createCartBee } from '@cartbee/sdk'", resolveDir: process.cwd() },
    bundle: true, platform: 'browser', format: 'esm', write: false, metafile: true
  })
  const inputs = Object.keys(result.metafile.inputs)
  assert.deepEqual(inputs.filter(p => p !== '<stdin>'), ['packages/sdk/dist/index.js'])
  assert.ok(result.outputFiles[0].text.includes('createCartBee'))
})
test('domain/core have no infrastructure imports and external fixture imports only SDK', async () => {
  for (const name of ['domain', 'core']) {
    for (const file of await readdir(`packages/${name}/src`)) {
      const source = await readFile(`packages/${name}/src/${file}`, 'utf8')
      assert.doesNotMatch(source, /from ['"](?:node:|pg|next|react|broccoli|@noorm|@cartbee\/(?:database|queue|api|sdk))/)
      assert.doesNotMatch(source, /\bany\b/)
    }
  }
  for (const fixture of ['external-app.mjs', 'acceptance-client.mjs']) {
    const source = await readFile(`test/fixtures/${fixture}`, 'utf8')
    assert.deepEqual([...source.matchAll(/from ['"]([^'"]+)/g)].map(m => m[1]), ['@cartbee/sdk'])
  }
})

test('apps/admin imports strictly approved client packages and zero private engine packages', async () => {
  async function scanDir(dir) {
    const entries = await readdir(dir, { withFileTypes: true })
    const files = []
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue
      const full = `${dir}/${entry.name}`
      if (entry.isDirectory()) files.push(...await scanDir(full))
      else if (/\.(tsx?|mjs|jsx?)$/.test(entry.name)) files.push(full)
    }
    return files
  }
  const adminFiles = await scanDir('apps/admin')
  assert.ok(adminFiles.length > 0)
  for (const file of adminFiles) {
    const source = await readFile(file, 'utf8')
    assert.doesNotMatch(source, /from ['"](?:pg|@cartbee\/(?:database|core|queue|api|payment-test|plugin-sdk)|@noorm|broccoli)/,
      `Private package imported in ${file}`)
    assert.doesNotMatch(source, /\b(?:SELECT|INSERT|UPDATE|DELETE)\s+FROM\b/i,
      `Direct SQL found in ${file}`)
    assert.doesNotMatch(source, /\bPostgresRepository\b/,
      `Repository class referenced in ${file}`)
  }
})