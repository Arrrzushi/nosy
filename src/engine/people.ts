import type { PGlite } from '@electric-sql/pglite';
import { lit, q, type Column, type Schema, type Table } from './inspect.ts';

export type Person = { id: string; name: string; email: string };
/** Six made-up people who each get one row in every table, then the stranger, who has an account of their own. */
export const PEOPLE: Person[] = ['Asha Rao', 'Tomas Lind', 'Mei Tan', 'Kofi Mensah', 'Lena Fischer', 'Omar Haddad', 'Nosy Stranger'].map((name, i) => ({ id: `usr_${['k3v9', 'q8d2', 'm5x7', 'b1t4', 'z6h0', 'w2p8', 'nosy'][i]}${i}f7c`, name, email: `${name.toLowerCase().split(' ')[0]}@example.com` }));
export const STRANGER = PEOPLE.length - 1;
export const VICTIMS = PEOPLE.slice(0, STRANGER);

const pick = (list: string[]) => (i: number) => list[i % list.length];
const BANK: [RegExp, (i: number) => unknown][] = [
  [/e?mail/, (i) => PEOPLE[i].email],
  [/famil|household|team|workspace|compan|org/, pick(['The Raos', 'Lind house', 'Tan family', 'The Mensahs', 'Fischer home', 'Haddad family', 'Nosy and co'])],
  [/phone|mobile|tel/, (i) => `555 01${41 + i * 7}`],
  [/addr|street|city|location/, pick(['14 Lake Road', '3 Mill Lane', '88 Hill Street', '7 Palm Court', '21 Station Way', '5 Olive Close', '1 Keyhole Row'])],
  [/message|chat|comment|repl/, pick(['Is it normal to feel this low?', 'Can my boss see this?', 'The rash has spread', 'I missed three doses', 'Please call after 6, not at home', 'It came back positive', 'Hello, just me'])],
  [/note|body|message|content|text|comment|descr|bio|summary|diary|entry/, pick(['I cannot sleep since the move', 'I lost my job on Monday', 'Please do not tell my husband', 'The lump is back', 'I started drinking again', 'We are trying for a baby', 'Just looking around'])],
  [/result|diagnos|condition|report|test/, pick(['Blood sugar is high', 'Thyroid is low', 'Pregnant, 9 weeks', 'HIV test negative', 'Liver needs a scan', 'Iron is very low', 'All fine'])],
  [/reason|subject|title|topic|purpose/, pick(['Panic attacks', 'Second opinion', 'Divorce stress', 'Chest pain', 'Back surgery', 'Fertility check', 'A look around'])],
  [/item|product|service|plan_name|label/, pick(['Therapy, 6 weeks', 'Scan', 'Night nurse', 'Heart check', 'Hip surgery', 'IVF, round two', 'Nothing much'])],
  [/secret|token|key|pass|card|iban|ssn|number/, (i) => `4000 11${22 + i} 90${31 + i} ${7001 + i * 13}`],
  [/url|link|image|avatar|photo|file/, (i) => `https://example.com/private/${PEOPLE[i].id}.jpg`],
  [/name/, (i) => PEOPLE[i].name],
];
/** Columns that say "everyone may see this". Nosy seeds them as private, so seeing the row is still a leak. */
const OPEN = /public|publish|visible|shared|listed|featured/;
export const POWER = /^(role|is_admin|admin|is_staff|staff|is_owner|plan|tier|subscription|credits?|balance|quota|is_verified|verified|permissions?|access_level|is_premium|premium|banned|is_banned)$/;

export const bigId = (i: number) => i + 1;
export const uuid = (i: number, salt = 0) => `5f3c${(i + 1).toString(16).padStart(4, '0')}-${(salt + 4096).toString(16).slice(-4)}-4a6b-9c1d-7e2f${(i * 7919 + salt * 31 + 65536).toString(16).padStart(8, '0').slice(-8)}`;

export function value(c: Column, i: number, t: Table, salt = 0): unknown {
  const type = c.type.replace(/\(.*\)/, '');
  if (c.type.endsWith('[]')) return '{}';
  if (c.choices.length) return c.choices.find((x) => /^(private|draft|hidden|patient|member|user|viewer|free|pending|active)$/i.test(x)) ?? c.choices[0];
  if (type === 'uuid') return uuid(i, salt);
  if (type === 'boolean') return false;
  if (/int|numeric|double|real/.test(type)) return t.pk.includes(c.name) ? bigId(i) : OPEN.test(c.name) ? 0 : [120, 340, 95, 610, 2400, 780, 10][i] ?? 10;
  if (/^timestamp/.test(type)) return `2026-12-${String(2 + i * 3).padStart(2, '0')}T09:30:00Z`;
  if (type === 'date') return `2026-11-${String(3 + i * 4).padStart(2, '0')}`;
  if (/^time/.test(type)) return '09:30';
  if (type === 'interval') return '30 minutes';
  if (/^json/.test(type)) return { note: BANK[5][1](i) };
  if (type === 'inet' || type === 'cidr') return `10.0.0.${i + 1}`;
  if (type === 'bytea') return '\\x00';
  if (/vector|geo|point/.test(type)) return null;
  const s = String(((/^(body|text|content|note)$/.test(c.name) || c.name === 'name' && t.people.length) && BANK.slice(0, 8).find(([re]) => re.test(t.name)) || BANK.find(([re]) => re.test(c.name)) || BANK.find(([re]) => re.test(t.name)) || [0, (n: number) => `${PEOPLE[n].name.split(' ')[0]}'s ${c.name.replaceAll('_', ' ')}`])[1](i));
  const max = Number(/\((\d+)\)/.exec(c.type)?.[1] ?? 0);
  return t.pk.includes(c.name) ? `${s}-${i}` : max ? s.slice(0, max) : s;
}

/** The row person i would have in a table. */
export function rowFor(schema: Schema, t: Table, i: number, salt = 0): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const c of t.columns) {
    if (c.generated) continue;
    const link = t.links.find((l) => l.cols.includes(c.name));
    if (t.people.includes(c.name)) row[c.name] = PEOPLE[t.people[0] === c.name || t.pk.length === 1 && t.pk[0] === c.name ? i : i === STRANGER ? STRANGER : (i + 1) % VICTIMS.length].id;
    else if (link && link.table === t.name) row[c.name] = null;
    else if (link) row[c.name] = rowFor(schema, schema.tables.find((x) => x.name === link.table)!, i)[link.refs[link.cols.indexOf(c.name)]];
    else row[c.name] = value(c, i, t, salt);
  }
  return row;
}

export const insertSql = (t: Table, row: Record<string, unknown>, all = true) => {
  const cols = Object.keys(row);
  return `insert into public.${q(t.name)} (${cols.map(q).join(', ')})${all ? ' overriding system value' : ''} values (${cols.map((c) => lit(row[c])).join(', ')})`;
};

/** Moves everyone in. Returns the tables Nosy could not fill, with the reason. */
export async function moveIn(db: PGlite, schema: Schema): Promise<{ table: string; why: string }[]> {
  const stuck: { table: string; why: string }[] = [];
  await db.exec(PEOPLE.map((p) => `insert into auth."user" (id, name, email) values (${lit(p.id)}, ${lit(p.name)}, ${lit(p.email)});`).join('\n'));
  // Triggers and foreign keys wait outside: the rows are built to match, whatever order the tables come in.
  await db.exec(`set session_replication_role = replica`);
  for (const t of schema.tables) {
    await db.exec(`delete from public.${q(t.name)}`);
    for (let i = 0; i < PEOPLE.length; i++) {
      const why = await settle(db, t, rowFor(schema, t, i), i);
      if (why) { stuck.push({ table: t.name, why }); break; }
    }
    for (const c of t.columns) if (c.hasDefault && t.pk.includes(c.name) && /int/.test(c.type)) await db.exec(`select setval(s, 100) from (select pg_get_serial_sequence('public.${q(t.name)}', ${lit(c.name)}) s) x where s is not null`);
  }
  await db.exec(`set session_replication_role = origin`);
  return stuck;
}

/** A check constraint may refuse a value. Try a few ordinary ones before giving up. */
async function settle(db: PGlite, t: Table, row: Record<string, unknown>, i: number): Promise<string | null> {
  let last = '';
  const tries: ((c: Column) => unknown)[] = [(c) => row[c.name], () => 1, () => 0, () => 5, () => 50, () => 'a', () => `word-${i}`, () => null];
  const attempt = async (r: Record<string, unknown>) => { try { await db.exec(insertSql(t, r)); return true; } catch (e) { last = (e as Error).message; return false; } };
  if (await attempt(row)) return null;
  const loose = t.columns.filter((c) => !c.generated && !t.people.includes(c.name) && !t.pk.includes(c.name) && !t.links.some((l) => l.cols.includes(c.name)));
  // When a change moves the complaint to another rule, the first rule is happy: keep it and go on.
  let now = row;
  const heard = new Set([last]);
  for (let round = 0, moved = true; moved && round < 6; round++) {
    moved = false; const complaint = last;
    search: for (const c of loose) for (const f of tries.slice(1)) {
      const next = { ...now, [c.name]: f(c) };
      if (await attempt(next)) return null;
      if (!heard.has(last) && /check constraint/.test(last)) { heard.add(last); now = next; moved = true; break search; }
      last = complaint;
    }
  }
  const bare = Object.fromEntries(Object.entries(row).filter(([k]) => { const c = t.columns.find((x) => x.name === k)!; return !loose.includes(c) || (c.notNull && !c.hasDefault); }));
  return (await attempt(bare)) ? null : last;
}
