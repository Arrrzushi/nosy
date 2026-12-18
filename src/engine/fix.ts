import type { Finding, House } from './attack.ts';
import { q, type Policy, type Table } from './inspect.ts';

export type Repair = { finding: string; sql: string; /** What the fix takes away, if anything. */ cost?: string; /** How many fixes were tried before this one. */ tried: number };
const ME = '(select auth.uid())';
const name = (t: Table) => `public.${q(t.name)}`;

/** The sentence "this row is mine" as SQL, through a parent row if need be. */
function mine(h: House, t: Table, reading: boolean): string {
  if (t.people.length) return reading && t.people.length > 1 ? `${ME} in (${t.people.map(q).join(', ')})` : `${ME} = ${q(t.people[0])}`;
  const up = t.parent!, parent = h.schema.tables.find((x) => x.name === up.table)!, inner = mine(h, parent, reading).replace(/(= |in \(|, )("?[a-z_]\w*"?)(?=[,)]|$)/g, (_m, a, b) => `${a}p.${b}`);
  return `exists (select 1 from ${name(parent)} p where ${up.refs.map((r, i) => `p.${q(r)} = ${q(t.name)}.${q(up.cols[i])}`).join(' and ')} and ${inner})`;
}
const VERB = { SELECT: 'read', INSERT: 'add', UPDATE: 'change', DELETE: 'delete', ALL: 'use' } as const;
function policy(h: House, t: Table, cmd: Policy['cmd'], rule?: string): string {
  const read = rule ?? mine(h, t, true), write = rule ?? mine(h, t, false);
  const body = cmd === 'INSERT' ? `with check (${write})` : cmd === 'SELECT' ? `using (${read})` : cmd === 'DELETE' ? `using (${write})` : `using (${write}) with check (${write})`;
  return `create policy "only owners ${VERB[cmd]} ${t.name}" on ${name(t)} for ${cmd.toLowerCase()} to authenticated\n  ${body};`;
}
const drop = (t: Table, p: Policy) => `drop policy "${p.name.replaceAll('"', '""')}" on ${name(t)};`;

/** Fixes worth trying for a finding, smallest first. The last one always works but may take something away. */
async function ideas(h: House, f: Finding): Promise<{ sql: string[]; cost?: string }[]> {
  if (f.kind === 'view') return [{ sql: [`alter view public.${q(f.target)} set (security_invoker = true);`] }, { sql: [`revoke select on public.${q(f.target)} from anon, authenticated;`], cost: `Signed-in people can't open ${f.target} any more. Read it from your server instead.` }];
  if (f.kind === 'function') return [{ sql: [`alter function ${f.target} security invoker;`] }, { sql: [`revoke execute on function ${f.target} from public, anon, authenticated;`], cost: `${f.target.slice(7)} can't be called from the browser any more. Call it from your server, which can check who is asking.` }];
  const t = h.schema.tables.find((x) => x.name === f.target)!, anon = f.who.includes('anon');
  if (f.kind === 'litter') return [{ sql: [`revoke ${f.ops!.join(', ')} on ${name(t)} from anon, authenticated;`], cost: `Nobody can edit ${t.name} from the browser. Edit it from your server or a migration.` }];
  if (f.kind === 'power') {
    const sql: string[] = [];
    for (const op of ['update', 'insert'] as const) {
      const now = h.columns('member', op, t); if (!now.some((c) => c.name === f.column)) continue;
      const keep = now.filter((c) => c.name !== f.column && !c.always && !c.generated && !(t.pk.includes(c.name) && op === 'update')).map((c) => q(c.name));
      sql.push(`revoke ${op} on ${name(t)} from anon, authenticated;`); if (keep.length) sql.push(`grant ${op} (${keep.join(', ')}) on ${name(t)} to authenticated;`);
    }
    return [{ sql }];
  }
  if (f.kind === 'join') {
    const bad = t.policies.filter((p) => p.permissive && (p.cmd === 'INSERT' || p.cmd === 'ALL'));
    const doors = t.links.map((l) => ({ l, up: h.schema.tables.find((x) => x.name === l.table)! })).filter(({ up }) => up.people.length);
    const rule = [`${ME} = ${q(t.people[0])}`, ...doors.map(({ l, up }) => `exists (select 1 from ${name(up)} p where ${l.refs.map((r, i) => `p.${q(r)} = ${q(t.name)}.${q(l.cols[i])}`).join(' and ')} and p.${q(up.people[0])} = ${ME})`)].join('\n    and ');
    const off = bad.map((p) => drop(t, p)), rest = bad.some((p) => p.cmd === 'ALL') ? (['SELECT', 'UPDATE', 'DELETE'] as const).map((c) => policy(h, t, c)) : [], rlsOn = t.rls ? [] : on(h, t);
    return [...(doors.length ? [{ sql: [...rlsOn, ...off, ...rest, `create policy "only the group's owner adds people" on ${name(t)} for insert to authenticated\n  with check (${rule});`] }] : []), { sql: [...rlsOn, ...off, ...rest, `revoke insert on ${name(t)} from anon, authenticated;`], cost: `People can't join through the browser. Add them from your server after an invitation.` }];
  }
  const cmd = { read: 'SELECT', change: 'UPDATE', remove: 'DELETE', forge: f.ops?.[0] === 'update' ? 'UPDATE' : 'INSERT' }[f.kind] as Policy['cmd'];
  const op = cmd.toLowerCase(), shut = anon ? [`revoke ${op} on ${name(t)} from anon;`] : [], last = { sql: [`revoke ${op} on ${name(t)} from anon, authenticated;`], cost: `Nobody can ${f.kind === 'forge' ? 'add to' : f.kind} ${t.name} from the browser now. Do it from your server.` };
  if (!t.rls) return [{ sql: [...on(h, t), ...shut] }, last];
  const bad = t.policies.filter((p) => p.permissive && (p.cmd === cmd || p.cmd === 'ALL'));
  const guilty: Policy[] = [];
  for (const p of bad) if (await h.sandbox(async () => { await h.db.exec(drop(t, p)); return !(await h.again(f)); })) guilty.push(p);
  const swap = (list: Policy[]) => [...list.map((p) => drop(t, p)), policy(h, t, list.some((p) => p.cmd === 'ALL') ? 'ALL' : cmd), ...shut];
  return [...guilty.slice(0, 1).flatMap((p) => [{ sql: [drop(t, p), ...shut] }, { sql: swap([p]) }]), { sql: swap(bad) }, last];
}
/** Switches row security on, with one rule for each thing signed-in people were allowed to do. */
function on(h: House, t: Table): string[] {
  const may = { SELECT: h.columns('member', 'select', t).length, INSERT: h.columns('member', 'insert', t).length, UPDATE: h.columns('member', 'update', t).length, DELETE: h.mayDelete('member', t) };
  return [...t.policies.map((p) => drop(t, p)), `alter table ${name(t)} enable row level security;`, ...(Object.keys(may) as (keyof typeof may)[]).filter((c) => may[c]).map((c) => policy(h, t, c))];
}

/** Tries fixes on the copy until one shuts the stranger out and leaves the owner's rights alone. Keeps it applied. */
export async function repair(h: House, f: Finding, rights: Set<string>): Promise<Repair | null> {
  const own = (r: string) => r.endsWith(` ${f.target}`) || r.startsWith(`change ${f.target}.`);
  let tried = 0;
  for (const idea of await ideas(h, f)) {
    tried++;
    const sql = idea.sql.join('\n');
    const good = await h.sandbox(async () => {
      await h.db.exec(sql); await h.permissions();
      if (await h.again(f)) return false;
      const now = await h.rights();
      return [...rights].every((r) => now.has(r) || (idea.cost !== undefined && own(r)));
    });
    await h.permissions();
    if (good) { await h.db.exec(sql); await h.permissions(); return { finding: f.id, sql, cost: idea.cost, tried }; }
  }
  return null;
}
