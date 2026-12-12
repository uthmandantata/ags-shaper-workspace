// A small SQL tokenizer for the lint test. It drops -- and /* */ comments, turns
// '...' strings into one STR token, and treats $tag$ quotes as code, so the
// inside of a function body (or an execute $q$...$q$ string) is checked too.
export function tokens(sql) {
  const out = []
  let i = 0, line = 1
  while (i < sql.length) {
    const c = sql[i]
    if (c === '\n') { line++; i++; continue }
    if (/\s/.test(c)) { i++; continue }
    if (sql.startsWith('--', i)) { while (i < sql.length && sql[i] !== '\n') i++; continue }
    if (sql.startsWith('/*', i)) {
      let depth = 0
      do {
        if (sql.startsWith('/*', i)) { depth++; i += 2 }
        else if (sql.startsWith('*/', i)) { depth--; i += 2 }
        else { if (sql[i] === '\n') line++; i++ }
      } while (depth > 0 && i < sql.length)
      continue
    }
    if (c === "'" || ((c === 'E' || c === 'e') && sql[i + 1] === "'")) {
      const escapes = c !== "'"
      let j = i + (escapes ? 2 : 1); const l0 = line
      while (j < sql.length) {
        if (escapes && sql[j] === '\\') { j += 2; continue }
        if (sql[j] === "'" && sql[j + 1] === "'") { j += 2; continue }
        if (sql[j] === "'") break
        if (sql[j] === '\n') line++
        j++
      }
      out.push({ t: 'STR', line: l0 }); i = j + 1; continue
    }
    const dq = /^\$[A-Za-z_]*\$/.exec(sql.slice(i, i + 64))
    if (dq) { i += dq[0].length; continue }
    if (c === '"') { const j = sql.indexOf('"', i + 1); out.push({ t: sql.slice(i, j + 1), line }); i = j + 1; continue }
    const w = /^[A-Za-z_\u0080-￿][A-Za-z0-9_$\u0080-￿]*/.exec(sql.slice(i, i + 128))
    if (w) { out.push({ t: w[0].toLowerCase(), line }); i += w[0].length; continue }
    const n = /^([0-9][0-9.]*|\.[0-9]+)/.exec(sql.slice(i, i + 64))
    if (n) { out.push({ t: 'NUM', line }); i += n[0].length; continue }
    out.push({ t: c, line }); i++
  }
  return out
}

// Places where a table name goes, and the name used there when it is not
// schema-qualified. With search_path = '' every real table must be written
// as schema.table, so an unqualified name is a CTE, a temp table, or a bug.
const FN_WITH_FROM = new Set(['extract', 'trim', 'substring', 'overlay'])
export function unqualifiedRelations(sql) {
  const tk = tokens(sql)
  const ctes = new Set(), temps = new Set(), found = []
  for (let i = 0; i < tk.length; i++) {
    // with x as (  /  , x as (
    if ((tk[i].t === 'with' || tk[i].t === ',' || tk[i].t === 'recursive') && tk[i + 2]?.t === 'as' && tk[i + 3]?.t === '(') ctes.add(tk[i + 1].t)
    if (tk[i].t === 'temporary' || tk[i].t === 'temp') {
      let j = i + 1; if (tk[j]?.t === 'table') j++
      if (tk[j]?.t === 'if') j += 3
      if (tk[j]) temps.add(tk[j].t)
    }
  }
  const parens = []
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i].t, prev = tk[i - 1]?.t
    if (t === '(') { parens.push(prev); continue }
    if (t === ')') { parens.pop(); continue }
    let isSlot = false
    if (t === 'from' && prev !== 'distinct' && !FN_WITH_FROM.has(parens.at(-1))) isSlot = true
    if (t === 'join') isSlot = true
    if (t === 'into' && (prev === 'insert' || prev === 'merge')) isSlot = true
    if (t === 'update' && !['for', 'do', 'of', 'before', 'after', 'on', 'or', ','].includes(prev) && tk[i + 1]?.t !== 'on') isSlot = true
    if (t === 'truncate' || (t === 'table' && prev === 'lock')) isSlot = true
    if (!isSlot) continue
    let j = i + 1
    while (['only', 'lateral', 'table'].includes(tk[j]?.t)) j++
    const name = tk[j]
    if (!name || name.t === '(' || name.t === 'STR' || name.t === 'NUM') continue
    if (tk[j + 1]?.t === '.') continue               // schema.table
    if (tk[j + 1]?.t === '(') continue               // a function, e.g. unnest(...)
    if (ctes.has(name.t) || temps.has(name.t)) continue
    found.push({ name: name.t, line: name.line, after: t })
  }
  return found
}
