import { useRef, useState } from 'react';
import type { File as Sql } from '../engine/platform.ts';
import { fromGitHub } from '../github.ts';

type Take = (files: Sql[], name: string, source: string | null) => void;
/** Check a public GitHub project. Says what went wrong right under the box. */
export function RepoForm({ id, onFiles, busy, action }: { id: string; onFiles: Take; busy: boolean; action: string }) {
  const [repo, setRepo] = useState(''), [fetching, setFetching] = useState(false), [note, setNote] = useState('');
  async function pull(e: React.FormEvent) {
    e.preventDefault(); setNote(''); setFetching(true);
    try { const g = await fromGitHub(repo); onFiles(g.files, g.name, g.source); } catch (x) { setNote((x as Error).message); } finally { setFetching(false); }
  }
  return <form className="repo" onSubmit={pull}><label htmlFor={id}>Public GitHub link</label><div><input id={id} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="github.com/you/your-app" autoCapitalize="none" spellCheck={false} /><button type="submit" className="big" disabled={busy || fetching}>{fetching ? 'Fetching it' : action}</button></div>{note && <p className="problem" role="alert">{note}</p>}</form>;
}

const LIMIT = 2_000_000;
/** Bring your own migrations: a GitHub project, a folder, some files, or pasted SQL. The SQL never leaves the browser. */
export function Own({ onFiles, busy, problem }: { onFiles: Take; busy: boolean; problem: string | null }) {
  const [text, setText] = useState(''), [over, setOver] = useState(false), [note, setNote] = useState<string | null>(null), folder = useRef<HTMLInputElement>(null);
  async function take(list: Iterable<File>) {
    const sql = [...list].filter((f) => f.name.endsWith('.sql'));
    if (!sql.length) return setNote('There are no .sql files in there. Pick the folder called migrations.');
    if (sql.reduce((n, f) => n + f.size, 0) > LIMIT) return setNote('That is more than 2 MB of SQL. Leave out the files that only load data.');
    setNote(null); onFiles(await Promise.all(sql.map(async (f) => ({ name: f.name, sql: await f.text() }))), 'your app', null);
  }
  async function dropped(e: React.DragEvent) {
    e.preventDefault(); setOver(false);
    const out: File[] = [];
    const walk = async (entry: FileSystemEntry): Promise<void> => {
      if (entry.isFile) out.push(await new Promise<File>((yes, no) => (entry as FileSystemFileEntry).file(yes, no)));
      else if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) { const reader = (entry as FileSystemDirectoryEntry).createReader(); for (;;) { const some = await new Promise<FileSystemEntry[]>((yes, no) => reader.readEntries(yes, no)); if (!some.length) break; for (const s of some) await walk(s); } }
    };
    for (const entry of [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry()).filter((x) => x !== null)) await walk(entry);
    await take(out);
  }
  return (
    <section className="own" id="own" aria-labelledby="own-title">
      <h2 id="own-title">Check your own app</h2>
      <p className="lead">Nosy only needs the part of your code that sets up the database. Amplify keeps it in a folder called <code>migrations</code>. It is read here in your browser and never uploaded, and your real database is not touched.</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="ways">
        <div className={`drop${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={dropped}>
          <h3>From this computer</h3><p>Choose the folder, or drop it here.</p>
          <button type="button" className="big" disabled={busy} onClick={() => folder.current?.click()}>Choose the migrations folder</button>
          <input ref={folder} type="file" hidden multiple {...{ webkitdirectory: '' }} onChange={(e) => { void take(e.target.files ?? []); e.target.value = ''; }} />
          {note && <p className="problem" role="alert">{note}</p>}
        </div>
        <div><h3>From GitHub</h3><RepoForm id="repo" onFiles={onFiles} busy={busy} action="Check it" /></div>
      </div>
      <details className="paste"><summary>Paste the database code instead</summary>
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { setNote(null); onFiles([{ name: '20260101000000_pasted.sql', sql: text }], 'your app', null); } else setNote('Paste the SQL that makes your tables first.'); }}>
          <label htmlFor="sql">The SQL that makes your tables</label>
          <textarea id="sql" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} placeholder={'create table notes (\n  id bigint generated always as identity primary key,\n  owner_id text not null default auth.uid(),\n  body text not null\n);'} />
          <button type="submit" className="big" disabled={busy}>Check this</button>
        </form>
      </details>
    </section>
  );
}
