import type { PGlite } from '@electric-sql/pglite';

export type Column = { name: string; type: string; kind: string; choices: string[]; notNull: boolean; hasDefault: boolean; always: boolean; generated: boolean; defaultsToUser: boolean };
export type Link = { cols: string[]; table: string; refs: string[] };
export type Policy = { name: string; cmd: 'ALL' | 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE'; roles: string[]; permissive: boolean; using: string | null; check: string | null };
export type Table = {
  name: string; columns: Column[]; pk: string[]; links: Link[]; rls: boolean; policies: Policy[];
  /** Columns that hold a person's id. The first is the owner. */
  people: string[];
  /** How a row with no person column still belongs to someone: through a parent row. */
  parent: Link | null;
  kind: 'personal' | 'shared';
};
export type View = { name: string; invoker: boolean };
export type Fn = { oid: number; name: string; signature: string; args: { name: string; type: string }[]; definer: boolean };
export type Schema = { tables: Table[]; views: View[]; functions: Fn[] };

export const q = (name: string) => (/^[a-z_][a-z0-9_]*$/.test(name) && !RESERVED.has(name) ? name : `"${name.replaceAll('"', '""')}"`);
const RESERVED = new Set(['user', 'order', 'group', 'table', 'select', 'where', 'from', 'to', 'in', 'limit', 'default', 'check', 'references', 'all', 'and', 'or', 'not', 'desc', 'asc', 'end', 'case', 'when', 'then', 'else', 'primary', 'unique', 'grant', 'column', 'constraint', 'create', 'offset', 'on', 'only', 'using', 'with', 'window', 'analyse', 'analyze', 'array', 'as', 'both', 'cast', 'collate', 'distinct', 'do', 'except', 'false', 'true', 'fetch', 'for', 'foreign', 'having', 'initially', 'intersect', 'into', 'lateral', 'leading', 'null', 'placing', 'returning', 'some', 'symmetric', 'trailing', 'union', 'variadic']);
export const lit = (v: unknown) => (v === null || v === undefined ? 'null' : `'${(typeof v === 'object' ? JSON.stringify(v) : String(v)).replaceAll("'", "''")}'`);

const PERSON = /^(owner|user|author|creator|sender|recipient|receiver|patient|customer|member|client|student|doctor|driver|host|guest|buyer|seller|profile|account|assignee|friend|follower)_?id$|^(created|uploaded|posted|written|requested)_by$/;

export async function inspect(db: PGlite): Promise<Schema> {
  const rows = async <T>(sql: string) => (await db.query<T>(sql)).rows;
  const cols = await rows<any>(`
    select c.relname t, a.attname name, format_type(a.atttypid, a.atttypmod) type, ty.typtype kind, a.attnotnull not_null, a.atthasdef has_default, a.attidentity = 'a' always, a.attgenerated <> '' generated, a.attidentity <> '' identity,
      pg_get_expr(d.adbin, d.adrelid) dflt, coalesce((select array_agg(enumlabel::text order by enumsortorder) from pg_enum e where e.enumtypid = a.atttypid), '{}') choices
    from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public' join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    join pg_type ty on ty.oid = a.atttypid left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
    where c.relkind in ('r', 'p') and not c.relispartition order by c.oid, a.attnum`);
  const cons = await rows<any>(`
    select c.relname t, k.contype kind, (select array_agg(attname::text order by o) from unnest(k.conkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n) cols,
      fn.nspname || '.' || f.relname ref, (select array_agg(attname::text order by o) from unnest(k.confkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.n) refs, pg_get_constraintdef(k.oid) def
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public' left join pg_class f on f.oid = k.confrelid left join pg_namespace fn on fn.oid = f.relnamespace
    where k.contype in ('p', 'f', 'c')`);
  const pols = await rows<any>(`select tablename t, policyname name, cmd, roles::text[] roles, permissive = 'PERMISSIVE' permissive, qual "using", with_check "check" from pg_policies where schemaname = 'public' order by policyname`);
  const rls = await rows<any>(`select relname t, relrowsecurity rls from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`);

  const tables: Table[] = [];
  for (const name of new Set(cols.map((c) => c.t as string))) {
    const mine = cons.filter((k) => k.t === name);
    const columns: Column[] = cols.filter((c) => c.t === name).map((c) => ({
      name: c.name, type: c.type, kind: c.kind, notNull: c.not_null, hasDefault: c.has_default || c.identity, always: c.always, generated: c.generated,
      choices: c.choices.length ? c.choices : allowed(mine.filter((k) => k.kind === 'c').map((k) => k.def), c.name), defaultsToUser: /auth\.uid\(\)/.test(c.dflt ?? ''),
    }));
    const links = mine.filter((k) => k.kind === 'f');
    const policies: Policy[] = pols.filter((p) => p.t === name).map(({ t: _t, ...p }) => p);
    const named = policies.flatMap((p) => [p.using, p.check]).flatMap((e) => peopleIn(e ?? '', name));
    const people = columns.filter((c) => /^(text|character varying|citext)/.test(c.type) && (c.defaultsToUser || named.includes(c.name) || PERSON.test(c.name) || links.some((l) => l.ref === 'auth.user' && l.cols.includes(c.name)))).map((c) => c.name);
    const strong = (c: string) => (columns.find((x) => x.name === c)!.defaultsToUser ? 0 : named.includes(c) ? 1 : 2);
    people.sort((a, b) => strong(a) - strong(b));
    tables.push({ name, columns, pk: mine.find((k) => k.kind === 'p')?.cols ?? [], links: links.filter((l) => l.ref.startsWith('public.')).map((l) => ({ cols: l.cols, table: l.ref.slice(7), refs: l.refs })), rls: rls.find((r) => r.t === name).rls, policies, people, parent: null, kind: people.length ? 'personal' : 'shared' });
  }
  // A row that hangs off a personal row is personal too.
  for (let again = true; again;) {
    again = false;
    for (const t of tables) if (t.kind === 'shared') {
      const up = t.links.find((l) => l.table !== t.name && tables.find((x) => x.name === l.table)?.kind === 'personal');
      if (up) { t.parent = up; t.kind = 'personal'; again = true; }
    }
  }
  const views = await rows<View>(`select c.relname name, coalesce((select lower(split_part(o, '=', 2)) in ('true', 'on', '1') from unnest(c.reloptions) o where o like 'security_invoker=%'), false) invoker from pg_class c where relnamespace = 'public'::regnamespace and relkind = 'v' order by 1`);
  const fns = await rows<any>(`
    select p.oid::int oid, p.proname name, p.oid::regprocedure::text signature, p.prosecdef definer, coalesce(p.proargnames::text[], '{}') names, (select coalesce(array_agg(format_type(t, null) order by o), '{}') from unnest(p.proargtypes) with ordinality u(t, o)) types
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype) and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 2`);
  return { tables, views, functions: fns.map((f) => ({ oid: f.oid, name: f.name, signature: f.signature.startsWith('public.') ? f.signature : `public.${f.signature}`, definer: f.definer, args: f.types.map((type: string, i: number) => ({ type, name: f.names[i] ?? '' })) })) };
}

/** Values a check constraint allows: status in ('draft', 'sent'). */
function allowed(defs: string[], col: string): string[] {
  for (const d of defs) if (new RegExp(`\\(\\(?"?${col}"?\\)?(::text)? = ANY`).test(d)) return [...d.matchAll(/'((?:[^']|'')*)'::/g)].map((m) => m[1].replaceAll("''", "'"));
  return [];
}
/** Columns a policy compares with the caller's id. */
function peopleIn(expr: string, table: string): string[] {
  const out: string[] = [], id = String.raw`(?:"?(\w+)"?\.)?"?(\w+)"?`, me = String.raw`(?:\(\s*SELECT\s+)?auth\.uid\(\)(?:\s+AS\s+\w+\))?`;
  for (const re of [new RegExp(`${me}\\s*=\\s*${id}`, 'gi'), new RegExp(`${id}\\s*=\\s*${me}`, 'gi')]) for (const m of expr.matchAll(re)) if (!m[1] || m[1] === table) out.push(m[2]);
  return out;
}
