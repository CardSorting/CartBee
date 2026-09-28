// Internal packaging tool. Only explicitly reviewed DTOs may enter the SDK.
import ts from 'typescript'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = new URL('../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const allowed = new Set(JSON.parse(read('scripts/sdk-public-types.json')))
const declarations = new Map()
for (const path of ['packages/domain/src/index.ts', 'packages/domain/src/commerce.ts']) {
  const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true)
  for (const node of source.statements) {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
      if (declarations.has(node.name.text)) throw new Error(`Duplicate DTO: ${node.name.text}`)
      declarations.set(node.name.text, { node, source })
    }
  }
}
const sdk = ts.createSourceFile('index.ts', read('packages/sdk/src/index.ts'), ts.ScriptTarget.Latest, true)
for (const node of sdk.statements) {
  const names = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : ts.isExportDeclaration(node) ? node.exportClause : undefined
  if (names && 'elements' in names) for (const element of names.elements) {
    if (!allowed.has(element.name.text)) throw new Error(`SDK type needs distribution review: ${element.name.text}`)
  }
}
const parts = []
for (const name of allowed) {
  const declaration = declarations.get(name)
  if (!declaration) throw new Error(`Missing public DTO: ${name}`)
  const { node, source } = declaration
  function inspect(child) {
    if (ts.isImportTypeNode(child)) throw new Error(`Import expression in public DTO: ${name}`)
    if (ts.isIdentifier(child) && declarations.has(child.text) && !allowed.has(child.text)) throw new Error(`Private type ${child.text} reached from ${name}; explicit contract review required`)
    ts.forEachChild(child, inspect)
  }
  inspect(node)
  parts.push(node.getText(source))
}
const output = '// Generated from the approved public DTO allowlist. Run node scripts/sdk-types.mjs --write.\n// No private package imports; do not edit generated contracts by hand.\n\n' + parts.join('\n\n') + '\n'
const target = new URL('packages/sdk/src/types.ts', root)
const mode = process.argv[2]
if (mode === '--write') writeFileSync(target, output)
else if (mode === '--check') {
  if (readFileSync(target, 'utf8') !== output) throw new Error('SDK DTO snapshot is stale; review contract changes and run node scripts/sdk-types.mjs --write')
} else throw new Error('Usage: sdk-types.mjs --check|--write')
console.log(`SDK public contract ${mode === '--write' ? 'generated' : 'verified'} (${allowed.size} DTO declarations).`)
