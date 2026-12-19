import { useState } from 'react';
import type { Look } from '../engine/run.ts';
import { plain } from '../engine/words.ts';

export type Room = 'open' | 'changed';
const FACES = ['asha', 'tomas', 'mei', 'kofi', 'lena', 'omar'];
const one = (s: string) => { const t = plain(s), u = t.endsWith('ies') ? `${t.slice(0, -3)}y` : t.replace(/(?<!s)s$/, ''); return u.charAt(0).toUpperCase() + u.slice(1); };

/** The app as a stranger sees it: everybody who uses it, and whatever came back for each of them. */
export function File({ look, name, rooms, mended }: { look: Look | null; name: string; rooms: Map<string, Room>; mended: boolean }) {
  const [pick, setPick] = useState(2), people = look?.people ?? ['Asha', 'Tomas', 'Mei', 'Kofi', 'Lena', 'Omar'], floors = look?.floors ?? [], who = people[pick];
  const got = (x: number) => floors.filter((f) => rooms.has(`${f.table}/${x}`)).length;
  const rows = floors.map((f) => ({ table: f.table, text: f.rooms[pick], state: rooms.get(`${f.table}/${pick}`) }));
  return (
    <div className={`screen${mended ? ' mended' : ''}`}>
      <p className="seen-by"><b>{name}</b> as seen by a stranger</p>
      <div className="inside">
        <ul className="people">
          {people.map((p, i) => <li key={p}><button type="button" aria-pressed={i === pick} onClick={() => setPick(i)}><img src={`/img/${FACES[i]}.webp`} alt="" width="56" height="56" /><span><b>{p}</b><small>{got(i) ? `${got(i)} records out` : 'Private'}</small></span></button></li>)}
        </ul>
        <div className="private" aria-live="off">
          <div className="whose"><img src={`/img/${FACES[pick]}.webp`} alt="" width="192" height="192" /><h3>{got(pick) ? `What a stranger can get from ${who}` : `${who}'s records are private`}</h3></div>
          <dl>
            {rows.map((r) => <div key={r.table} className={r.state ?? 'shut'}><dt>{one(r.table)}</dt><dd>{r.state ? <><mark>{r.text || 'Empty'}</mark>{r.state === 'changed' && <small>A stranger can change or delete this</small>}</> : 'Private'}</dd></div>)}
          </dl>
        </div>
      </div>
    </div>
  );
}
