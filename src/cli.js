#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { UsageError, unguarded } from './index.js'

const HELP = `
  unguarded [folder]     every server action and API route, and whether it checks who is calling

  --guard <name>         a function of yours that checks, like loadActor or ensure* (repeatable)
  --all                  also list the ones that do check
  --strict               exit with 1 if something that writes has no check
  --json                 the result as JSON
`
const color = Boolean(process.env.FORCE_COLOR) || (process.stdout.isTTY && !process.env.NO_COLOR)
const paint = (/** @type {number} */ a, /** @type {number} */ b) => (/** @type {string | number} */ s) => (color ? `\x1b[${a}m${s}\x1b[${b}m` : String(s))
const bold = paint(1, 22), dim = paint(2, 22), red = paint(31, 39), yellow = paint(33, 39), green = paint(32, 39), cyan = paint(36, 39)

const GROUPS = /** @type {const} */ ([
  ['open', red, 'Anyone can call these', 'They change something and never ask who is calling.'],
  ['ignored', red, 'These ask who is calling and ignore the answer', ''],
  ['reads', yellow, 'Anyone can read through these', 'Fine for public data.'],
  ['rls', cyan, 'These leave it to row level security', 'They use Supabase as the visitor, so your policies decide. whosees tries those out.'],
])

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { guard: { type: 'string', multiple: true, default: [] }, all: { type: 'boolean' }, strict: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
  })
  if (values.help) console.log(HELP)
  else {
    const report = unguarded(positionals[0] ?? '.', { guards: values.guard })
    console.log(values.json ? JSON.stringify(report, null, 2) : render(report, Boolean(values.all)))
    if (values.strict && report.doors.some((d) => d.verdict === 'open' || d.verdict === 'ignored')) process.exitCode = 1
  }
} catch (error) {
  if (!(error instanceof UsageError) && !/** @type {any} */ (error)?.code?.startsWith?.('ERR_PARSE_ARGS')) throw error
  console.error(`\n  ${/** @type {Error} */ (error).message}\n`)
  process.exitCode = 2
}

/** @param {import('./index.js').Report} r @param {boolean} all */
function render(r, all) {
  const actions = r.doors.filter((d) => d.kind === 'action').length
  const routes = r.doors.length - actions
  const s = (/** @type {number} */ n, /** @type {string} */ w) => `${n} ${w}${n === 1 ? '' : 's'}`
  const out = ['', `  ${bold(r.name)}  ${s(actions, 'server action')} and ${s(routes, 'API route')}. Each one is a public address.`, '']
  for (const [verdict, tint, title, detail] of GROUPS) {
    const doors = r.doors.filter((d) => d.verdict === verdict)
    if (!doors.length) continue
    out.push(`  ${tint(bold(title))}${detail ? `  ${dim(detail)}` : ''}`, '')
    for (const d of doors) {
      out.push(`  ${tint('●')} ${bold(d.name)}  ${dim(`${d.file}:${d.line}`)}`)
      const at = d.where && !(d.where.file === d.file && d.where.line === d.line) ? dim(`  ${d.where.file === d.file ? 'line ' : `${d.where.file}:`}${d.where.line}`) : ''
      if (verdict !== 'rls') out.push(`    ${d.does.join(', ')}${at}`)
      if (verdict === 'ignored') out.push(`    ${dim(`calls ${d.guard}() and never uses what comes back`)}`)
      if (d.pageChecks) out.push(`    ${dim('the page around it checks, but the action can be called without the page')}`)
    }
    out.push('')
  }
  const guarded = r.doors.filter((d) => d.verdict === 'guarded')
  if (all) {
    for (const d of guarded) out.push(`  ${green('✓')} ${d.name}  ${dim(`${d.file}:${d.line}  ${d.guard}`)}`)
    for (const d of r.doors.filter((x) => x.verdict === 'quiet')) out.push(`  ${dim(`· ${d.name}  ${d.file}:${d.line}  nothing to protect that I can see`)}`)
    out.push('')
  } else if (guarded.length) out.push(`  ${green('✓')} ${guarded.length} ${guarded.length === 1 ? 'checks' : 'check'} who is calling. ${dim('--all lists them')}`, '')
  if (r.gate && r.doors.some((d) => d.verdict === 'open')) out.push(dim(`  ${r.gate} may stop some of these first. A check inside the function still holds when that file changes.`), '')
  return out.join('\n')
}
