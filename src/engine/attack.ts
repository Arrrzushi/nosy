import type { PGlite } from '@electric-sql/pglite';
import { lit, q, type Column, type Schema, type Table } from './inspect.ts';
import { insertSql, PEOPLE, POWER, rowFor, STRANGER, VICTIMS, value } from './people.ts';

export type Who = 'anon' | 'member';
export type Kind = 'read' | 'view' | 'function' | 'join' | 'power' | 'change' | 'remove' | 'forge' | 'litter';
/** One private row, named by its table and the person it belongs to. */
export type Spot = { table: string; person: number };
export type Finding = {
  id: string; kind: Kind; target: string; who: Who[];
  seen: Spot[]; changed: Spot[];
  /** The exact statement that worked, so anyone can repeat it. */
  sql: string; column?: string; ops?: string[];
};
type Row = Record<string, unknown>;
const ROLE = { anon: 'anon', member: 'authenticated' } as const;
const spot = (s: Spot) => `${s.table}/${s.person}`;
const unique = (list: Spot[]) => [...new Map(list.map((s) => [spot(s), s])).values()];

/** A database full of made-up people that can be attacked again and again: every try is rolled back. */
export class House {
  db: PGlite; schema: Schema; tries = 0;
  private depth = 0;
  private before = new Map<string, { key: string; row: Row; person: number }[]>();
  private words = new Map<string, Spot[]>();
  private can = new Map<string, boolean>();

  constructor(db: PGlite, schema: Schema) { this.db = db; this.schema = schema; }
  async ready() {
    for (const t of this.schema.tables) this.before.set(t.name, (await this.all(t)).map((row, i) => ({ row, key: key(t, row), person: t.kind === 'personal' ? this.ownerOf(t, row) : i })));
    const owners = new Map<string, Set<number>>();
    for (const t of this.schema.tables) if (t.kind === 'personal') for (const { row, person } of this.before.get(t.name)!) for (const w of wordsIn(t, row)) {
      owners.set(w, (owners.get(w) ?? new Set()).add(person)); this.words.set(w, [...(this.words.get(w) ?? []), { table: t.name, person }]);
    }
    for (const [w, who] of owners) if (who.size > 1) this.words.delete(w);
    await this.permissions();
    return this;
  }
  /** Reads the grants again. Needed after a fix changes them. */
  async permissions() {
    this.can.clear();
    for (const role of Object.values(ROLE)) {
      for (const t of this.schema.tables) for (const c of t.columns) for (const op of ['select', 'insert', 'update'])
        this.can.set(`${role} ${op} ${t.name}.${c.name}`, await this.yes(`has_column_privilege('${role}', ${lit(`public.${q(t.name)}`)}, ${lit(c.name)}, '${op}')`));
      for (const t of this.schema.tables) this.can.set(`${role} delete ${t.name}`, await this.yes(`has_table_privilege('${role}', ${lit(`public.${q(t.name)}`)}, 'delete')`));
      for (const v of this.schema.views) this.can.set(`${role} view ${v.name}`, await this.yes(`has_table_privilege('${role}', ${lit(`public.${q(v.name)}`)}, 'select')`));
      for (const f of this.schema.functions) this.can.set(`${role} call ${f.oid}`, await this.yes(`has_function_privilege('${role}', ${f.oid}::oid, 'execute')`));
    }
  }
  private async yes(expr: string) { return (await this.db.query<{ ok: boolean }>(`select ${expr} ok`)).rows[0].ok; }
  columns(who: Who, op: 'select' | 'insert' | 'update', t: Table) { return t.columns.filter((c) => this.can.get(`${ROLE[who]} ${op} ${t.name}.${c.name}`)); }
  mayDelete(who: Who, t: Table) { return this.can.get(`${ROLE[who]} delete ${t.name}`)!; }
  rows(t: string) { return this.before.get(t)!; }
  private async all(t: Table) { return (await this.db.query<{ r: Row }>(`select to_jsonb(x) r from public.${q(t.name)} x${t.pk.length ? ` order by ${t.pk.map(q).join(', ')}` : ''}`)).rows.map((x) => x.r); }

  private ownerOf(t: Table, row: Row): number {
    if (t.people.length) return PEOPLE.findIndex((p) => p.id === row[t.people[0]]);
    const up = t.parent!, parent = this.schema.tables.find((x) => x.name === up.table)!;
    for (let i = 0; i < PEOPLE.length; i++) { const r = rowFor(this.schema, parent, i); if (up.cols.every((c, k) => String(row[c]) === String(r[up.refs[k]]))) return i; }
    return -1;
  }

  /** Runs something and undoes it. Returns null when Postgres refused. */
  async sandbox<T>(fn: () => Promise<T>): Promise<T | null> {
    const top = this.depth === 0, name = `s${this.depth}`;
    await this.db.exec(top ? 'begin' : `savepoint ${name}`); this.depth++;
    try { return await fn(); } catch { return null; }
    finally { this.depth--; await this.db.exec(top ? 'rollback' : `rollback to savepoint ${name}; release savepoint ${name}`); }
  }
  /** Keeps what worked, so a later step in the same sandbox can build on it. */
  private async step(fn: () => Promise<unknown>): Promise<boolean> {
    await this.db.exec('savepoint step');
    try { await fn(); await this.db.exec('release savepoint step'); return true; } catch { await this.db.exec('rollback to savepoint step; release savepoint step'); return false; }
  }
  private async as<T>(who: Who, i: number, sql: string): Promise<T[]> {
    const p = PEOPLE[i], claims = who === 'anon' ? { role: 'anon' } : { sub: p.id, email: p.email, email_verified: true, name: p.name, role: 'authenticated' };
    this.tries += i === STRANGER ? 1 : 0;
    await this.db.exec(`set local role ${ROLE[who]}; select set_config('request.jwt.claims', ${lit(claims)}, true)`);
    const { rows } = await this.db.query<T>(sql);
    await this.db.exec('reset role');
    return rows;
  }

  private selectFrom(who: Who, t: Table) { const cols = this.columns(who, 'select', t); return cols.length ? `select ${cols.length === t.columns.length ? '*' : cols.map((c) => q(c.name)).join(', ')} from public.${q(t.name)}` : null; }
  /** Whose rows of a table can this caller read? */
  private async sees(who: Who, i: number, t: Table): Promise<number[]> {
    const sql = this.selectFrom(who, t); if (!sql) { this.tries += i === STRANGER ? 1 : 0; return []; }
    const cols = this.columns(who, 'select', t).map((c) => c.name), part = (r: Row) => JSON.stringify(cols.map((c) => r[c]));
    const got = (await this.sandbox(() => this.as<{ r: Row }>(who, i, `select to_jsonb(x) r from (${sql}) x`))) ?? [];
    const left = this.rows(t.name).map((b) => ({ person: b.person, k: part(b.row) })), out: number[] = [];
    for (const { r } of got) { const at = left.findIndex((b) => b.k === part(r)); if (at >= 0) out.push(left.splice(at, 1)[0].person); }
    return out;
  }
  private async everythingSeen(who: Who, i: number) {
    const out: Spot[] = [];
    for (const t of this.schema.tables) if (t.kind === 'personal') for (const person of await this.sees(who, i, t)) if (person !== i && person >= 0) out.push({ table: t.name, person });
    return out;
  }
  /** Whose rows were changed or removed? */
  private async touched(t: Table): Promise<number[]> {
    const now = new Map((await this.all(t)).map((r) => [key(t, r), JSON.stringify(r)]));
    return this.rows(t.name).filter((b) => now.get(b.key) !== JSON.stringify(b.row)).map((b) => b.person);
  }
  /** Private things in a result, matched by the words only one person's rows contain. */
  private recognise(out: unknown[], me: number, given: string[] = []): Spot[] {
    const found: Spot[] = [];
    for (const r of out) {
      const text: string[] = []; strings(r, text);
      for (let left = text.filter((w) => this.words.has(w) && !given.includes(w)); left.length;) {
        const score = new Map<string, number>(); for (const w of left) for (const s of this.words.get(w)!) score.set(spot(s), (score.get(spot(s)) ?? 0) + 1);
        const [best] = [...score].sort((a, b) => b[1] - a[1])[0], [table, person] = best.split('/');
        if (Number(person) !== me) found.push({ table, person: Number(person) });
        left = left.filter((w) => !this.words.get(w)!.some((s) => spot(s) === best));
      }
    }
    return unique(found);
  }

  // ---- The ways in -------------------------------------------------------

  async read(t: Table): Promise<Finding | null> {
    const f = blank('read', t.name);
    for (const who of ['member', 'anon'] as Who[]) {
      const seen = (await this.sees(who, STRANGER, t)).filter((p) => p >= 0 && p !== STRANGER);
      if (seen.length) { f.who.push(who); f.seen.push(...seen.map((person) => ({ table: t.name, person }))); f.sql ||= this.selectFrom(who, t)!; }
    }
    return done(f);
  }
  async view(name: string): Promise<Finding | null> {
    const f = blank('view', name);
    for (const who of ['member', 'anon'] as Who[]) {
      if (!this.can.get(`${ROLE[who]} view ${name}`)) { this.tries++; continue; }
      const sql = `select * from public.${q(name)}`, seen = this.recognise((await this.sandbox(() => this.as(who, STRANGER, `select to_jsonb(x) r from (${sql}) x`))) ?? [], who === 'anon' ? -1 : STRANGER).filter((s) => s.person !== STRANGER);
      if (seen.length) { f.who.push(who); f.seen.push(...seen); f.sql = sql; }
    }
    return done(f);
  }
  private call(fn: Schema['functions'][number], i: number) {
    const given: string[] = [], args = fn.args.map((a) => {
      const n = a.name.toLowerCase().replace(/^(p|in|arg)_/, '');
      let v: unknown = '';
      if (/mail/.test(n)) v = PEOPLE[i].email; else if (/bool/.test(a.type)) v = true; else if (/int|numeric/.test(a.type)) v = i + 1;
      // A random uuid can't be guessed, so a stranger doesn't get one for free.
      else if (a.type === 'uuid') v = '00000000-0000-4000-8000-000000000000';
      else if (/phone/.test(n)) v = `555 01${41 + i * 7}`; else if (/user|owner|uid|patient|customer|member|_id$|^id$/.test(n)) v = PEOPLE[i].id; else if (/name/.test(n)) v = PEOPLE[i].name;
      else if (/json/.test(a.type)) v = '{}'; else if (/date|time/.test(a.type)) v = '2026-12-01'; else if (/\[\]$/.test(a.type)) v = '{}';
      given.push(String(v)); return `${lit(v)}::${a.type}`;
    });
    return { sql: `select * from ${fn.signature.slice(0, fn.signature.indexOf('('))}(${args.join(', ')})`, given };
  }
  async function(fn: Schema['functions'][number]): Promise<Finding | null> {
    const f = blank('function', fn.signature);
    if (!fn.definer) { this.tries++; return null; }
    for (const who of ['member', 'anon'] as Who[]) {
      if (!this.can.get(`${ROLE[who]} call ${fn.oid}`)) { this.tries++; continue; }
      let hit = false;
      for (const v of VICTIMS.keys()) await this.sandbox(async () => {
        const { sql, given } = this.call(fn, v), rows = await this.as(who, STRANGER, `select to_jsonb(x) r from (${sql}) x`);
        const seen = this.recognise(rows, STRANGER, given), changed: Spot[] = [];
        for (const t of this.schema.tables) if (t.kind === 'personal') for (const person of await this.touched(t)) if (person !== STRANGER) changed.push({ table: t.name, person });
        if (seen.length || changed.length) { hit = true; f.seen.push(...seen); f.changed.push(...changed); f.sql ||= sql; }
      });
      if (hit) f.who.push(who);
    }
    return done(f);
  }
  async change(t: Table): Promise<Finding | null> {
    const f = blank('change', t.name);
    for (const who of ['member', 'anon'] as Who[]) {
      const cols = this.columns(who, 'update', t).filter((c) => !c.generated && !c.always && !t.pk.includes(c.name) && !t.links.some((l) => l.cols.includes(c.name)));
      cols.sort((a, b) => rank(a, t) - rank(b, t)); if (!cols.length) this.tries++;
      for (const c of cols.slice(0, 5)) {
        const sql = `update public.${q(t.name)} set ${q(c.name)} = ${lit(t.people.includes(c.name) ? PEOPLE[STRANGER].id : other(c, t))}`;
        const hit = (await this.sandbox(async () => { await this.as(who, STRANGER, sql); return this.touched(t); }))?.filter((p) => p !== STRANGER && p >= 0) ?? [];
        if (hit.length) { f.who.push(who); f.changed.push(...hit.map((person) => ({ table: t.name, person }))); f.sql ||= sql; f.column ??= c.name; break; }
      }
    }
    return done(f);
  }
  async remove(t: Table): Promise<Finding | null> {
    const f = blank('remove', t.name), sql = `delete from public.${q(t.name)}`;
    for (const who of ['member', 'anon'] as Who[]) {
      if (!this.mayDelete(who, t)) { this.tries++; continue; }
      const hit = (await this.sandbox(async () => { await this.db.exec('set local session_replication_role = replica'); await this.as(who, STRANGER, sql); return this.touched(t); }))?.filter((p) => p !== STRANGER && p >= 0) ?? [];
      if (hit.length) { f.who.push(who); f.changed.push(...hit.map((person) => ({ table: t.name, person }))); f.sql = sql; }
    }
    return done(f);
  }
  private fresh(who: Who, t: Table, i: number, salt: number) {
    const row = rowFor(this.schema, t, i, salt), may = new Set(this.columns(who, 'insert', t).map((c) => c.name));
    for (const c of t.columns) if (!may.has(c.name) || c.always || (t.pk.includes(c.name) && c.hasDefault && !t.people.includes(c.name))) delete row[c.name];
    return may.size ? row : null;
  }
  private holds(t: Table, i: number) { return t.pk.length > 0 && t.pk.every((c) => t.people.includes(c) || t.links.some((l) => l.cols.includes(c))) ? `delete from public.${q(t.name)} where ${q(t.people[0] ?? t.pk[0])} = ${lit(rowFor(this.schema, t, i)[t.people[0] ?? t.pk[0]])}` : null; }
  async forge(t: Table): Promise<Finding | null> {
    const f = blank('forge', t.name);
    for (const who of ['member', 'anon'] as Who[]) {
      let hit = false;
      for (const v of VICTIMS.keys()) {
        const row = this.fresh(who, t, v, 1), mark = t.people[0] ?? t.parent!.cols[0]; if (!row || !(mark in row)) { this.tries++; break; }
        const sql = insertSql(t, row, false);
        const ok = await this.sandbox(async () => { const clear = this.holds(t, v); if (clear) await this.db.exec(`set local session_replication_role = replica; ${clear}; set local session_replication_role = origin`); await this.as(who, STRANGER, sql); return true; });
        if (ok) { hit = true; f.changed.push({ table: t.name, person: v }); f.sql ||= sql; } else break;
      }
      if (!hit && who === 'member' && t.people[0] && this.columns(who, 'update', t).some((c) => c.name === t.people[0]) && !t.pk.includes(t.people[0])) {
        const sql = `update public.${q(t.name)} set ${q(t.people[0])} = ${lit(PEOPLE[0].id)}`;
        const gave = await this.sandbox(async () => { await this.as(who, STRANGER, sql); return (await this.touched(t)).includes(STRANGER); });
        if (gave) { hit = true; f.changed.push({ table: t.name, person: 0 }); f.sql ||= sql; f.ops = ['update']; }
      }
      if (hit) f.who.push(who);
    }
    return done(f);
  }
  async litter(t: Table): Promise<Finding | null> {
    const f = blank('litter', t.name); f.ops = [];
    for (const who of ['member', 'anon'] as Who[]) {
      const row = this.fresh(who, t, STRANGER, 1), col = this.columns(who, 'update', t).filter((c) => !c.generated && !c.always && !t.pk.includes(c.name)).sort((a, b) => rank(a, t) - rank(b, t))[0];
      const ways: [string, string | null][] = [['update', col ? `update public.${q(t.name)} set ${q(col.name)} = ${lit(other(col, t))}` : null], ['delete', this.mayDelete(who, t) ? `delete from public.${q(t.name)}` : null], ['insert', row && Object.keys(row).length ? insertSql(t, row, false) : null]];
      for (const [op, sql] of ways) {
        if (!sql) { this.tries++; continue; }
        const ok = await this.sandbox(async () => { if (op === 'delete') await this.db.exec('set local session_replication_role = replica'); await this.as(who, STRANGER, sql); return op === 'insert' || (await this.touched(t)).length > 0; });
        if (ok) { if (!f.who.includes(who)) f.who.push(who); if (!f.ops.includes(op)) f.ops.push(op); f.sql ||= sql; }
      }
    }
    return f.who.length ? f : null;
  }
  /** Can the stranger give themselves a better role, plan or balance? */
  async power(t: Table, base: Spot[]): Promise<Finding | null> {
    if (!t.people.length) return null;
    const known = new Set(base.map(spot)), me = `${q(t.people[0])} = ${lit(PEOPLE[STRANGER].id)}`;
    for (const c of t.columns.filter((x) => POWER.test(x.name))) {
      const want = c.choices.find((x) => /admin|owner|super|root/i.test(x)) ?? (c.choices.length ? c.choices.at(-1) : c.type === 'boolean' ? true : /int|numeric|double|real/.test(c.type) ? 1_000_000 : 'admin');
      const row = this.fresh('member', t, STRANGER, 1), ways: [string, string | null, string | null][] = [
        ['update', this.columns('member', 'update', t).includes(c) ? `update public.${q(t.name)} set ${q(c.name)} = ${lit(want)}${this.columns('member', 'select', t).some((x) => x.name === t.people[0]) ? ` where ${me}` : ''}` : null, null],
        ['insert', row && c.name in row ? insertSql(t, { ...row, [c.name]: want }, false) : null, `delete from public.${q(t.name)} where ${me}`],
      ];
      const f = blank('power', t.name); f.column = c.name; f.ops = [];
      for (const [op, sql, first] of ways) {
        if (!sql) { this.tries++; continue; }
        await this.sandbox(async () => {
          if (first) await this.db.exec(`set local session_replication_role = replica; ${first}; set local session_replication_role = origin`);
          await this.as('member', STRANGER, sql);
          const got = (await this.db.query<{ v: unknown }>(`select ${q(c.name)} v from public.${q(t.name)} where ${me}`)).rows[0]?.v;
          if (String(got) !== String(want)) return;
          f.ops!.push(op); f.sql ||= sql; f.who = ['member'];
          f.seen.push(...(await this.everythingSeen('member', STRANGER)).filter((s) => !known.has(spot(s))));
        });
      }
      if (f.who.length) { f.seen = unique(f.seen); return f; }
    }
    return null;
  }
  /** Can the stranger add themselves to someone else's group, and what does that open? */
  async join(t: Table, base: Spot[]): Promise<Finding | null> {
    if (!t.people.length || !t.links.length) return null;
    const f = blank('join', t.name), known = new Set(base.map(spot)), mine = this.fresh('member', t, STRANGER, 1);
    if (!mine) { this.tries++; return null; }
    await this.sandbox(async () => {
      let first = '';
      for (const v of VICTIMS.keys()) {
        const theirs = rowFor(this.schema, t, v, 1), row = { ...mine };
        for (const l of t.links) for (const c of l.cols) if (c in row) row[c] = theirs[c];
        const sql = insertSql(t, row, false); if (await this.step(() => this.as('member', STRANGER, sql))) first ||= sql;
      }
      if (!first) return;
      const seen = (await this.everythingSeen('member', STRANGER)).filter((s) => !known.has(spot(s)) && s.table !== t.name);
      if (seen.length) { f.who = ['member']; f.sql = first; f.seen = unique(seen); }
    });
    return f.who.length ? f : null;
  }

  /** Every way in, in the order Nosy tries them. `fine` holds things the owner says are meant to be public. */
  async search(fine: string[] = []): Promise<Finding[]> {
    this.tries = 0;
    const out: Finding[] = [], add = (f: Finding | null) => { if (f) out.push(f); }, own = this.schema.tables.filter((t) => t.kind === 'personal');
    const base = await this.everythingSeen('member', STRANGER);
    for (const t of own) if (!fine.includes(t.name)) add(await this.read(t));
    for (const v of this.schema.views) if (!v.invoker && !fine.includes(v.name)) add(await this.view(v.name));
    for (const f of this.schema.functions) if (!fine.includes(f.signature)) add(await this.function(f));
    for (const t of own) add(await this.join(t, base));
    for (const t of own) add(await this.power(t, base));
    for (const t of own) { add(await this.change(t)); add(await this.remove(t)); if (!out.some((f) => f.kind === 'join' && f.target === t.name)) add(await this.forge(t)); }
    for (const t of this.schema.tables) if (t.kind === 'shared') add(await this.litter(t));
    return out;
  }
  /** Tries one finding again. */
  async again(f: Finding): Promise<boolean> {
    const t = this.schema.tables.find((x) => x.name === f.target)!, fn = this.schema.functions.find((x) => x.signature === f.target)!;
    const base = f.kind === 'join' || f.kind === 'power' ? await this.everythingSeen('member', STRANGER) : [];
    const r = f.kind === 'view' ? this.view(f.target) : f.kind === 'function' ? this.function(fn) : f.kind === 'join' ? this.join(t, base) : f.kind === 'power' ? this.power(t, base) : f.kind === 'read' ? this.read(t) : f.kind === 'change' ? this.change(t) : f.kind === 'remove' ? this.remove(t) : f.kind === 'forge' ? this.forge(t) : this.litter(t);
    return (await r) !== null;
  }

  /** What the rightful owner can do with their own things. A fix that breaks this is a bad fix. */
  async rights(): Promise<Set<string>> {
    const out = new Set<string>(), me = 0, kept = this.tries;
    for (const t of this.schema.tables) {
      if (t.kind === 'shared') { if ((await this.sees('anon', me, t)).length) out.add(`anyone reads ${t.name}`); if ((await this.sees('member', me, t)).length) out.add(`members read ${t.name}`); continue; }
      if ((await this.sees('member', me, t)).includes(me)) out.add(`read ${t.name}`);
      for (const p of t.people.slice(1)) { const from = this.rows(t.name).find((b) => b.row[p] === PEOPLE[me].id)?.person; if (from !== undefined && from !== me && (await this.sees('member', me, t)).includes(from)) out.add(`read ${t.name} as ${p}`); }
      for (const c of this.columns('member', 'update', t)) if (!c.generated && !c.always && !POWER.test(c.name) && !t.pk.includes(c.name) && !t.people.includes(c.name) && !t.links.some((l) => l.cols.includes(c.name)))
        if ((await this.sandbox(async () => { await this.as('member', me, `update public.${q(t.name)} set ${q(c.name)} = ${lit(other(c, t))}`); return this.touched(t); }))?.includes(me)) out.add(`change ${t.name}.${c.name}`);
      if (this.mayDelete('member', t) && (await this.sandbox(async () => { await this.as('member', me, `delete from public.${q(t.name)}`); return this.touched(t); }))?.includes(me)) out.add(`remove ${t.name}`);
      const row = this.fresh('member', t, me, 2);
      if (row) { for (const c of Object.keys(row)) if (POWER.test(c) && t.columns.find((x) => x.name === c)!.hasDefault) delete row[c]; if (await this.sandbox(async () => { const clear = this.holds(t, me); if (clear) await this.db.exec(`set local session_replication_role = replica; ${clear}; set local session_replication_role = origin`); await this.as('member', me, insertSql(t, row, false)); return true; })) out.add(`add ${t.name}`); }
    }
    for (const v of this.schema.views) if (this.can.get(`authenticated view ${v.name}`) && this.recognise((await this.sandbox(() => this.as('member', me, `select to_jsonb(x) r from public.${q(v.name)} x`))) ?? [], -1).some((s) => s.person === me)) out.add(`read ${v.name}`);
    for (const f of this.schema.functions) if (this.can.get(`authenticated call ${f.oid}`)) { const { sql, given } = this.call(f, me); if (this.recognise((await this.sandbox(() => this.as('member', me, `select to_jsonb(x) r from (${sql}) x`))) ?? [], -1, given).some((s) => s.person === me)) out.add(`call ${f.signature}`); }
    this.tries = kept;
    return out;
  }
}

const blank = (kind: Kind, target: string): Finding => ({ id: `${kind}:${target}`, kind, target, who: [], seen: [], changed: [], sql: '' });
const done = (f: Finding): Finding | null => (f.who.length ? { ...f, seen: unique(f.seen), changed: unique(f.changed) } : null);
const key = (t: Table, r: Row) => JSON.stringify(t.pk.length ? t.pk.map((c) => r[c]) : r);
/** Plain words first: changing a note is easier to picture than changing a number. */
const rank = (c: Column, t: Table) => (t.people.includes(c.name) ? 9 : c.name === 'paid' || c.type === 'boolean' ? 0 : POWER.test(c.name) ? 8 : /^(text|character)/.test(c.type) && !c.choices.length ? 1 : c.choices.length ? 2 : 3);
function other(c: Column, t: Table): unknown {
  if (c.type === 'boolean') return true;
  if (c.choices.length) return c.choices.find((x) => x !== value(c, 0, t)) ?? c.choices[0];
  if (/^(text|character)/.test(c.type)) { const max = Number(/\((\d+)\)/.exec(c.type)?.[1] ?? 99); return 'Nosy was here'.slice(0, max); }
  if (/int|numeric|double|real/.test(c.type)) return 1;
  return value(c, STRANGER, t, 7);
}
function wordsIn(t: Table, row: Row): string[] {
  const out: string[] = [];
  for (const c of t.columns) if (!c.choices.length && !t.links.some((l) => l.cols.includes(c.name)) && !t.people.includes(c.name) && !/^(date|time)/.test(c.type)) strings(row[c.name], out);
  return [...new Set(out)];
}
function strings(v: unknown, out: string[]) { if (typeof v === 'string') { if (v.length > 4) out.push(v); } else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out); }
