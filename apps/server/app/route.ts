export function GET() {
  return Response.json({
    name: 'CartBee',
    version: '0.1.0',
    api: '/v1',
    principle: 'Bring your frontend.'
  })
}