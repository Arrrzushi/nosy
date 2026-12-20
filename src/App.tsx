import { useCallback, useEffect, useRef, useState } from 'react';
import { lookIn, mendIt, Refused } from './client.ts';
import type { File as Sql } from './engine/platform.ts';
import { opened } from './engine/opened.ts';
import type { Fixed, Look } from './engine/run.ts';
import { headline, plain } from './engine/words.ts';
import { fromGitHub } from './github.ts';
import { keepCheck, myApp, online, reportOf, saveReport, SignedOut } from './share.ts';
import { Door, forgetMe, Nav, useMe } from './ui/Door.tsx';
import { File, type Room } from './ui/File.tsx';
import { Holes } from './ui/Holes.tsx';
import { Own, RepoForm } from './ui/Own.tsx';

const raw = import.meta.glob<string>('../example/migrations/*.sql', { query: '?raw', import: 'default', eager: true });
const EXAMPLE: Sql[] = Object.entries(raw).map(([path, sql]) => ({ name: path.split('/').at(-1)!, sql }));
type Phase = 'starting' | 'sneaking' | 'open' | 'fixing' | 'shut';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The example waits until somebody has scrolled to it, so nobody misses it. */
const inView = (el: Element | null) => new Promise<void>((r) => { if (!el) return r(); const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { o.disconnect(); r(); } }, { rootMargin: '0px 0px -35% 0px' }); o.observe(el); });
const wait = (ms: number) => new Promise((r) => setTimeout(r, calm() ? 0 : ms));

export function App() {
  const [files, setFiles] = useState(EXAMPLE), [name, setName] = useState('Sunday Clinic'), [fine, setFine] = useState<string[]>([]);
  const [look, setLook] = useState<Look | null>(null), [fixed, setFixed] = useState<Fixed | null>(null), [phase, setPhase] = useState<Phase>('starting');
  const [rooms, setRooms] = useState<Map<string, Room>>(new Map()), [now, setNow] = useState(-1), [problem, setProblem] = useState<string | null>(null), [refusal, setRefusal] = useState<string | null>(null), [broken, setBroken] = useState(false);
  const [source, setSource] = useState<string | null>(null), [kept, setKept] = useState<string | null>(null), [door, setDoor] = useState<'' | 'keep' | 'in'>(''), [saving, setSaving] = useState(''), [called, setCalled] = useState(''), [me, again] = useMe();
  const run = useRef(0), top = useRef<HTMLElement>(null), example = files === EXAMPLE;

  const sneak = useCallback(async (next: Sql[], title: string, ok: string[], from: string | null = null) => {
    const me = ++run.current; setSaving(''); setProblem(null); setRefusal(null);
    let l: Look;
    try { l = await lookIn(next, ok); }
    catch (e) {
      if (me !== run.current) return;
      const r = e as Refused; if (next === EXAMPLE) setBroken(true);
      setRefusal(r.file ? `${r.file} did not run. ${r.message}` : r.message); setPhase((p) => (p === 'starting' ? 'open' : p)); return;
    }
    if (me !== run.current) return;
    setFiles(next); setName(title); setSource(from); setCalled((c) => (title === 'your app' ? c : title)); setFine(ok); setFixed(null); setLook(l); setRooms(new Map()); setPhase('sneaking');
    if (next !== EXAMPLE) top.current?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });
    if (next === EXAMPLE) await inView(top.current);
    if (me !== run.current) return;
    await wait(500);
    // A big app has more to show, so each step gets less time.
    const beat = Math.min(1, 8 / l.findings.length);
    for (let i = 0; i < l.findings.length; i++) {
      if (me !== run.current) return;
      const f = l.findings[i]; setNow(i);
      setRooms((old) => { const m = new Map(old); for (const s of f.seen) m.set(`${s.table}/${s.person}`, 'open'); for (const s of f.changed) m.set(`${s.table}/${s.person}`, m.get(`${s.table}/${s.person}`) === 'open' ? 'open' : 'changed'); return m; });
      await wait((f.seen.length || f.kind === 'change' ? 900 : 450) * beat);
    }
    if (me === run.current) { setNow(-1); setPhase('open'); }
  }, []);
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; const id = new URLSearchParams(location.search).get('app'); if (id) void back(id); else void sneak(EXAMPLE, 'Sunday Clinic', []); } }, [sneak]);

  /** Somebody came from their street to check an app again. Its GitHub project is fetched fresh. */
  async function back(id: string) {
    let next = EXAMPLE, title = 'Sunday Clinic', from: string | null = null;
    try {
      const a = await myApp(id);
      if (a) { setKept(a.id); setCalled(a.name); if (a.source) { const g = await fromGitHub(a.source); next = g.files; title = a.name; from = a.source; } else setSaving(`Choose the migrations folder of ${a.name} below, and this check is added to the others.`); }
    } catch (e) { setProblem((e as Error).message); }
    await sneak(next, title, [], from); if (next === EXAMPLE) { if (id) document.getElementById('own')?.scrollIntoView(); }
  }
  async function keep() {
    if (!look) return; setSaving('Saving it');
    try {
      const id = await keepCheck(kept, called.trim() || 'My app', source, reportOf(called.trim() || 'My app', look, count, fixed ? !fixed.stuck.length : !look.findings.length));
      location.assign(`/apps/${id}`);
    } catch (e) { if (e instanceof SignedOut) { forgetMe(); void again(); setSaving(''); setDoor('keep'); } else setSaving((e as Error).message); }
  }

  async function shutBlinds() {
    const me = ++run.current; setPhase('fixing'); setProblem(null);
    try {
      const m = await mendIt(files, fine); if (me !== run.current) return;
      setFixed(m); setRooms(new Map(opened(m.after).map((s) => [`${s.table}/${s.person}`, 'open']))); setPhase('shut');
    } catch (e) { if (me === run.current) { setProblem((e as Error).message); setPhase('open'); } }
  }

  const count = look ? opened(look).length : 0, busy = phase === 'starting' || phase === 'sneaking' || phase === 'fixing', finding = look?.findings[now];
  const bring = (f: Sql[], n: string, from: string | null) => { if (kept && from && from !== source) setKept(null); void sneak(f, n, [], from); };
  const other = !example && look;
  return (
    <>
      <header className="hero">
        <picture><source media="(max-width: 700px)" srcSet="/img/looking-in-1200.webp" /><img className="backdrop" src="/img/looking-in.webp" alt="A stranger looking in through half-open window blinds" width="2400" height="1600" fetchPriority="high" /></picture>
        <div className="topline"><p className="mark">Nosy</p><Nav me={me} onSignIn={() => setDoor('in')} /></div>
        <div className="offer">
          <h1>Built an app with AI? See what strangers can read in it.</h1>
          <p>For apps on AWS Amplify, where AI often forgets to lock the database. Nosy copies your database setup in this browser, signs up as a stranger, shows you every private record it can reach, and writes the fix.</p>
          <RepoForm id="hero-repo" onFiles={bring} busy={busy && !example} action="Check my app" />
          <p className="small">Free. <a href="#own">My code is not on GitHub</a></p>
        </div>
      </header>

      <main>
        <section className={`demo ${phase}`} id="demo" ref={top} aria-labelledby="demo-title">
          <Say phase={phase} look={look} fixed={fixed} count={count} name={name} example={example} broken={broken} />
          <div className="act">
            {phase === 'open' && look && look.findings.length > 0 && <button type="button" className="big" onClick={shutBlinds}>Fix it</button>}
            {phase === 'fixing' && <button type="button" className="big" disabled>Writing the fix and trying again</button>}
            {(phase === 'starting' || phase === 'sneaking') && <p className="doing" aria-live="polite">{finding ? `${headline(finding)}.` : phase === 'starting' ? 'Copying the database and filling it with made-up people.' : 'Signing up as a stranger.'}</p>}
            {phase === 'shut' && <a className="big" href="#fix">See the fix</a>}
            {(phase === 'open' || phase === 'shut') && <a href="#own">Check {example ? 'your own' : 'another'} app</a>}
          </div>
          {problem && <p className="problem" role="alert">{problem}</p>}
          {!broken && <File look={look} name={name} rooms={rooms} mended={phase === 'shut' ? !fixed?.stuck.length : phase === 'open' && look?.findings.length === 0} />}
          {online && other && (phase === 'open' || phase === 'shut') && <form className="keep" onSubmit={(e) => { e.preventDefault(); if (me) void keep(); else setDoor('keep'); }}>{!kept && <><label htmlFor="called">Save this check as</label><input id="called" value={called} onChange={(e) => setCalled(e.target.value)} maxLength={60} placeholder="My app" required /></>}<button type="submit">{kept ? `Add it to ${called}` : 'Save it'}</button></form>}
          {saving && <p className="said" role="status">{saving}</p>}
        </section>

        {look && phase !== 'starting' && phase !== 'sneaking' && (
          <>
            {look.skipped.length > 0 && <p className="strip">Not fully checked: {look.skipped.map((s) => plain(s.table)).join(', ')}. Nosy could not add a made-up row there.</p>}
            {fixed && fixed.repairs.length > 0 && <Fix fixed={fixed} look={look} count={count} name={name} />}
            <Holes key={`${name}${fine.join()}${files.length}`} look={look} fixed={fixed} busy={busy} onPublic={(t) => void sneak(files, name, [...fine, t], source)} />
          </>
        )}
        <Own onFiles={bring} busy={busy} problem={broken ? null : refusal} />
        <section className="gate" aria-labelledby="gate-title">
          <div><h2 id="gate-title">Check every new version too</h2><p>Copy Nosy’s <code>cli</code> folder into your project and add one line to your build. If a change lets a stranger in, the build stops and the old version stays online. This site checks itself the same way.</p></div>
          <pre tabIndex={0}><code>{'// amplify.jsonc\n"deploy": {\n  "install": "npm ci",\n  "build": "node cli/nosy.ts migrations && npm run build"\n}'}</code></pre>
        </section>
      </main>
      <footer>
        <p><b>What Nosy does not check.</b> It checks the database: tables, views and functions. It does not check your server code, your file storage or your passwords. If your staff should see everyone's records, add a rule for them after the fix.</p>
        <p>Sunday Clinic and its patients are made up, and their pictures were made with AI. Window photos by <a href="https://unsplash.com/photos/LtaDBA22LF4">Joshua Rawson-Harris</a> and <a href="https://unsplash.com/photos/Yga9HIaTVIM">Sarah Dao</a> on Unsplash.</p>
      </footer>
      <Door open={door !== ''} why={door === 'keep' ? 'Your check is ready. An account is where it is saved.' : 'Your account keeps your apps and every check run on them. It never keeps your code.'} onClose={() => setDoor('')} onIn={async () => { forgetMe(); await again(); const was = door; setDoor(''); if (was === 'keep') await keep(); else location.assign('/apps'); }} />
    </>
  );
}

function Say({ phase, look, fixed, count, name, example, broken }: { phase: Phase; look: Look | null; fixed: Fixed | null; count: number; name: string; example: boolean; broken: boolean }) {
  if (broken) return <><h2 id="demo-title">This browser can't run the example</h2><p className="lead">Nosy starts a real database inside the page. Open it in a current version of Chrome, Edge, Firefox or Safari.</p></>;
  const about = example ? 'Sunday Clinic is an app we made up, with mistakes AI tools really make. ' : '';
  if (phase === 'shut' && fixed) {
    const left = opened(fixed.after).length;
    return <><h2 id="demo-title">{fixed.stuck.length ? `${fixed.stuck.length} ${fixed.stuck.length === 1 ? 'mistake needs' : 'mistakes need'} you` : 'Now the stranger sees nothing'}</h2><p className="lead">{fixed.stuck.length ? `Nosy fixed what it could. A stranger can still reach ${left} of ${look!.rooms} private records. The list below says which rules to change.` : 'Nosy wrote the fix, put it in a fresh copy and tried everything again. Nothing came back.'} {fixed.rights.kept === fixed.rights.total ? 'Everyone can still use their own records.' : `People can still do ${fixed.rights.kept} of the ${fixed.rights.total} things they could do before with their own records.`}</p></>;
  }
  if ((phase === 'open' || phase === 'fixing') && look) {
    if (!look.findings.length) return <><h2 id="demo-title">Strangers can't get in</h2><p className="lead">{look.tables ? `Nosy tried ${look.tries} ways into a copy of ${name} and got nowhere.` : 'There are no tables in that code, so there was nothing to try.'}</p></>;
    return <><h2 id="demo-title">{count ? `A stranger got to ${count} of ${look.rooms} private records` : `A stranger found ${look.findings.length} ${look.findings.length === 1 ? 'way' : 'ways'} in`}</h2><p className="lead">{about}{example ? 'Pick a patient to see what got out.' : `This is a copy of ${name}, filled with made-up people. Your real users are not in it.`}</p></>;
  }
  return <><h2 id="demo-title">{example ? 'Watch it happen to a clinic app' : `Trying to get into ${name}`}</h2><p className="lead">{example ? `${about}A stranger has just signed up. This is what they can read.` : 'This is a copy filled with made-up people. Your real users are not in it.'}</p></>;
}

function Fix({ fixed, look, count, name }: { fixed: Fixed; look: Look; count: number; name: string }) {
  const [said, setSaid] = useState('');
  const copy = async (text: string, ok: string) => { try { await navigator.clipboard.writeText(text); setSaid(ok); } catch { setSaid('Your browser blocked copying. Select the text instead.'); } };
  function download() {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([fixed.file.sql], { type: 'application/sql' })); a.download = fixed.file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000); setSaid('Saved. Put it in your migrations folder.');
  }
  return (
    <section className="fix" id="fix" aria-labelledby="fix-title">
      <img src="/img/closing.webp" alt="A hand closing the blinds" width="1200" height="1800" loading="lazy" />
      <div>
        <h2 id="fix-title">Your fix is one file</h2>
        <p>Put it in the <code>migrations</code> folder of the app and deploy. Nosy tried {fixed.repairs.reduce((n, r) => n + r.tried, 0)} changes and kept the smallest ones that keep strangers out and let people in to their own records.</p>
        {fixed.repairs.filter((r) => r.cost).map((r) => <p className="cost" key={r.finding}>{r.cost}</p>)}
        <div className="act">
          <button type="button" className="big" onClick={download}>Download the fix</button>
          <button type="button" onClick={() => copy(fixed.file.sql, 'Copied.')}>Copy it</button>
          {online && <button type="button" onClick={async () => { try { await copy(`${location.origin}/r/${await saveReport(reportOf(name, look, count, !fixed.stuck.length))}`, 'Link copied. It shows the result, never your code.'); } catch { setSaid('The link could not be made. Try again in a minute.'); } }}>Copy a link to this result</button>}
        </div>
        <p className="said" role="status">{said}</p>
        <details><summary>Read the file, {fixed.file.name}</summary><pre tabIndex={0}><code>{fixed.file.sql}</code></pre></details>
      </div>
    </section>
  );
}
