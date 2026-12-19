import { useEffect, useState } from 'react';
import { openReport, type Report } from '../share.ts';

/** A report someone sent you. */
export function Shared({ token }: { token: string }) {
  const [r, setR] = useState<Report | null>(null), [bad, setBad] = useState('');
  useEffect(() => { openReport(token).then((x) => (x ? setR(x) : setBad('This report has been cleared, or the link is cut short. Reports last 90 days.'))).catch(() => setBad('The report could not be opened. Check your connection and load the page again.')); }, [token]);
  return (
    <main className="shared">
      <a className="mark" href="/">Nosy</a>
      {bad ? <h1>{bad}</h1> : !r ? <h1>Opening the report</h1> : <>
        <h1>{r.shut ? `${r.app} is fixed. Strangers see nothing.` : `A stranger got to ${r.open} of ${r.rooms} private records in ${r.app}.`}</h1>
        <p>{r.shut ? `Before the fix, a stranger got to ${r.open} of ${r.rooms} private records. The fix was put in a copy of the database and everything was tried again.` : `Nosy tried ${r.tries} ways in, on a copy of the database filled with made-up people.`}</p>
        <ul>{(r.holes ?? []).map((h) => <li key={h.title}><b>{h.title}</b>{h.why}</li>)}</ul>
      </>}
      <p><a href="/">Check your own app</a></p>
    </main>
  );
}
