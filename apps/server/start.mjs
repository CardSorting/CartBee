import next from 'next'
import { createServer } from 'node:http'
import { getRuntime } from './runtime.mjs'

const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT ?? 3000)
const hostname = process.env.HOST ?? '127.0.0.1'
const runtime = await getRuntime()
const app = next({ dev, hostname, port })
try {
  await app.prepare()
  const handle = app.getRequestHandler()
  const server = createServer((req, res) => {
    handle(req, res).catch(error => {
      console.error(error)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    })
  })
  server.listen(port, hostname, () => console.info(`CartBee API: http://${hostname}:${port}/v1`))
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    await new Promise(resolve => server.close(resolve))
    await runtime.close()
    await app.close()
  }
  process.once('SIGINT', () => { void stop().catch(console.error) })
  process.once('SIGTERM', () => { void stop().catch(console.error) })
} catch (error) {
  await runtime.close()
  await app.close()
  throw error
}