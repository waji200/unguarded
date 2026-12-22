import fs from 'node:fs'
import path from 'node:path'
import { directivesOf, unwrap } from './modules.js'
import { chainOf, inspect, wrapperOf } from './inspect.js'
import { loadProject } from './project.js'
import { findRoutes } from './routes.js'
import { walk } from './walk.js'

export { UsageError } from './project.js'

/**
 * @typedef {'open' | 'ignored' | 'rls' | 'reads' | 'quiet' | 'guarded'} Verdict
 * @typedef {{ kind: 'action' | 'route', name: string, file: string, line: number, verdict: Verdict, does: string[], where: { file: string, line: number } | null, guard: string | null, pageChecks: boolean }} Door
 */

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const isFunction = (/** @type {any} */ n) => /Function(Declaration|Expression)$|^(Object|Class)Method$/.test(n?.type ?? '')

/** @param {string} dir @param {{ guards?: string[] }} [options] */
export function unguarded(dir, options = {}) {
  const project = loadProject(dir)
  const { graph, root } = project
  const extra = options.guards?.length ? new RegExp(`^(${options.guards.map((g) => g.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replaceAll('*', '\\w*')).join('|')})$`) : null
  const rel = (/** @type {string} */ file) => path.relative(root, file).split(path.sep).join('/')
  /** @type {Door[]} */
  const doors = []

  /** @param {'action' | 'route'} kind @param {string} name @param {import('./modules.js').Module} mod @param {any} node @param {number} line @param {boolean} [pageChecks] */
  const door = (kind, name, mod, node, line, pageChecks = false) => {
    node = unwrap(node)
    let wrapper = null
    let fn = node
    if (/CallExpression$/.test(node?.type ?? '')) {
      wrapper = wrapperOf(node, extra)
      fn = node.arguments.find(isFunction) ?? node
    }
    const { guards, effects, serviceRole } = inspect(graph, mod, fn, extra)
    if (fn !== node && !wrapper) {
      // staffAction(fn): look for the check inside staffAction
      const maker = graph.findBinding(mod, chainOf(node)[0] ?? '')
      if (maker && !('external' in maker) && isFunction(unwrap(maker.node))) guards.push(...inspect(graph, maker.mod, unwrap(maker.node), extra).guards)
    }
    const strongest = effects.toSorted((a, b) => b.weight - a.weight)[0]
    const weight = strongest?.weight ?? 0
    const real = guards.find((g) => !g.ignored)
    const byRls = effects.filter((e) => e.weight > 0).every((e) => e.supabase) && !serviceRole
    /** @type {Verdict} */
    const verdict = wrapper || real ? 'guarded' : weight === 0 ? 'quiet' : guards.length ? 'ignored' : byRls ? 'rls' : weight === 1 ? 'reads' : 'open'
    doors.push({
      kind, name, file: rel(mod.file), line, verdict, pageChecks,
      does: [...new Set(effects.filter((e) => e.weight > 0).toSorted((a, b) => b.weight - a.weight).map((e) => e.text))],
      where: strongest && weight ? { file: rel(strongest.file), line: strongest.line } : null,
      guard: wrapper ?? real?.name ?? guards[0]?.name ?? null,
    })
  }

  for (const file of sources(root)) {
    const mod = graph.load(file)
    if (!mod) continue
    if (mod.directives.includes('use server')) {
      for (const name of mod.exports.keys()) {
        const target = graph.findExport(file, name)
        if (target && !('external' in target) && target.node && target.path.length === 0) door('action', name === 'default' ? path.basename(file).replace(/\.\w+$/, '') : name, target.mod, target.node, target.line)
      }
      continue
    }
    // actions written inside a component
    walk(mod.ast.program, (outer) => {
      if (!isFunction(outer)) return
      walk(outer.body, (inner) => {
        if (inner === outer || !isFunction(inner)) return
        if (!directivesOf(inner.body).includes('use server')) return
        const line = inner.loc.start.line
        if (doors.some((d) => d.file === rel(file) && d.line === line)) return false
        const checks = inspect(graph, mod, outer, extra).guards.some((g) => !g.ignored)
        door('action', nameOf(outer, inner), mod, inner, line, checks)
        return false
      })
      return false
    })
  }

  for (const route of findRoutes(project).filter((r) => r.kind === 'handler')) {
    const file = route.files[0].file
    const mod = graph.load(file)
    if (!mod) continue
    for (const name of route.router === 'app' ? METHODS : ['default']) {
      const target = graph.findExport(file, name)
      if (!target) continue
      const label = `${name === 'default' ? '' : `${name} `}${route.path}`
      if ('external' in target) continue
      // export const { GET, POST } = handlers: a library's own routes
      if (target.path.length || !target.node) continue
      door('route', label, target.mod, target.node, target.line)
    }
  }

  const gate = ['proxy', 'middleware'].flatMap((n) => ['', 'src/'].flatMap((d) => ['ts', 'js'].map((e) => path.join(root, `${d}${n}.${e}`)))).find((f) => fs.existsSync(f))
  const order = { open: 0, ignored: 1, reads: 2, rls: 3, quiet: 4, guarded: 5 }
  doors.sort((a, b) => order[a.verdict] - order[b.verdict] || a.file.localeCompare(b.file) || a.line - b.line)
  return { root, name: project.name, doors, gate: gate ? rel(gate) : null }
}
/** @typedef {ReturnType<typeof unguarded>} Report */

/** The variable or function name an inline action was given. @param {any} outer @param {any} inner */
function nameOf(outer, inner) {
  if (inner.id) return inner.id.name
  let name = ''
  walk(outer.body, (n) => {
    if (n.type === 'VariableDeclarator' && n.init === inner) name = n.id.name
    if (n.type === 'JSXAttribute' && n.value?.expression === inner) name = `${n.name.name}={...}`
  })
  return name || '(inline)'
}

/** @param {string} root @returns {string[]} */
function sources(root) {
  /** @type {string[]} */
  const out = []
  const visit = (/** @type {string} */ dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || ['node_modules', 'dist', 'build', 'out', 'coverage', 'public', '__tests__', 'supabase'].includes(e.name)) continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) visit(full)
      else if (/\.[jt]sx?$/.test(e.name) && !/\.(d|test|spec|stories)\.[jt]sx?$/.test(e.name) && fs.readFileSync(full, 'utf8').includes('use server')) out.push(full)
    }
  }
  visit(root)
  return out.sort()
}
