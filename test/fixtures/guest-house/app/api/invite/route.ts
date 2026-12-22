import { admin } from '@/lib/supabase'

export async function POST(request: Request) {
  const { email } = await request.json()
  await admin.from('invites').insert({ email })
  return new Response('ok')
}
