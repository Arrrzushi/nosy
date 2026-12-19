import { useEffect, useRef, useState } from 'react';
import { enter, online, whoAmI, type Me } from '../share.ts';

let known: Promise<Me | null> | null = null;
export const forgetMe = () => { known = null; };
/** Who is signed in: undefined while asking. */
export function useMe(): [Me | null | undefined, () => Promise<void>] {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const again = async () => { known = whoAmI().catch(() => null); setMe(await known); };
  useEffect(() => { let on = true; void (known ??= whoAmI().catch(() => null)).then((m) => { if (on) setMe(m); }); return () => { on = false; }; }, []);
  return [me, again];
}

export function Nav({ me, onSignIn }: { me: Me | null | undefined; onSignIn: () => void }) {
  if (!online) return null;
  return <nav className="nav" aria-label="Your account">{me ? <a href="/apps">My apps</a> : me === null && <button type="button" className="link" onClick={onSignIn}>Sign in</button>}</nav>;
}

/** Sign in, or make an account. Stays on top of the page, so a check that is waiting to be kept is not lost. */
export function Door({ why, open, onClose, onIn }: { why: string; open: boolean; onClose: () => void; onIn: () => void | Promise<void> }) {
  const box = useRef<HTMLDialogElement>(null), [how, setHow] = useState<'up' | 'in'>('up'), [bad, setBad] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { const d = box.current!; if (open && !d.open) { setBad(''); d.showModal(); } else if (!open && d.open) d.close(); }, [open]);
  async function go(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setBad('');
    try { await enter(how, String(f.get('email')).trim(), String(f.get('password')), String(f.get('name') ?? '')); await onIn(); } catch (x) { setBad((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <dialog ref={box} className="door" aria-labelledby="door-title" onClose={onClose} onClick={(e) => { if (e.target === box.current) onClose(); }}>
      <form onSubmit={go}>
        <h2 id="door-title">{how === 'up' ? 'Make an account' : 'Sign in'}</h2><p>{why}</p>
        {how === 'up' && <label>Your name<input name="name" autoComplete="name" maxLength={60} required /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete={how === 'up' ? 'new-password' : 'current-password'} minLength={how === 'up' ? 10 : 1} maxLength={128} required aria-describedby="door-hint" /></label>
        <p id="door-hint" className="hint">{how === 'up' ? 'At least 10 characters.' : ''}</p>
        {bad && <p className="problem" role="alert">{bad}</p>}
        <div className="act"><button className="big" disabled={busy}>{busy ? 'One moment' : how === 'up' ? 'Make the account' : 'Sign in'}</button><button type="button" className="link" onClick={() => { setHow(how === 'up' ? 'in' : 'up'); setBad(''); }}>{how === 'up' ? 'I already have one' : 'I need an account'}</button><button type="button" className="link" onClick={onClose}>Close</button></div>
      </form>
    </dialog>
  );
}
