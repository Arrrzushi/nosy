import type { File } from './engine/platform.ts';

/** Reads the migrations folder of a public GitHub project, straight from this browser. */
export async function fromGitHub(text: string): Promise<{ files: File[]; name: string; source: string }> {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^/\s]+)(?:\/(\S*?))?)?\/?$/i.exec(text.trim()) ?? /^([\w-][\w.-]*)\/([\w.-]+)$/.exec(text.trim());
  if (!m) throw new Error('Paste an address like github.com/you/your-app.');
  const [, owner, repo, at, under = ''] = m, api = `https://api.github.com/repos/${owner}/${repo}`;
  const get = async (url: string) => {
    const r = await fetch(url).catch(() => { throw new Error('GitHub did not answer. Check your connection and try again.'); });
    if (r.status === 404) throw new Error('GitHub has no public project there. For a private one, choose the folder from your computer.');
    if (r.status === 403 || r.status === 429) throw new Error('GitHub is limiting how often this network can ask. Wait a few minutes, or choose the folder from your computer.');
    if (!r.ok) throw new Error(`GitHub answered with an error (${r.status}).`); return r;
  };
  const branch = at ?? ((await (await get(api)).json()) as { default_branch: string }).default_branch;
  const tree = (await (await get(`${api}/git/trees/${encodeURIComponent(branch)}?recursive=1`)).json()) as { tree: { path: string; type: string; size?: number }[] };
  const folders = new Map<string, { path: string; size: number }[]>();
  for (const f of tree.tree) {
    const cut = f.path.lastIndexOf('/'), folder = f.path.slice(0, Math.max(0, cut));
    if (f.type !== 'blob' || !f.path.endsWith('.sql') || !/(^|\/)migrations$/.test(folder) || /(^|\/)node_modules\//.test(f.path) || (under && !f.path.startsWith(under))) continue;
    folders.set(folder, [...(folders.get(folder) ?? []), { path: f.path, size: f.size ?? 0 }]);
  }
  // The folder nearest the top is the app's own.
  const [picked] = [...folders].sort(([a], [b]) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  if (!picked) throw new Error('That project has no migrations folder with .sql files in it.');
  if (picked[1].length > 300 || picked[1].reduce((n, f) => n + f.size, 0) > 2_000_000) throw new Error('That folder is too big for a browser tab. Use the command line version.');
  const files = await Promise.all(picked[1].map(async (f) => ({ name: f.path.split('/').at(-1)!, sql: await (await get(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${f.path.split('/').map(encodeURIComponent).join('/')}`)).text() })));
  const top = picked[0].replace(/\/?migrations$/, '');
  return { files, name: (top.split('/').at(-1) || repo).slice(0, 60), source: `https://github.com/${owner}/${repo}${at || top ? `/tree/${branch}${top ? `/${top}` : ''}` : ''}` };
}
