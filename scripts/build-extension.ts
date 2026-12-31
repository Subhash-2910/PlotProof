import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

// The extension reuses the app's rules and page. Chrome cannot run TypeScript, so this copies them as JavaScript.
// The result is committed, so the "extension" folder can be loaded without building anything.
const root = new URL('../', import.meta.url);
const SHARED = ['ai', 'check', 'compare', 'domains', 'outcome', 'passages', 'policy-page', 'recorder', 'report', 'rules', 'summary', 'trackers'];
const PAGE = ['index.html', 'app.js', 'style.css', 'icon.svg'];

/** Every generated file, as [path inside "extension", content]. */
export async function buildFiles(): Promise<[path: string, content: string][]> {
  const read = (path: string) => readFile(new URL(path, root), 'utf8');
  const lib = SHARED.map(async (name): Promise<[string, string]> => {
    const js = stripTypeScriptTypes(await read(`src/${name}.ts`))
      .replace(/(from '\.\/[\w-]+)\.ts'/g, "$1.js'")
      .replace("from 'tldts'", "from './tldts.js'")
      .replace(/[ \t]+$/gm, '');
    return [`lib/${name}.js`, `// Generated from src/${name}.ts by "npm run build:extension".\n${js}`];
  });
  const page = PAGE.map(async (name): Promise<[string, string]> => [name, await read(`public/${name}`)]);
  const tldts = (await read('node_modules/tldts/dist/index.esm.min.js')).replace(/\n?\/\/# sourceMappingURL=.*/, '');
  return [
    ...(await Promise.all([...lib, ...page])),
    ['lib/tldts.js', `/*! tldts, MIT License\n${(await read('node_modules/tldts/LICENSE')).trim()}\n*/\n${tldts}`],
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await mkdir(new URL('extension/lib/', root), { recursive: true });
  const files = await buildFiles();
  await Promise.all(files.map(([path, content]) => writeFile(new URL(`extension/${path}`, root), content)));
  console.log(`Wrote ${files.length} files to extension/`);
}
