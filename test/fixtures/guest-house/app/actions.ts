'use server'

import { revalidatePath } from 'next/cache'
import { auth, requireStaff } from '@/lib/auth'
import { bookings } from '@/lib/bookings'
import { db } from '@/lib/db'
import { staffAction } from '@/lib/safe-action'
import { createClient } from '@/lib/supabase'

export async function addGuest(form: FormData) {
  await db.guest.create({ data: { name: String(form.get('name')) } })
  revalidatePath('/')
}

export async function cancelBooking(form: FormData) {
  await bookings.cancel(String(form.get('id')))
}

export async function renameRoom(form: FormData) {
  const session = await auth()
  await db.room.update({ where: { id: String(form.get('id')) }, data: { name: String(form.get('name')) } })
}

export async function cleanRoom(form: FormData) {
  await requireStaff()
  await db.room.update({ where: { id: String(form.get('id')) }, data: { clean: true } })
}

export async function saveNote(form: FormData) {
  const supabase = await createClient()
  await supabase.from('notes').insert({ text: String(form.get('text')) })
}

export async function ping() {
  revalidatePath('/')
}

export const closeHouse = staffAction(async () => {
  await db.booking.deleteMany({})
})
