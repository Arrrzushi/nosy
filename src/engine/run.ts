import type { PGlite } from '@electric-sql/pglite';
import { House, type Finding } from './attack.ts';
import { repair, type Repair } from './fix.ts';
import { inspect, type Table } from './inspect.ts';
import { moveIn, PEOPLE, VICTIMS } from './people.ts';
import { open, sorted, type File } from './platform.ts';
import { headline } from './words.ts';

export type Floor = { table: string; rooms: string[] };
export type Look = { floors: Floor[]; rooms: number; people: string[]; tries: number; findings: Finding[]; skipped: { table: string; why: string }[]; shared: string[]; tables: number };
export type Fixed = { file: File; repairs: (Repair & { title: string })[]; after: Look; stuck: Finding[]; rights: { kept: number; total: number; lost: string[] } };

async function house(files: File[]): Promise<{ db: PGlite; h: House; skipped: Look['skipped'] }> {
  const db = await open(files), schema = await inspect(db), skipped = await moveIn(db, schema);
  return { db, h: await new House(db, schema).ready(), skipped };
}
const keysOnly = (t: Table) => t.columns.every((c) => t.people.includes(c.name) || t.pk.includes(c.name) || t.links.some((l) => l.cols.includes(c.name)) || /^(date|time)/.test(c.type));
/** The words a person would read in that row. */
function words(t: Table, row: Record<string, unknown>): string {
  const cols = t.columns.filter((c) => !t.people.includes(c.name) && !t.pk.includes(c.name) && !t.links.some((l) => l.cols.includes(c.name)) && !/^(date|time)/.test(c.type) && !c.choices.length && c.type !== 'uuid');
  const text = cols.find((c) => typeof row[c.name] === 'string'), num = cols.find((c) => typeof row[c.name] === 'number');
  return [text && row[text.name], num && `${row[num.name]}`].filter(Boolean).join(', ') || JSON.stringify(row).slice(0, 60);
}
async function survey(h: House, skipped: Look['skipped'], fine: string[]): Promise<Look> {
  const floors = h.schema.tables.filter((t) => t.kind === 'personal' && !keysOnly(t) && !fine.includes(t.name)).map((t) => ({ table: t.name, rooms: VICTIMS.map((_, i) => { const b = h.rows(t.name).find((r) => r.person === i); return b ? words(t, b.row) : ''; }) }));
  const findings = await h.search(fine);
  return { floors, rooms: floors.length * VICTIMS.length, people: PEOPLE.slice(0, VICTIMS.length).map((p) => p.name.split(' ')[0]), tries: h.tries, findings, skipped, shared: h.schema.tables.filter((t) => t.kind === 'shared').map((t) => t.name), tables: h.schema.tables.length };
}

/** Lets the stranger loose on a fresh copy of the app's database. */
export async function look(files: File[], fine: string[] = []): Promise<Look> {
  const { db, h, skipped } = await house(files);
  try { return await survey(h, skipped, fine); } finally { await db.close(); }
}

const ORDER = ['power', 'join', 'function', 'view', 'read', 'change', 'remove', 'forge', 'litter'];
/** Finds a fix for every hole, writes one migration, then starts from nothing and attacks again with it in place. */
export async function mend(files: File[], fine: string[] = []): Promise<Fixed> {
  const { db, h } = await house(files), repairs: Fixed['repairs'] = [];
  let rights: Set<string>;
  try {
    rights = await h.rights();
    for (let round = 0; round < 3; round++) {
      const found = await h.search(fine); let moved = false;
      for (const f of found.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))) {
        if (!(await h.again(f))) continue; // an earlier fix already shut this one
        const r = await repair(h, f, rights);
        if (r) { repairs.push({ ...r, title: headline(f) }); moved = true; h.schema = await inspect(db); if (r.cost) rights = new Set([...rights].filter((x) => !(x.endsWith(` ${f.target}`) || x.startsWith(`change ${f.target}.`)))); }
      }
      if (!moved) break;
    }
  } finally { await db.close(); }
  const file = { name: after(files), sql: `-- Written by Nosy. Each change was tried on a copy of this database before it got in here.\n\n${repairs.map((r) => `-- ${r.title}${r.cost ? `\n-- Note: ${r.cost}` : ''}\n${r.sql}`).join('\n\n')}\n` };
  // The proof: a new database, the same migrations, the fix, and every attack again.
  const clean = await house(files);
  const was = await clean.h.rights(); await clean.db.close();
  const proof = await house(repairs.length ? [...files, file] : files);
  try {
    const result = await survey(proof.h, proof.skipped, fine), now = await proof.h.rights(), lost = [...was].filter((r) => !now.has(r));
    return { file, repairs, after: result, stuck: result.findings, rights: { kept: was.size - lost.length, total: was.size, lost } };
  } finally { await proof.db.close(); }
}
/** A migration has to sort after every file already applied. */
function after(files: File[]): string {
  const last = /^(\d{14})/.exec(sorted(files).at(-1)?.name ?? '')?.[1], now = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  return `${last && last >= now ? String(BigInt(last) + 1n) : now}_shut_the_blinds.sql`;
}
