import { bookings } from '@/lib/bookings'

export async function GET(request: Request) {
  if (request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response(null, { status: 401 })
  }
  await bookings.cancel('old')
  return new Response('ok')
}
