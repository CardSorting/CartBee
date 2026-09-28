import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/main.js', ['main.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']]
])
createServer(async (req, res) => {
  const file = files.get(new URL(req.url, 'http://localhost').pathname)
  if (!file) { res.writeHead(404).end(); return }
  try {
    const content = await readFile(new URL(`./dist/${file[0]}`, import.meta.url))
    res.writeHead(200, { 'content-type': file[1] }).end(content)
  } catch { res.writeHead(500).end('Run npm run build first.') }
}).listen(4173, '127.0.0.1', () => console.info('Reference client: http://127.0.0.1:4173'))