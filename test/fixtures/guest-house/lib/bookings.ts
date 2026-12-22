import { db } from './db'

async function cancel(id: string) {
  await db.booking.delete({ where: { id } })
}

export const bookings = { cancel }
