import { createClient } from '@aws-amplifygen3/backend-client-js';
import type { Look } from './engine/run.ts';
import { because, headline } from './engine/words.ts';

declare const __BACKEND_URL__: string;
declare const __BACKEND_KEY__: string;
/** "here" means the backend answers on the same address as this page, as it does on your own computer. */
const at = __BACKEND_URL__ === 'here' ? location.origin : __BACKEND_URL__;
const cloud = at && __BACKEND_KEY__ ? createClient(at, __BACKEND_KEY__) : null;
/** Without a backend Nosy still checks apps. It just cannot remember them. */
export const online = !!cloud;

/** What is kept about a check: the result in plain words. Never the app's SQL. */
export type Report = { app: string; open: number; rooms: number; tries: number; shut: boolean; holes: { title: string; why: string }[]; savedAt?: string };
export const reportOf = (app: string, l: Look, open: number, shut: boolean): Report => ({ app, open, rooms: l.rooms, tries: l.tries, shut, holes: l.findings.map((f) => ({ title: headline(f), why: because(f) })) });
export class SignedOut extends Error {}
async function ask<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!cloud) throw new Error('This copy of Nosy is not connected to a server.');
  const { data, error } = await cloud.rpc(fn, args);
  if (error) { if (error.code === '42501' && !(await whoAmI())) throw new SignedOut('Sign in again.'); throw new Error(/fetch/i.test(error.message) ? 'Nosy could not reach its server. Check your connection and try again.' : error.message); }
  return data as T;
}
export const saveReport = (r: Report) => ask<string>('save_report', { p_report: r });
export const openReport = (token: string) => ask<Report | null>('open_report', { p_token: token });

export type Check = Report & { id: number; at: string; from: 'site' | 'build' };
export type Kept = { id: string; name: string; source: string | null; checks: number; last: { open: number; rooms: number; ways: number; shut: boolean; at: string; from: 'site' | 'build' } | null };
export type KeptApp = { id: string; name: string; source: string | null; checks: Check[] };
export const myApps = () => ask<Kept[]>('my_apps');
export const myApp = (id: string) => ask<KeptApp | null>('my_app', { p_app: id });
export const keepCheck = (id: string | null, name: string, source: string | null, r: Report) => ask<string>('keep_check', { p_app: id, p_name: name, p_source: source, p_report: r });
export const dropApp = (id: string) => ask<boolean>('drop_app', { p_app: id });
/** One line to paste into a build: where to send the result, and the key for this one app. */
export const newBuildKey = async (id: string) => `nosy_${btoa(JSON.stringify([at, __BACKEND_KEY__, await ask<string>('new_build_key', { p_app: id })])).replaceAll('=', '')}`;

export type Me = { name: string; email: string };
export async function whoAmI(): Promise<Me | null> {
  if (!cloud) return null; const { data } = await cloud.auth.getSession(), u = data?.session?.user;
  return u ? { name: u.name ?? '', email: u.email ?? '' } : null;
}
const SAID: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'That email and password do not go together.', USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'There is already an account with that email. Sign in instead.', USER_ALREADY_EXISTS: 'There is already an account with that email. Sign in instead.',
  PASSWORD_TOO_SHORT: 'Use at least 10 characters.', INVALID_EMAIL: 'That does not look like an email address.', TOO_MANY_REQUESTS: 'Too many tries. Wait a minute.',
};
export async function enter(how: 'in' | 'up', email: string, password: string, name: string): Promise<void> {
  if (!cloud) throw new Error('This copy of Nosy is not connected to a server.');
  const { error } = how === 'up' ? await cloud.auth.signUp.email({ email, password, name: name.trim() || email.split('@')[0] }) : await cloud.auth.signIn.email({ email, password });
  if (error) throw new Error(SAID[String(error.code)] ?? (error.status === 429 ? SAID.TOO_MANY_REQUESTS : error.status ? error.message : 'Nosy could not reach its server. Check your connection and try again.'));
}
export const leave = async () => { await cloud?.auth.signOut(); };
