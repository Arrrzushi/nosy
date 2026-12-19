import type { Finding } from '../engine/attack.ts';
import type { Fixed, Look } from '../engine/run.ts';
import { because, headline, plain } from '../engine/words.ts';

const OPENABLE = new Set(['read', 'view', 'function']);
/** Every mistake, as a list that opens. The plain reason first, the code after it. */
export function Holes({ look, fixed, onPublic, busy }: { look: Look; fixed: Fixed | null; onPublic: (target: string) => void; busy: boolean }) {
  if (!look.findings.length) return null;
  const n = look.findings.length;
  return (
    <section className="holes" aria-labelledby="holes-title">
      <h2 id="holes-title">{n === 1 ? 'The mistake that let the stranger in' : `The ${n} mistakes that let the stranger in`}</h2>
      <div className="list">{look.findings.map((f, i) => <Hole key={f.id} f={f} first={i === 0} {...{ look, fixed, onPublic, busy }} />)}</div>
    </section>
  );
}

function Hole({ f, first, look, fixed, onPublic, busy }: { f: Finding; first: boolean; look: Look; fixed: Fixed | null; onPublic: (target: string) => void; busy: boolean }) {
  const repair = fixed?.repairs.find((r) => r.finding === f.id), still = fixed?.stuck.some((s) => s.id === f.id), later = fixed && !repair && !still;
  const loot = [...f.seen, ...f.changed].map((s) => ({ ...s, text: look.floors.find((x) => x.table === s.table)?.rooms[s.person] })).filter((s) => s.text).slice(0, 3);
  return (
    <details name="hole" open={first}>
      <summary><span>{headline(f)}</span>{fixed && <b className={still ? 'still' : 'shut'}>{still ? 'Not fixed' : 'Fixed'}</b>}</summary>
      <div className="why">
        <p>{because(f)}</p>
        {loot.length > 0 && <p>{f.seen.length ? 'For example' : 'It reached'} {loot.map((s, i) => <span key={`${s.table}${s.person}`}>{i > 0 && ', '}{look.people[s.person]}'s “{s.text}”</span>)}.</p>}
        <h3>What Nosy sent</h3>
        <pre tabIndex={0}><code>{f.sql}</code></pre>
        {repair && <><h3>What fixes it</h3><pre tabIndex={0}><code>{repair.sql}</code></pre>{repair.cost && <p className="cost">{repair.cost}</p>}</>}
        {later && <p className="cost">Another change in the fix already covers this one.</p>}
        {OPENABLE.has(f.kind) && !fixed && <button type="button" disabled={busy} onClick={() => onPublic(f.target)}>This is fine, everyone may see {plain(f.target)}</button>}
      </div>
    </details>
  );
}
