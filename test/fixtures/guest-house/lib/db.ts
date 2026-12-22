const table = { create: run, update: run, delete: run, deleteMany: run, findMany: run }
async function run(_: unknown = null) { return [] }

export const db = { guest: table, room: table, booking: table }
