import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { unguarded } from '../src/index.js'
import { GUARD, effectOf } from '../src/names.js'

const house = fileURLToPath(new URL('./fixtures/guest-house', import.meta.url))
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url))
const verdicts = (/** @type {import('../src/index.js').Report} */ r) => Object.fromEntries(r.doors.map((d) => [d.name, d.verdict]))

/** @param {string} code @param {object} [options] */
function actions(code, options) {
  const dir = mkdtempSync(path.join(tmpdir(), 'unguarded-'))
  mkdirSync(path.join(dir, 'app'))
  writeFileSync(path.join(dir, 'package.json'), '{"name":"x"}')
  writeFileSync(path.join(dir, 'app/actions.ts'), `'use server'\n${code}`)
  return verdicts(unguarded(dir, options))
}

test('judges every door of an app', () => {
  // The list of actions is the same as in the server-reference-manifest.json of a Next 16 build.
  assert.deepEqual(verdicts(unguarded(house)), {
    addGuest: 'open', cancelBooking: 'open', deleteEverything: 'open', 'POST /api/invite': 'open',
    renameRoom: 'ignored', 'GET /api/rooms': 'reads', saveNote: 'rls', ping: 'quiet',
    cleanRoom: 'guarded', closeHouse: 'guarded', 'GET /api/cron': 'guarded', 'DELETE /api/rooms': 'guarded',
  })
})

test('says where the write is, and that a check on the page is not a check on the action', () => {
  const { doors } = unguarded(house)
  assert.deepEqual(doors.find((d) => d.name === 'cancelBooking')?.where, { file: 'lib/bookings.ts', line: 4 })
  assert.equal(doors.find((d) => d.name === 'deleteEverything')?.pageChecks, true)
})

test('knows a check by its name, by its wrapper, or because you said so', () => {
  const write = 'await db.post.delete({})'
  assert.deepEqual(actions(`
    export const a = authedAction.schema(x).action(async () => { ${write} })
    export const b = withAuth(async () => { ${write} })
    export const c = action.schema(x).action(async () => { ${write} })
    export async function d() { const user = await loadActor(); if (!user) return; ${write} }
    export async function e() { await ensureSignedIn(); ${write} }
    export async function f() { const { data: { user } } = await supabase.auth.getUser(); if (!user) return; ${write} }
    export async function g() { const { data: { user } } = await supabase.auth.getUser(); ${write} }`),
  { a: 'guarded', b: 'guarded', c: 'open', d: 'open', e: 'open', f: 'guarded', g: 'ignored' })
  assert.deepEqual(actions(`export async function d() { await loadActor(); ${write} }\nexport async function e() { const x = await ensureSignedIn(); if (x) ${write} }`, { guards: ['load*', 'ensureSignedIn'] }), { d: 'ignored', e: 'guarded' })
})

test('reads what a call does from its names', () => {
  const does = (/** @type {string} */ s) => effectOf(s.split('.'))?.text
  assert.equal(does('prisma.order.delete'), 'deletes data')
  assert.equal(does('supabase.from.update'), 'writes data')
  assert.equal(does('db.insert'), 'writes data')
  assert.equal(does('stripe.refunds.create'), 'moves money through Stripe')
  assert.equal(does('resend.emails.send'), 'sends messages')
  assert.equal(does('openai.chat.completions.create'), 'spends AI credits')
  assert.equal(does('Array.from.map'), undefined)
  assert.equal(does('params.get'), undefined)
  assert.equal(does('set.add'), undefined)
  for (const name of ['auth', 'getUser', 'requireAdmin', 'verifySession', 'isAdmin', 'hasPermission', 'constructEvent']) assert.match(name, GUARD)
  for (const name of ['getUserAgent', 'getUserById', 'validateUserInput', 'authorName', 'createUser', 'getUsers', 'canvas']) assert.doesNotMatch(name, GUARD)
})

test('raw SQL and row level security', () => {
  assert.deepEqual(actions(`
    export async function a(id) { await sql\`delete from posts where id = \${id}\` }
    export async function b() { return sql\`select * from posts\` }
    export async function c() { const s = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY); await s.from('x').insert({}) }
    export async function d() { const supabase = await createClient(); await supabase.from('x').delete().eq('id', 1) }`),
  { a: 'open', b: 'reads', c: 'open', d: 'rls' })
})

test('the command line', () => {
  const run = (/** @type {string[]} */ ...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  assert.match(run(house).stdout, /8 server actions and 4 API routes/)
  assert.equal(run(house).status, 0)
  assert.equal(run(house, '--strict').status, 1)
  assert.equal(JSON.parse(run(house, '--json').stdout).doors.length, 12)
  assert.equal(run('/nowhere').status, 2)
})
