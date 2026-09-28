import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
await build({ entryPoints: ['src/main.ts'], bundle: true, platform: 'browser', format: 'esm', outfile: 'dist/main.js' })
await copyFile('index.html', 'dist/index.html')
await copyFile('style.css', 'dist/style.css')