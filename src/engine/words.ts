import type { Finding } from './attack.ts';

export const plain = (s: string) => s.replace(/^public\./, '').replace(/\(.*\)$/, '').replaceAll('_', ' ');
const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);
const count = (f: Finding, k: 'seen' | 'changed') => new Set(f[k].map((s) => s.person)).size;
const who = (f: Finding) => (f.who.includes('anon') ? 'Anyone, even signed out,' : 'Anyone with an account');
const loot = (f: Finding) => [...new Set(f.seen.map((s) => plain(s.table)))].join(' and ');

/** What went wrong, in one line. */
export function headline(f: Finding): string {
  const t = plain(f.target);
  switch (f.kind) {
    case 'read': return `${who(f)} can read everyone's ${t}`;
    case 'view': return `${who(f)} can read everyone's ${loot(f)} through ${t}`;
    case 'function': return f.seen.length ? `${who(f)} can look people up with ${t}` : `${who(f)} can change other people's data with ${t}`;
    case 'join': return f.seen.length ? `Anyone can add themselves to ${t} and read ${loot(f)}` : `Anyone can add themselves to ${t}`;
    case 'power': return `Anyone can give themselves a new ${plain(f.column!)}`;
    case 'change': return `${who(f)} can change everyone's ${t}`;
    case 'remove': return `${who(f)} can delete everyone's ${t}`;
    case 'forge': return `${who(f)} can write ${t} in someone else's name`;
    case 'litter': return `${who(f)} can edit your ${t}`;
  }
}
/** Why it happened and what it means, in plain words. */
export function because(f: Finding): string {
  const t = plain(f.target);
  switch (f.kind) {
    case 'read': return f.who.includes('anon') ? `The rule that keeps rows apart is off or too loose on this table. Nosy read the rows of ${people(count(f, 'seen'))}.` : `The rule checks that you are signed in, but not that the row is yours. Nosy read the rows of ${people(count(f, 'seen'))}.`;
    case 'view': return `This list runs with the app's own powers, so it skips the rules on the table behind it.`;
    case 'function': return `This function runs with the app's own powers and never asks who is calling.`;
    case 'join': return `The rule checks that you add yourself, but not that you were invited.`;
    case 'power': return `People may edit their own row, and ${plain(f.column!)} is part of that row.${f.seen.length ? ` With the new one, Nosy could also read ${loot(f)}.` : ''}`;
    case 'change': return `Nosy changed ${plain(f.column ?? t)} for ${people(count(f, 'changed'))} with one request.`;
    case 'remove': return `One request deleted the rows of ${people(count(f, 'changed'))}.`;
    case 'forge': return `The app believes whatever name the request carries.`;
    case 'litter': return `Everyone should see this list. Only you should change it.`;
  }
}
