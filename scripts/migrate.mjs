import { PostgresRepository } from '@cartbee/database'

try { process.loadEnvFile('.env') } catch (error) {
  if (error.code !== 'ENOENT') throw error
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required')
const repo = new PostgresRepository({ connectionString: process.env.DATABASE_URL })
try {
  await repo.migrate()
  await repo.provisionStore({
    id: process.env.CARTBEE_STORE_ID ?? 'default',
    name: process.env.CARTBEE_STORE_NAME ?? 'My store',
    currency: process.env.CARTBEE_CURRENCY ?? 'USD'
  })
  console.info('CartBee schema and store are ready.')
} finally { await repo.close() }