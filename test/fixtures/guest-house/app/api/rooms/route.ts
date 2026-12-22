import { db } from '@/lib/db'

export async function GET() {
  return Response.json(await db.room.findMany())
}

export async function DELETE(request: Request) {
  const session = await getSession(request)
  if (!session) return new Response(null, { status: 401 })
  await db.room.deleteMany({})
  return new Response(null, { status: 204 })
}

async function getSession(request: Request) {
  return request.headers.get('cookie')
}
