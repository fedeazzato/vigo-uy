// Test-only: checks the Supabase migrations against the vault rule (CLAUDE.md «Bóveda», specs/vault-find-key.md).
//
// The vault tables hold ciphertext. A SECURITY DEFINER function runs past row-level security, so every function or view
// that reads one is named here with the columns it may touch. The one that answers about an account to a car,
// car_vault_key_status, may return only counts, dates and facts about key hashes.
//
// It reads SQL text, not a database: it is deliberately strict, and a construct it cannot follow is a failure.

export interface Migration {
  name: string
  sql: string
}

/** Tables holding ciphertext, wrapped keys or what a car sent to the vault. */
export const VAULT_TABLES = ['vault_keys', 'vault_items', 'vault_inbox', 'vault_inbox_keys']

/**
 * Tables that hold ciphertext in transit, not at rest in the vault: the answer a screen collects once (0098, specs/vault-restore.md).
 * Sealed for one request, readable only with the screen's one-time key and the code on its screen, wiped within minutes. Not in
 * VAULT_TABLES (nothing here is the vault's own data), but named so that any other table with ciphertext is still refused;
 * src/vaultRestoreMigration.test.ts holds this one to its own rules. Adding to this list is a decision of the project lead.
 */
export const TRANSIT_TABLES = ['vault_restore_requests']

/** Column names that carry secret material or the passkey's data. */
const SECRET_COLUMNS = [
  'ciphertext',
  'iv',
  'epk',
  'wrapped_dk',
  'prf_salt',
  'credential_id',
  'public_key',
  'label',
]

interface Rule {
  /** Per vault table, the columns the function may name. */
  columns: Record<string, string[]>
  /** May read a whole row (only for the table of public keys). */
  wholeRow?: boolean
  /** Keys its jsonb answers may have; when set, every `return` must be such an object. */
  returns?: string[]
}

/** Every function that names a vault table. Adding to this list is a decision of the project lead, not a fix for a test. */
export const ALLOWED: Record<string, Rule> = {
  // 0046: at most 10 passkeys.
  enforce_vault_key_cap: { columns: { vault_keys: ['user_id'] } },
  // 0092: at most 6 dashcam keys.
  enforce_vault_dashcam_cap: { columns: { vault_items: ['user_id', 'kind'] } },
  // 0049: the public key a linked car encrypts to (public by nature; no secret in the table).
  car_vault_inbox_key: { columns: { vault_inbox_keys: ['user_id', 'key_id', 'public_key'] }, wholeRow: true },
  // 0049 / 0092 / 0093: stores what a car sent; reads only how many wait.
  car_vault_inbox_put: {
    columns: { vault_inbox_keys: ['user_id', 'key_id'], vault_inbox: ['user_id', 'kind', 'key_id'] },
  },
  // 0098: a screen asks for the saved keys. It only asks whether a saved key or a waiting sending exists; it answers who owns the account.
  car_vault_restore_request: {
    columns: {
      vault_items: ['user_id', 'kind'],
      vault_inbox: ['user_id', 'kind', 'key_id'],
      vault_inbox_keys: ['user_id', 'key_id'],
    },
    returns: ['error', 'user_id', 'owner', 'expires_in'],
  },
  // 0093, the narrow exception (project lead, 2026-12-01): counts, a date and a state per key hash.
  car_vault_key_status: {
    columns: {
      vault_items: ['user_id', 'kind', 'ref', 'updated_at'],
      vault_inbox: ['user_id', 'kind', 'key_id', 'ref'],
      vault_inbox_keys: ['user_id', 'key_id'],
    },
    returns: ['error', 'owner', 'saved', 'saved_at', 'waiting', 'refs'],
  },
}

/** The words a state per reference can be. */
const KEY_STATUS_STATES = ['saved', 'waiting', 'unknown', 'no']

/** Removes comments, keeping string literals as they are. */
export function stripComments(sql: string): string {
  let out = ''
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i]
    if (c === "'") {
      let j = i + 1
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1
      out += sql.slice(i, j + 1)
      i = j
    } else if (c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2)
      i = end < 0 ? sql.length : end + 1
      out += ' '
    } else out += c
  }
  return out
}

const withoutStrings = (sql: string) => sql.replace(/'(?:''|[^'])*'/g, "''")

/** The index of the parenthesis that closes the one at `open`, or -1. */
function closing(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === "'") {
      const end = text.indexOf("'", i + 1)
      i = end < 0 ? text.length : end
    } else if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return i
  }
  return -1
}

/** The arguments of a call or a signature, split at the commas of the top level. */
function splitArgs(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "'") {
      const end = text.indexOf("'", i + 1)
      i = end < 0 ? text.length : end
    } else if (text[i] === '(') depth++
    else if (text[i] === ')') depth--
    else if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(from, i))
      from = i + 1
    }
  }
  parts.push(text.slice(from))
  return parts.map((p) => p.trim()).filter((p) => p.length > 0)
}

export interface SqlFunction {
  name: string
  /** name/number of input arguments: what `drop function` identifies. */
  key: string
  definer: boolean
  body: string
  migration: string
}

/** The functions and views as they are after all migrations, and what could not be read. */
export function readSchema(migrations: Migration[]) {
  const functions = new Map<string, SqlFunction>()
  const views: { name: string; text: string; migration: string }[] = []
  const tables: { name: string; text: string; migration: string }[] = []
  const problems: string[] = []
  for (const m of [...migrations].sort((a, b) => a.name.localeCompare(b.name))) {
    const sql = stripComments(m.sql.replace(/\r\n/g, '\n'))
    const statements =
      /\b(create\s+(?:or\s+replace\s+)?function|drop\s+function(?:\s+if\s+exists)?|alter\s+function|create\s+(?:or\s+replace\s+)?(?:materialized\s+)?view|create\s+table(?:\s+if\s+not\s+exists)?)\s+(?:(\w+)\.)?(\w+)/gi
    for (let hit = statements.exec(sql); hit; hit = statements.exec(sql)) {
      const kind = hit[1].toLowerCase().replace(/\s+/g, ' ')
      // A function of the same name in another schema (pg_temp) is another function.
      const schema = (hit[2] ?? 'public').toLowerCase()
      const name = (schema === 'public' ? '' : `${schema}.`) + hit[3].toLowerCase()
      const after = hit.index + hit[0].length
      const statementEnd = sql.indexOf(';', after)
      if (kind.startsWith('create table')) {
        const open = sql.indexOf('(', after)
        tables.push({ name, text: sql.slice(open, closing(sql, open) + 1), migration: m.name })
        continue
      }
      if (kind.includes('view')) {
        views.push({
          name,
          text: sql.slice(after, statementEnd < 0 ? sql.length : statementEnd),
          migration: m.name,
        })
        continue
      }
      if (kind === 'alter function') {
        const text = sql.slice(after, statementEnd)
        if (/security\s+definer/i.test(text))
          problems.push(`${m.name}: alter function ${name} … security definer`)
        continue
      }
      const open = sql.indexOf('(', after)
      const hasArgs = open >= 0 && sql.slice(after, open).trim() === ''
      const close = hasArgs ? closing(sql, open) : -1
      const args = hasArgs ? splitArgs(sql.slice(open + 1, close)).filter((a) => !/^out\s/i.test(a)) : []
      const key = `${name}/${args.length}`
      if (kind.startsWith('drop')) {
        if (hasArgs) functions.delete(key)
        else for (const k of [...functions.keys()]) if (k.startsWith(`${name}/`)) functions.delete(k)
        continue
      }
      const tagAt = /\bas\s+(\$\w*\$)/i.exec(sql.slice(close + 1))
      if (!hasArgs || !tagAt) {
        problems.push(`${m.name}: cannot read the function ${name}`)
        continue
      }
      const bodyStart = close + 1 + tagAt.index + tagAt[0].length
      const bodyEnd = sql.indexOf(tagAt[1], bodyStart)
      if (bodyEnd < 0) {
        problems.push(`${m.name}: the body of ${name} does not end`)
        continue
      }
      const tail = sql.indexOf(';', bodyEnd + tagAt[1].length)
      const attributes =
        sql.slice(close + 1, close + 1 + tagAt.index) +
        sql.slice(bodyEnd + tagAt[1].length, tail < 0 ? sql.length : tail)
      functions.set(key, {
        name,
        key,
        definer: /security\s+definer/i.test(attributes),
        body: sql.slice(bodyStart, bodyEnd),
        migration: m.name,
      })
      statements.lastIndex = bodyEnd + tagAt[1].length
    }
  }
  return { functions: [...functions.values()], views, tables, problems }
}

const tableRef = () => new RegExp(`\\b(?:public\\.)?(${VAULT_TABLES.join('|')})\\b`, 'gi')

const namesVaultTable = (sql: string) => tableRef().test(withoutStrings(sql))

function checkFunction(fn: SqlFunction, rule: Rule): string[] {
  const out: string[] = []
  const say = (what: string) => out.push(`${fn.name} (${fn.migration}): ${what}`)
  const code = withoutStrings(fn.body).toLowerCase()
  if (/\bexecute\b/.test(code)) say('dynamic SQL')
  if (/\breturning\b/.test(code)) say('returning')
  // What a statement writes is not read: the column list and values of an insert are set aside.
  let reads = code
  for (let at = reads.search(/\binsert\s+into\b/); at >= 0; at = reads.search(/\binsert\s+into\b/)) {
    const end = reads.indexOf(';', at)
    reads = reads.slice(0, at) + reads.slice(end < 0 ? reads.length : end)
  }
  const aliases = new Map<string, string>()
  const ref = tableRef()
  for (let hit = ref.exec(reads); hit; hit = ref.exec(reads)) {
    const table = hit[1].toLowerCase()
    if (!(table in rule.columns)) say(`reads ${table}`)
    const before = reads.slice(0, hit.index)
    const source = /\b(from|join)\s+$/.exec(before)
    if (!source) {
      if (!rule.wholeRow) say(`names ${table} outside from / join / insert`)
      continue
    }
    const alias = /^\s+(?:as\s+)?(\w+)/.exec(reads.slice(hit.index + hit[0].length))?.[1]
    if (!alias || ['where', 'on', 'join', 'order', 'group', 'limit', 'for'].includes(alias))
      say(`${table} without an alias`)
    else if (aliases.has(alias) && aliases.get(alias) !== table) say(`one alias for two tables: ${alias}`)
    else aliases.set(alias, table)
  }
  for (const [alias, table] of aliases) {
    const uses = new RegExp(`\\b${alias}\\b(\\.(\\w+|\\*))?`, 'g')
    for (let hit = uses.exec(reads); hit; hit = uses.exec(reads)) {
      const declared = new RegExp(`\\b(from|join)\\s+(public\\.)?${table}\\s+(as\\s+)?$`).test(
        reads.slice(0, hit.index)
      )
      if (declared) continue
      const column = hit[2]
      if (!column) {
        if (!rule.wholeRow) say(`uses the whole row ${alias}`)
      } else if (column === '*' || !(rule.columns[table] ?? []).includes(column))
        say(`reads ${table}.${column}`)
    }
  }
  const allowed = new Set(Object.values(rule.columns).flat())
  for (const column of SECRET_COLUMNS) {
    if (!allowed.has(column) && new RegExp(`(?<![\\w.])${column}\\b|\\.${column}\\b`).test(reads))
      say(`names ${column}`)
  }
  if (!rule.wholeRow) {
    // `select *` from a vault table, in any position.
    for (const statement of reads.split(';')) {
      if (/\bselect\s+\*/.test(statement) && tableRef().test(statement)) say('select * from a vault table')
    }
  }
  if (rule.returns) {
    for (const r of fn.body.matchAll(/\breturn\b(?!s)\s*([^;]*);/gi)) {
      if (!/^jsonb_build_object\s*\(/i.test(r[1].trim()))
        say(`returns something other than a listed object: ${r[1].slice(0, 40)}`)
    }
    for (const call of fn.body.matchAll(/jsonb_build_object\s*\(/gi)) {
      const open = (call.index ?? 0) + call[0].length - 1
      const args = splitArgs(fn.body.slice(open + 1, closing(fn.body, open)))
      for (let i = 0; i < args.length; i += 2) {
        const key = /^'(\w+)'$/.exec(args[i])?.[1]
        if (!key || !rule.returns.includes(key)) say(`answers a key that is not listed: ${args[i]}`)
      }
    }
    if (fn.name === 'car_vault_key_status') {
      const states = [...fn.body.matchAll(/\b(?:then|else)\s+('(?:''|[^'])*'|\S+)/gi)]
        .map((s) => s[1])
        .filter((s) => s.startsWith("'"))
      for (const s of states) if (!KEY_STATUS_STATES.includes(s.slice(1, -1))) say(`unknown state ${s}`)
    }
  }
  return out
}

/** Every way the migrations break the vault rule; empty when they keep it. */
export function checkVaultAccess(migrations: Migration[]): string[] {
  const { functions, views, tables, problems } = readSchema(migrations)
  const out = [...problems]
  for (const fn of functions) {
    if (
      /\bexecute\b/i.test(withoutStrings(fn.body)) &&
      /'(?:''|[^'])*vault_(keys|items|inbox)/i.test(fn.body)
    )
      out.push(`${fn.name} (${fn.migration}): dynamic SQL naming a vault table`)
    if (!namesVaultTable(fn.body)) continue
    const rule = ALLOWED[fn.name]
    if (!rule)
      out.push(`${fn.name} (${fn.migration}) reads a vault table and is not in the list of exceptions`)
    else out.push(...checkFunction(fn, rule))
  }
  for (const view of views) {
    if (namesVaultTable(view.text)) out.push(`view ${view.name} (${view.migration}) reads a vault table`)
  }
  for (const table of tables) {
    if (
      !VAULT_TABLES.includes(table.name) &&
      !TRANSIT_TABLES.includes(table.name) &&
      /\b(ciphertext|wrapped_dk)\b/i.test(withoutStrings(table.text))
    )
      out.push(`table ${table.name} (${table.migration}) holds ciphertext and is not in VAULT_TABLES`)
  }
  return out
}
