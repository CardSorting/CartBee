import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'

/** Real isolated PostgreSQL, never the developer's existing database. */
export async function temporaryPostgres() {
  const root = await mkdtemp(join(tmpdir(), 'cartbee-pg-'))
  const data = join(root, 'data')
  const log = join(root, 'postgres.log')
  const reservation = createServer()
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve))
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'pipe', encoding: 'utf8' })
  let started = false
  try {
    run('initdb', ['-D', data, '-A', 'trust', '-U', 'cartbee', '--no-locale', '-E', 'UTF8'])
    run('pg_ctl', ['-D', data, '-l', log, '-o', `-h 127.0.0.1 -p ${port} -k ${root}`, '-w', 'start'])
    started = true
    return {
      connectionString: `postgresql://cartbee@127.0.0.1:${port}/postgres`,
      async close() {
        run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
        await rm(root, { recursive: true, force: true })
      }
    }
  } catch (error) {
    if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
    const details = await readFile(log, 'utf8').catch(() => '')
    await rm(root, { recursive: true, force: true })
    throw new Error(`Temporary PostgreSQL failed. Install initdb/pg_ctl and add them to PATH.\n${error}\n${details}`)
  }
}