import { redirect } from 'next/navigation'

export async function auth(): Promise<{ user: { role: string } } | null> {
  return null
}

export async function requireStaff() {
  const session = await auth()
  if (session?.user.role !== 'staff') redirect('/login')
}
