#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { opened } from '../src/engine/opened.ts';
import { BadMigration } from '../src/engine/platform.ts';
import { look, mend } from '../src/engine/run.ts';
import { because, headline } from '../src/engine/words.ts';

// node cli/nosy.ts [migrations folder] [--fix] [--public table,table]
// With NOSY_KEY set, the result also joins the app's history on the Nosy site. The SQL never leaves this computer.
// Leaves with code 1 when a stranger can get in, so a build stops before a leaky app goes live.
const args = process.argv.slice(2), fix = args.includes('--fix'), at = args.indexOf('--public');
const fine = at >= 0 ? (args[at + 1] ?? '').split(',').filter(Boolean) : [], folder = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1)) ?? 'migrations';
let tell = async (_: string) => '';
try {
  const files = readdirSync(folder).filter((f) => f.endsWith('.sql')).map((name) => ({ name, sql: readFileSync(join(folder, name), 'utf8') }));
  if (!files.length) throw new Error(`There are no .sql files in ${folder}.`);
  const seen = await look(files, fine);
  // A result that cannot be sent is said out loud, but never decides whether the build passes.
  tell = async (key) => {
    try {
      const [url, pub, secret] = JSON.parse(Buffer.from(key.replace(/^nosy_/, ''), 'base64').toString()) as string[];
      const { data, error } = await createClient(url, pub).rpc('add_build_check', { p_key: secret, p_report: { app: 'build', open: opened(seen).length, rooms: seen.rooms, tries: seen.tries, shut: !seen.findings.length, holes: seen.findings.map((f) => ({ title: headline(f), why: because(f) })) } });
      return error ? `The result was not added to your street: ${error.message}` : `Added to the history of ${data}.`;
    } catch { return 'The result was not added to your street. NOSY_KEY does not look like a build key.'; }
  };
  for (const s of seen.skipped) console.log(`Not fully checked: ${s.table}. Nosy could not add a test row (${s.why}).`);
  if (!seen.findings.length) console.log(`Nosy tried ${seen.tries} ways in and found nothing open.`);
  else {
    console.log(`Nosy tried ${seen.tries} ways in. ${seen.findings.length} worked.\n`);
    for (const f of seen.findings) console.log(`  ${headline(f)}\n    ${because(f)}\n    ${f.sql}\n`);
    if (fix) {
      const m = await mend(files, fine); writeFileSync(join(folder, m.file.name), m.file.sql);
      console.log(`Wrote ${join(folder, m.file.name)}. Tried again: ${m.stuck.length ? `${m.stuck.length} still open` : 'nothing open'}. Owners kept ${m.rights.kept} of ${m.rights.total} things they could do.`);
      process.exitCode = m.stuck.length ? 1 : 0;
    } else { console.log('Run it again with --fix to write the migration that shuts them.'); process.exitCode = 1; }
  }
  if (process.env.NOSY_KEY) console.log(await tell(process.env.NOSY_KEY));
} catch (e) { console.error(e instanceof BadMigration ? `${e.file} did not run: ${e.message}` : (e as Error).message); process.exitCode = 2; }
