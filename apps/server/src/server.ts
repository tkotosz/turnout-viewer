// The viewer, served on the documents it is started on: every `.json` file under the folders (or
// the files) given is read on each request, so documents written while it runs come in.
//   node apps/server/src/server.ts [--port 8070] [--editor vscode|zed|phpstorm --root <project>] <folder or file> …
// It answers what the viewer asks (GET /api/pipelines: their names; GET /api/pipeline?name=…: one,
// its newest version, or …&version=…: the one asked for; GET /api/runs?name=…: its runs, newest first; GET /api/run?name=…&id=…: one;
// GET /api/editor: the address opening a step's file in the editor, or null), and serves the
// viewer's build (apps/web/dist) for every other address. The documents give files relative to
// their project: with an editor (--editor, or TURNOUT_EDITOR) and the project's folder (--root),
// a step's file is a link opening it in the editor; with none, there are no links.

import { createServer, type ServerResponse } from 'node:http';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  libraryOf,
  namesIn,
  pipelineIn,
  runsIn,
  traceIn,
  type Library,
  type Read,
} from '../../../packages/core/src/library.ts';
import { editorLink } from './editor.ts';
import { schemaProblem } from './schemas.ts';

const dist = fileURLToPath(new URL('../../web/dist/', import.meta.url));
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

function options(args: string[]): { port: number; paths: string[]; editor: string | null } {
  let port = 8070;
  let editor = process.env['TURNOUT_EDITOR'] ?? '';
  let root = '';
  const paths: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const argument = args[index] ?? '';
    if (argument === '--port') {
      port = Number(args[++index]);
    } else if (argument === '--editor') {
      editor = args[++index] ?? '';
    } else if (argument === '--root') {
      root = resolve(args[++index] ?? '.');
    } else {
      paths.push(resolve(argument));
    }
  }
  if (!Number.isInteger(port) || port <= 0) {
    console.error('turnout viewer: --port takes a number');
    process.exit(1);
  }
  const link = editorLink(editor, root);
  if (editor !== '' && link === null) {
    console.error(
      'turnout viewer: --editor is vscode, zed, phpstorm, or an address with {file} and {line}; one with {path}, or a known editor, needs --root <project>',
    );
    process.exit(1);
  }

  return { port, paths, editor: link };
}

/** The `.json` files under a folder (every level), or the file itself. */
async function jsonFiles(path: string): Promise<string[]> {
  const info = await stat(path).catch(() => null);
  if (info === null) {
    return [];
  }
  if (info.isFile()) {
    return path.endsWith('.json') ? [path] : [];
  }
  const entries = await readdir(path, { withFileTypes: true });
  const found = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory() || entry.name.endsWith('.json') ? jsonFiles(join(path, entry.name)) : Promise.resolve([]),
    ),
  );

  return found.flat();
}

async function read(file: string): Promise<Read> {
  try {
    const [text, info] = await Promise.all([readFile(file, 'utf8'), stat(file)]);

    return { file, modified: info.mtimeMs, data: JSON.parse(text) as unknown };
  } catch {
    // unreadable, or not JSON (perhaps still being written): skipped this time
    return { file, modified: 0, data: null };
  }
}

const told = new Set<string>();

async function load(paths: string[]): Promise<Library> {
  const files = (await Promise.all(paths.map(jsonFiles))).flat();
  const library = libraryOf(await Promise.all(files.map(read)), schemaProblem);
  for (const { file, reason } of library.skipped) {
    if (!told.has(file)) {
      told.add(file);
      console.warn(`skipped ${file}: ${reason}`);
    }
  }

  return library;
}

function answer(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

async function serveFile(response: ServerResponse, path: string): Promise<void> {
  const wanted = resolve(dist, `.${decodeURIComponent(path)}`);
  const inside = wanted.startsWith(dist.endsWith(sep) ? dist : dist + sep);
  const info = inside ? await stat(wanted).catch(() => null) : null;
  // the viewer's addresses are deep (/Users/choose/…): anything not a file is the viewer
  const file = info?.isFile() === true ? wanted : join(dist, 'index.html');
  try {
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(503, { 'Content-Type': 'text/plain' });
    response.end('The viewer is not built: npm run build\n');
  }
}

const { port, paths, editor } = options(process.argv.slice(2));
if (paths.length === 0) {
  console.warn('No folders given: nothing to show. Start it on folders of documents: npm start -- <folder> …');
}

createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (!url.pathname.startsWith('/api/')) {
    void serveFile(response, url.pathname);

    return;
  }
  if (url.pathname === '/api/editor') {
    answer(response, 200, { link: editor });

    return;
  }
  const name = url.searchParams.get('name') ?? '';
  load(paths).then(
    (library) => {
      if (url.pathname === '/api/pipelines') {
        answer(response, 200, namesIn(library));
      } else if (url.pathname === '/api/pipeline') {
        const version = url.searchParams.get('version') ?? undefined;
        const pipeline = pipelineIn(library, name, version);
        answer(
          response,
          pipeline === undefined ? 404 : 200,
          pipeline ?? { error: version === undefined ? `no pipeline ${name}` : `no version ${version} of ${name}` },
        );
      } else if (url.pathname === '/api/runs') {
        answer(response, 200, runsIn(library, name));
      } else if (url.pathname === '/api/run') {
        const trace = traceIn(library, name, url.searchParams.get('id') ?? '');
        answer(response, trace === undefined ? 404 : 200, trace ?? { error: 'no such run' });
      } else {
        answer(response, 404, { error: `no ${url.pathname}` });
      }
    },
    (error: unknown) => answer(response, 500, { error: String(error) }),
  );
}).listen(port, '127.0.0.1', () => {
  console.log(`The viewer, on http://127.0.0.1:${port} (Ctrl+C to stop)`);
});
