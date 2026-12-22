const SKIP = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'typeAnnotation', 'typeParameters', 'returnType'])

/** Visit every node of a syntax tree. Return false from the visitor to stay out of a branch. @param {any} node @param {(node: any) => boolean | void} visit */
export function walk(node, visit) {
  if (!node || typeof node.type !== 'string') return
  if (visit(node) === false) return
  for (const key of Object.keys(node)) {
    if (SKIP.has(key)) continue
    const value = node[key]
    if (Array.isArray(value)) for (const child of value) walk(child, visit)
    else if (value && typeof value === 'object') walk(value, visit)
  }
}
