// The documents the end-to-end run is started on (apps/web/e2e/documents/), written again by the demo
// application beside the viewer (../demo, with its dependencies installed): its pipelines (the
// application and its console commands) and a few runs of each. Run it when the demo changes.
//   npm run e2e:documents
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const documents = fileURLToPath(new URL('./documents/', import.meta.url));
const demo = fileURLToPath(new URL('../../../../demo/', import.meta.url));

const written = mkdtempSync(join(tmpdir(), 'turnout-e2e-documents-'));
try {
  execFileSync('php', ['write.php', written], { cwd: demo, stdio: 'inherit' });
  // committed, so nothing of the machine that wrote them: the documents give files relative to the project
  const files = readdirSync(written, { recursive: true }).filter((file) => String(file).endsWith('.json'));
  for (const file of files) {
    if (readFileSync(join(written, String(file)), 'utf8').includes(demo.replace(/\/$/, ''))) {
      throw new Error(`${file} names the demo's folder on this machine`);
    }
  }
  rmSync(documents, { recursive: true, force: true });
  cpSync(written, documents, { recursive: true });
  console.log(`${files.length} documents written to ${documents}`);
} finally {
  rmSync(written, { recursive: true, force: true });
}
