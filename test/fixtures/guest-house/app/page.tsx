import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { addGuest, cancelBooking, cleanRoom, ping, renameRoom, saveNote } from './actions'

export default async function Home() {
  const session = await auth()
  if (!session) redirect('/login')

  async function deleteEverything() {
    'use server'
    await db.booking.deleteMany({})
  }

  return (
    <main>
      <form action={deleteEverything}><button>Start over</button></form>
      <form action={addGuest}><button>Add</button></form>
      <form action={cancelBooking}><button>Cancel</button></form>
      <form action={cleanRoom}><button>Clean</button></form>
      <form action={renameRoom}><button>Rename</button></form>
      <form action={saveNote}><button>Save</button></form>
      <form action={ping}><button>Ping</button></form>
    </main>
  )
}
