import { useCallback, useEffect, useState } from 'react';
import { dropApp, leave, myApp, myApps, newBuildKey, saveReport, SignedOut, type Check, type Kept, type KeptApp } from '../share.ts';
import { Door, forgetMe, useMe } from './Door.tsx';

const ago = (at: string) => { const s = (Date.parse(at) - Date.now()) / 1000, f = new Intl.RelativeTimeFormat('en', { numeric: 'auto' }); for (const [unit, n] of [['day', 86_400], ['hour', 3_600], ['minute', 60]] as const) if (-s >= n) return f.format(Math.round(s / n), unit); return 'just now'; };
const exact = (at: string) => new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
/** How many are open now. A check that ended with the fix in place has nothing open. */
const open = (c: { open: number; shut: boolean }) => (c.shut ? 0 : c.open);
const result = (c: { open: number; rooms: number; shut: boolean; ways: number }) => (c.shut ? (c.ways ? 'Fixed, once you deploy the fix' : 'Strangers see nothing') : c.open ? `A stranger gets ${c.open} of ${c.rooms} private records` : `${c.ways} ${c.ways === 1 ? 'mistake' : 'mistakes'} found`);

/** Everything you have had checked, newest state first. */
export function Street({ id }: { id?: string }) {
  const [me, again] = useMe(), [gate, setGate] = useState(false);
  if (me === undefined) return <main className="street-page"><a className="mark" href="/">Nosy</a><p role="status">Opening your apps</p></main>;
  return (
    <main className="street-page">
      <header><a className="mark" href="/">Nosy</a>{me && <div className="who"><span>{me.email}</span><button type="button" className="link" onClick={async () => { await leave(); forgetMe(); location.assign('/'); }}>Sign out</button></div>}</header>
      {!me ? <div className="empty"><h1>Sign in to see your apps</h1><p>The apps you save and every check run on them are kept under your account.</p><div className="act"><button type="button" className="big" onClick={() => setGate(true)}>Sign in</button></div><Door open={gate} why="Your apps and their checks are kept under your account." onClose={() => setGate(false)} onIn={async () => { forgetMe(); await again(); }} /></div>
        : id ? <One id={id} onOut={again} /> : <All onOut={again} />}
    </main>
  );
}

function All({ onOut }: { onOut: () => Promise<void> }) {
  const [apps, setApps] = useState<Kept[] | null>(null), [bad, setBad] = useState('');
  useEffect(() => { myApps().then(setApps, (e) => (e instanceof SignedOut ? (forgetMe(), void onOut()) : setBad((e as Error).message))); }, []);
  if (bad) return <p className="problem" role="alert">{bad}</p>;
  if (!apps) return <p role="status">Opening your apps</p>;
  const leaky = apps.filter((a) => a.last && (open(a.last) || (!a.last.shut && a.last.ways))).length;
  return <>
    <h1>{!apps.length ? 'No apps saved yet' : !leaky ? 'Strangers see nothing in your apps' : apps.length === 1 ? 'Strangers can see into your app' : `Strangers can see into ${leaky} of your ${apps.length} apps`}</h1>
    {!apps.length && <p className="lead">Check an app and save the result. Every later check is added to its history here.</p>}
    <div className="act"><a className="big" href="/#own">Check {apps.length ? 'another' : 'your first'} app</a></div>
    {apps.length > 0 && <ul className="houses">{apps.map((a) => <li key={a.id}><a href={`/apps/${a.id}`}><b>{a.name}</b><span>{a.last ? result(a.last) : 'Never checked'}</span><small>{a.last ? `Checked ${ago(a.last.at)}${a.last.from === 'build' ? ' by a build' : ''}` : ''}</small></a></li>)}</ul>}
  </>;
}

function One({ id, onOut }: { id: string; onOut: () => Promise<void> }) {
  const [app, setApp] = useState<KeptApp | null | undefined>(undefined), [bad, setBad] = useState(''), [pick, setPick] = useState(0), [said, setSaid] = useState(''), [key, setKey] = useState(''), [sure, setSure] = useState(false);
  const load = useCallback(() => myApp(id).then(setApp, (e) => (e instanceof SignedOut ? (forgetMe(), void onOut()) : setBad((e as Error).message))), [id]);
  // A build can add a check while the page is open.
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 15_000); return () => clearInterval(t); }, [load]);
  if (bad) return <p className="problem" role="alert">{bad}</p>;
  if (app === undefined) return <p role="status">Opening it</p>;
  if (!app) return <><h1>That app is not here</h1><p className="lead">It may have been deleted, or it belongs to another account.</p><div className="act"><a className="big" href="/apps">Back to my apps</a></div></>;
  const now = app.checks[0], c: Check | undefined = app.checks[Math.min(pick, app.checks.length - 1)], holes = c?.holes ?? [];
  const copy = async (text: string, ok: string) => { try { await navigator.clipboard.writeText(text); setSaid(ok); } catch { setSaid(`Your browser blocked copying. Here it is: ${text}`); } };
  const act = (f: () => Promise<void>) => () => { setSaid(''); f().catch((e) => setSaid((e as Error).message)); };
  return <>
    <p className="back"><a href="/apps">My apps</a></p>
    <h1>{app.name}</h1><p className="lead">{now ? `${result({ ...now, ways: now.holes?.length ?? 0 })}. ` : ''}{app.source && <a href={app.source}>{app.source.replace('https://github.com/', '')} on GitHub</a>}</p>
    <div className="act"><a className="big" href={`/?app=${app.id}`}>Check it again</a>
      {c && <button type="button" onClick={act(async () => { const { id: _i, at: _a, from: _f, ...r } = c; await copy(`${location.origin}/r/${await saveReport({ ...r, app: app.name })}`, 'Link copied. Anyone with it can read this result for 90 days.'); })}>Copy a link to this result</button>}
      {!sure ? <button type="button" className="link" onClick={() => setSure(true)}>Delete this app</button> : <button type="button" className="warn" onClick={act(async () => { await dropApp(app.id); location.assign('/apps'); })}>Yes, delete it and its {app.checks.length} {app.checks.length === 1 ? 'check' : 'checks'}</button>}</div>
    <p className="said" role="status">{said}</p>
    <div className="past">
      <section aria-labelledby="past-title"><h2 id="past-title">Checks</h2>
        <ol>{app.checks.map((x, i) => <li key={x.id}><button type="button" aria-pressed={x === c} onClick={() => setPick(i)}><Bar c={x} /><span><b>{result({ ...x, ways: x.holes?.length ?? 0 })}</b><time dateTime={x.at} title={exact(x.at)}>{ago(x.at)}{x.from === 'build' ? ', by a build' : ''}</time></span></button></li>)}</ol></section>
      <section aria-labelledby="found-title"><h2 id="found-title">{holes.length ? (c!.shut ? 'What the fix closes' : 'What strangers could do') : 'Nothing was found'}</h2>
        {holes.length ? <ul className="found">{holes.map((h) => <li key={h.title}><b>{h.title}</b>{h.why}</li>)}</ul> : c && <p>Nosy tried {c.tries} ways in and got nowhere.</p>}</section>
    </div>
    <section className="watch" aria-labelledby="watch-title"><div><h2 id="watch-title">Check it on every build</h2><p>Give your build this key. Each build then adds its own check to the list above, and stops if a stranger can get in.</p>
      <div className="act"><button type="button" onClick={act(async () => { const k = await newBuildKey(app.id); setKey(k); setSaid(''); })}>{key ? 'Make another key' : 'Make a build key'}</button>{key && <button type="button" onClick={() => void copy(key, 'Key copied.')}>Copy the key</button>}</div>{key && <p>It is shown once. Making another one turns this one off.</p>}</div>
      {key && <pre tabIndex={0}><code>{`NOSY_KEY=${key} \\\n  node cli/nosy.ts migrations`}</code></pre>}</section>
  </>;
}
const Bar = ({ c }: { c: Check }) => <i className="bar" aria-hidden="true" style={{ '--lit': `${c.rooms ? Math.round((open(c) / c.rooms) * 100) : 0}%` } as React.CSSProperties} />;
