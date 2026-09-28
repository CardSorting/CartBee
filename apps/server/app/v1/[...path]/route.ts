import { getRuntime } from '../../../runtime.mjs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function handle(request: Request): Promise<Response> {
  return (await getRuntime()).handler(request)
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE, handle as OPTIONS }