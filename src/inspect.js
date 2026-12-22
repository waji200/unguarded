import { directivesOf, patternNames, unwrap } from './modules.js'
import { walk } from './walk.js'
import { GUARD, STOPS, WRAPPER, effectOf } from './names.js'

/**
 * @typedef {import('./modules.js').Module} Module
 * @typedef {{ text: string, weight: number, file: string, line: number, supabase: boolean }} Effect
 * @typedef {{ name: string, file: string, line: number, ignored: boolean }} Guard
 * @typedef {{ guards: Guard[], effects: Effect[], serviceRole: boolean }} Findings
 */

const DEEP = 7
const isFunction = (/** @type {any} */ n) => /Function(Declaration|Expression)$|^(Object|Class)Method$/.test(n?.type ?? '')

/** `supabase.from('x').insert` → ["supabase", "from", "insert"], `(await db()).user.delete` → ["db", "user", "delete"] @param {any} node @returns {string[]} */
export function chainOf(node) {
  node = unwrap(node)
  if (!node) return []
  if (node.type === 'Identifier') return [node.name]
  if (node.type === 'ThisExpression') return ['this']
  if (node.type === 'AwaitExpression') return chainOf(node.argument)
  if (/CallExpression$|^NewExpression$/.test(node.type)) return chainOf(node.callee)
  if (/MemberExpression$/.test(node.type)) return [...chainOf(node.object), node.computed ? '[]' : node.property.name]
  return []
}

/**
 * Follow a function into everything it calls in this project, and note checks and effects.
 * @param {import('./modules.js').ModuleGraph} graph @param {Module} mod @param {any} fn @param {RegExp | null} extra
 * @returns {Findings}
 */
export function inspect(graph, mod, fn, extra) {
  /** @type {Findings} */
  const found = { guards: [], effects: [], serviceRole: false }
  const seen = new Set()
  const isGuard = (/** @type {string} */ name) => GUARD.test(name) || Boolean(extra?.test(name))

  /** @param {Module} mod @param {any} fn @param {number} depth */
  const enter = (mod, fn, depth) => {
    if (!fn || seen.has(fn) || depth > DEEP) return
    seen.add(fn)
    const follow = (/** @type {string} */ name) => {
      const target = graph.findBinding(mod, name)
      if (!target || 'external' in target) return
      if (isFunction(unwrap(target.node))) enter(target.mod, unwrap(target.node), depth + 1)
      // const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY)
      else if (target.node && target.path.length === 0) serviceRole(target.node)
    }

    walk(isFunction(fn) ? fn.body : fn, (node) => {
      // an action declared in here is an entrance of its own
      if (isFunction(node) && directivesOf(node.body).includes('use server')) return false
      if (node.type === 'MemberExpression' && /SERVICE_ROLE|SECRET_KEY/.test(node.property.name ?? '') && chainOf(node)[0] === 'process') found.serviceRole ||= /SUPABASE|SERVICE_ROLE/.test(node.property.name)
      if (node.type === 'TaggedTemplateExpression' && /^(sql|query)$/i.test(chainOf(node.tag).at(-1) ?? '')) {
        const text = node.quasi.quasis.map((/** @type {any} */ q) => q.value.raw).join('?')
        const write = /\b(insert\s+into|update\s+\S+\s+set|delete\s+from|drop|truncate)\b/i.exec(text)
        note(node, { text: write ? (/delete|drop|truncate/i.test(write[0]) ? 'deletes data' : 'writes data') : 'reads data', weight: write ? 3 : 1, supabase: false })
      }
      if (node.type === 'BinaryExpression' && /^[!=]==?$/.test(node.operator)) {
        // if (request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`)
        const sides = [node.left, node.right].map((s) => { let env = false; walk(s, (n) => { if (/MemberExpression$/.test(n.type) && chainOf(n)[0] === 'process' && /SECRET|TOKEN|KEY|PASSWORD/.test(n.property.name ?? '')) env = true }); return env })
        if (sides[0] !== sides[1]) found.guards.push({ name: 'a comparison with a secret', file: mod.file, line: node.loc.start.line, ignored: false })
      }
      if (!/CallExpression$|^NewExpression$/.test(node.type)) return
      const chain = chainOf(node.callee)
      const name = chain.at(-1) ?? ''
      if (isGuard(name) && !(name === 'getUser' && node.arguments.length > 1)) {
        found.guards.push({ name: chain.join('.'), file: mod.file, line: node.loc.start.line, ignored: !STOPS.test(name) && resultIgnored(fn, node) })
      }
      const effect = effectOf(chain)
      if (effect) note(node, effect)
      if (chain.length === 1) follow(chain[0])
      else if (chain.length === 2) {
        follow(chain[0])
        // import * as orders from './orders'; orders.remove()
        const binding = mod.bindings.get(chain[0])
        const file = binding?.kind === 'import' && binding.imported === '*' ? graph.resolve(mod.file, binding.source) : null
        const target = file ? graph.findExport(file, chain[1]) : memberOf(graph, mod, chain[0], chain[1])
        if (target && !('external' in target) && isFunction(unwrap(target.node))) enter(target.mod, unwrap(target.node), depth + 1)
      } else follow(chain[0])
      // helpers handed over by name: withTransaction(removeOrder)
      for (const arg of node.arguments) if (arg.type === 'Identifier') follow(arg.name)
    })

    /** @param {any} node @param {{ text: string, weight: number, supabase: boolean }} effect */
    function note(node, effect) {
      found.effects.push({ ...effect, file: mod.file, line: node.loc.start.line })
    }
  }

  /** @param {any} node */
  const serviceRole = (node) => walk(node, (n) => { if (/SERVICE_ROLE/.test(n.name ?? '')) found.serviceRole = true })

  enter(mod, fn, 0)
  return found
}

/** `export const orders = { remove, async add() {} }`, reached as orders.remove @param {import('./modules.js').ModuleGraph} graph @param {Module} mod @param {string} object @param {string} name */
function memberOf(graph, mod, object, name) {
  const target = graph.findBinding(mod, object)
  if (!target || 'external' in target) return null
  const node = unwrap(target.node)
  if (node?.type !== 'ObjectExpression') return null
  const property = node.properties.find((/** @type {any} */ p) => p.key?.name === name)
  if (!property) return null
  if (property.type === 'ObjectMethod') return { ...target, node: property }
  const value = unwrap(property.value)
  return value.type === 'Identifier' ? graph.findBinding(target.mod, value.name) : { ...target, node: value }
}

/** `await auth()` on its own, or a user that is fetched and then never looked at. @param {any} fn @param {any} call */
function resultIgnored(fn, call) {
  let ignored = false
  const holds = (/** @type {any} */ n) => { let yes = false; walk(n, (x) => { if (x === call) yes = true }); return yes }
  walk(fn.body, (node) => {
    if (node.type === 'ExpressionStatement') {
      const e = unwrap(node.expression)
      if (e === call || (e.type === 'AwaitExpression' && unwrap(e.argument) === call)) ignored = true
    }
    if (node.type === 'VariableDeclarator' && node.init && holds(node.init)) {
      const names = new Set(patternNames(node.id).map((p) => p.name))
      let used = false
      walk(fn.body, (n) => {
        if (n === node) return false
        if (n.type === 'Identifier' && names.has(n.name)) used = true
      })
      if (!used && names.size) ignored = true
    }
  })
  return ignored
}

/** `authedAction.schema(x).action(fn)` or `withAuth(fn)`: the check sits in the wrapper. @param {any} node @param {RegExp | null} extra @returns {string | null} */
export function wrapperOf(node, extra) {
  const chain = chainOf(node)
  const hit = chain.find((n) => WRAPPER.test(n) || GUARD.test(n) || extra?.test(n))
  return hit ?? null
}
