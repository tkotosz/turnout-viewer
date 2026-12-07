// The viewer in a real browser, served by the demo application (../demo) as an application runs it:
// the pipelines listed, the board drawn, constructs stepped into, every error wire ending at a
// handler (or leaving the board), Esc going back.
//   npm run ship && npm run e2e [-- <folder for screenshots>]
//   npm run e2e -- --docs        the library's docs/images: the demo application's pictures
//                                (example-…), and every docs snippet marked `// Viewer:`
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const pipeline = fileURLToPath(new URL('../../../../turnout/', import.meta.url));
// the application it serves, beside the library (its vendor/ links to ../turnout)
const demo = fileURLToPath(new URL('../../../../demo/', import.meta.url));
// a folder for screenshots; with --docs, the library's docs/images, named as the docs use them
const docs = process.argv[2] === '--docs';
const shots = docs
  ? (process.argv[3] ?? new URL('../../../../turnout/docs/images', import.meta.url).pathname)
  : process.argv[2];
// the demo application's pictures the docs show
const DOCS_NAMES = {
  '11-run': 'example-run',
  '2-choose': 'example-choose',
  '3-create': 'example-create-user',
  '4-validate': 'example-validate-all',
};

const freePort = () =>
  new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
const port = await freePort();
// runs to replay: the demo's recording, in a folder of its own
const traces = mkdtempSync(join(tmpdir(), 'turnout-e2e-traces-'));
execFileSync('php', ['record.php', traces], { cwd: demo, stdio: 'ignore' });
const server = spawn('php', ['vendor/bin/turnout', 'view', '--port', String(port), '--traces', traces], {
  cwd: demo,
  stdio: 'ignore',
  // its own process group: stopping it stops the PHP server it starts too
  detached: true,
});

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 860 } });
  page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
  for (let tries = 0; ; tries++) {
    try {
      await page.goto(`http://127.0.0.1:${port}/`);
      break;
    } catch (error) {
      if (tries > 30) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  const shoot = async (name) => {
    if (!shots || (docs && !DOCS_NAMES[name])) return;
    await page.screenshot({ path: docs ? `${shots}/${DOCS_NAMES[name]}.png` : `${shots}/viewer-${name}.png` });
  };
  const carried = async (from, rail) =>
    page.locator(`.wire.rail-${rail}[data-from="${from}"]`).first().getAttribute('data-carries');

  await page.waitForSelector('.chip');
  check((await page.locator('.pipelines button').allTextContents()).join() === 'Users', 'the pipelines are listed');
  check(
    (await page.locator('.chip').count()) === 5,
    'the board of Users is drawn: input, choose, two handlers, output',
  );
  check(
    (await page.locator('[data-chip="Output"]').textContent()).includes('never ✓'),
    'every error of Users is handled',
  );
  await page.click('[data-chip="Output"]');
  check(
    (await page.locator('.panel').textContent()).includes('none: every error is handled'),
    'the panel says no error leaves',
  );
  await shoot('1-users');

  await page.dblclick('[data-chip="choose"]');
  await page.waitForSelector('[data-chip="Create a user"]');
  check((await page.locator('.crumbs').textContent()).includes('choose'), 'choose stepped into, in the breadcrumb');
  check(
    (await carried('Input', 'value')) === 'Request' &&
      (await page.locator('.wire.rail-input:not(.empty)').count()) === 4,
    'the input comes on the value rail; what is not accepted goes on from choice to choice',
  );
  await shoot('2-choose');

  await page.dblclick('[data-chip="Create a user"]');
  await page.waitForSelector('[data-chip="SaveUser"]');
  check(
    (await carried('SaveUser', 'error')).includes('UserAlreadyExists'),
    'SaveUser adds its error to the error rail',
  );
  check(
    !(await carried('Answer a conflict', 'error')).includes('UserAlreadyExists'),
    'its handler takes it off the error rail',
  );
  await page.click('[data-chip="SaveUser"]');
  check(
    (await page.locator('.panel').textContent()).includes('UserAlreadyExists → Answer a conflict'),
    'the panel says where an error goes',
  );
  await shoot('3-create');

  await page.dblclick('[data-chip="Answer a conflict"]');
  await page.waitForSelector('[data-chip="LogConflict"]');
  check(
    (await carried('Input', 'value')) === 'UserAlreadyExists',
    'a handler that is a pipeline opens, the error it takes on its value rail',
  );
  await shoot('6-handler');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-chip="SaveUser"]');
  await page.dblclick('[data-chip="validate all"]');
  await page.waitForSelector('[data-chip="by name"]');
  check(
    (await page.locator('.wire.rail-value[data-to="by name"]').count()) === 5 &&
      (await page.locator('.wire.rail-error[data-to="by name"]').count()) === 5 &&
      (await page.locator('[data-chip="email"]').count()) === 1,
    'all five checks, each by its name, go into the chip gathering their values, each with its value and its error',
  );
  await shoot('4-validate');

  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-chip="SaveUser"]');
  check(true, 'Esc goes back');
  await page.locator('.crumbs button', { hasText: 'choose' }).click();
  await page.dblclick('[data-chip="List users"]');
  await page.waitForSelector('[data-chip="Audit"]');
  await shoot('10-list');
  await page.dblclick('[data-chip="Describe every user"]');
  await page.waitForSelector('[data-chip="each Describe a user"]');
  await shoot('5-nested');
  await page.dblclick('[data-chip="each Describe a user"]');
  await page.waitForSelector('[data-chip="Describe"]');
  check((await page.locator('.crumbs .note').textContent()).includes('every item'), 'an each opens its item pipeline');

  await page.locator('.crumbs button', { hasText: 'choose' }).click();
  await page.dblclick('[data-chip="Import users"]');
  await page.waitForSelector('[data-chip="validate each Check a row"]');
  check(
    (await carried('validate each Check a row', 'error')) === 'NotAccepted, Invalid',
    "a validate each collects the rows' problems into one Invalid",
  );
  await shoot('8-import');
  await page.locator('.crumbs button', { hasText: 'choose' }).click();
  await page.dblclick('[data-chip="Compare two users"]');
  await page.dblclick('[data-chip="all"]');
  await page.waitForSelector('[data-chip="by name"]');
  check(
    (await page.locator('.wire.rail-value[data-to="by name"]').count()) === 2 &&
      (await page.locator('[data-chip="first"]').count()) === 1,
    'an all gathers its two parts, each by its name',
  );
  await shoot('9-all');

  // a run replayed: the newest kept, a request for no page
  await page.locator('.crumbs button').first().click();
  await page.waitForSelector('.run');
  check((await page.locator('.run').count()) === 10, 'the runs kept are listed');
  check(
    (await page.locator('.run.failed').count()) === 1 &&
      (await page.locator('.run.failed').textContent()).includes('store down'),
    'the run where something broke is listed as failed',
  );
  await page.locator('.run', { hasText: 'GET /nowhere' }).click();
  await page.waitForSelector('.replay');
  check(
    (await page.locator('[data-chip="choose"] .run-tag').getAttribute('data-badge')) === '✖ NoneAccepted',
    'a run replayed: choose tagged with the error it gave',
  );
  check(
    (await page.locator('[data-chip="Something broke"] .run-tag').getAttribute('data-badge')) === 'not run',
    'a chip the run did not reach is tagged not run',
  );
  check(
    (await page.locator('.wire.on-path[data-from="No such page"]').first().getAttribute('data-carried')) ===
      'Response(status: 404, body: "no such page")',
    'the path the run took is lit, with the value that passed',
  );
  await page.click('[data-chip="Output"]');
  check(
    (await page.locator('.this-run').textContent()).includes('went out Response(status: 404'),
    'the Output says what went out',
  );
  await shoot('11-run');
  await page.click('[aria-label="Next step"]');
  await page.click('[aria-label="Next step"]');
  await page.waitForSelector('.crumbs button');
  check(
    (await page.locator('.cursor').textContent()).includes('step 2 of') &&
      (await page.locator('.crumbs').textContent()).includes('Create a user'),
    'stepping opens the board the step is on, and says where it is',
  );
  check((await page.locator('.chip.current').count()) === 1, 'the chip of the step is outlined');
  await shoot('12-step');
  await page.click('[title="Show the whole run again"]');
  await page.locator('.crumbs button').first().click();
  await page.dblclick('[data-chip="choose"]');
  await page.waitForSelector('[data-chip="Compare two users"]');
  check(
    (await page.locator('[data-chip="Compare two users"] .run-tag').getAttribute('data-badge')) === '✖ NotAccepted',
    'stepping inside keeps the run: every route declined',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.replay', { state: 'detached' });
  check(true, 'Esc on the top board stops replaying');

  // where one is lives in the address: a reload lands in the same place, back goes back
  await page.dblclick('[data-chip="choose"]');
  await page.dblclick('[data-chip="Create a user"]');
  await page.waitForSelector('[data-chip="SaveUser"]');
  await page.click('[data-chip="SaveUser"]');
  const address = new URL(page.url());
  check(
    address.pathname === '/Users/choose/create-a-user' && address.searchParams.get('chip') === 'saveuser',
    'the address says where one is: the boards opened, the chip picked',
  );
  await page.reload();
  await page.waitForSelector('[data-chip="SaveUser"]');
  check(
    (await page.locator('.crumbs').textContent()).includes('Create a user') &&
      (await page.locator('.panel h2').textContent()) === 'SaveUser',
    'a reload lands in the same place',
  );
  await page.goBack();
  await page.waitForSelector('[data-chip="Create a user"]');
  check(new URL(page.url()).pathname === '/Users/choose', 'the browser goes back a board');
  await page.locator('.crumbs button').first().click();
  await page.locator('.run', { hasText: 'GET /nowhere' }).click();
  await page.waitForSelector('.replay');
  await page.click('[aria-label="Next step"]');
  await page.click('[aria-label="Next step"]');
  await page.waitForSelector('.crumbs button');
  await page.reload();
  await page.waitForSelector('.replay .replaying');
  check(
    (await page.locator('.cursor').textContent()).includes('step 2 of') &&
      (await page.locator('.crumbs').textContent()).includes('Create a user'),
    'the run replayed and its step are in the address too',
  );
  await page.goto(`http://127.0.0.1:${port}/Users?run=20000101-000000-000000-0000`);
  await page.waitForSelector('.replay.missing');
  check(true, 'a run in the address that is not kept here is said so');
  await page.click('.replay .close');

  // BrokenPipe drawn or not
  await page.waitForSelector('[data-chip="Something broke"]');
  await page.click('.toggle input');
  await page.waitForSelector('[data-chip="Something broke"]', { state: 'detached' });
  check(
    (await page.locator('.chip').count()) === 4 && new URL(page.url()).searchParams.get('broken') === 'hidden',
    'BrokenPipe hidden: its handler left out, and the address says so',
  );
  await page.locator('.run', { hasText: 'store down' }).click();
  await page.waitForSelector('[data-chip="Something broke"]');
  check(
    (await page.locator('.toggle input').isDisabled()) && (await page.locator('.toggle input').isChecked()),
    'a run where something broke draws BrokenPipe anyway',
  );
  await page.click('.replay .close');
  await page.waitForSelector('[data-chip="Something broke"]', { state: 'detached' });
  await page.click('.toggle input');
  await page.waitForSelector('[data-chip="Something broke"]');

  // a window resized: the board is fitted again
  const fitted = await page.locator('.layer').getAttribute('style');
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.waitForFunction((style) => document.querySelector('.layer')?.getAttribute('style') !== style, fitted);
  check(true, 'the board is fitted again when the window changes size');
  await page.setViewportSize({ width: 1500, height: 860 });

  // live: a run recorded while the viewer is open comes in by itself
  const before = await page.locator('.run').count();
  execFileSync('php', ['record.php', traces], { cwd: demo, stdio: 'ignore' });
  await page.waitForFunction((count) => document.querySelectorAll('.run').length > count, before, { timeout: 10000 });
  check(true, 'runs recorded while the viewer is open come in by themselves');
} finally {
  await browser.close();
  process.kill(-server.pid);
  rmSync(traces, { recursive: true, force: true });
}
if (docs) {
  await drawTheDocsSnippets();
}

/**
 * Every docs snippet marked `// Viewer: <image> $pipeline [› chip …]`: the docs test lists them
 * (var/docs/pipelines.php, var/docs/shots.json); each is served, the chips of its path opened,
 * and its board written to docs/images/<image>.png.
 */
async function drawTheDocsSnippets() {
  execFileSync('php', ['tests/docs-snippets.php'], { cwd: pipeline, stdio: 'inherit' });
  const list = JSON.parse(readFileSync(join(pipeline, 'var/docs/shots.json'), 'utf8'));
  const docsPort = await freePort();
  const docsServer = spawn(
    'php',
    ['bin/turnout', 'view', '--port', String(docsPort), '--pipelines', 'var/docs/pipelines.php'],
    {
      cwd: pipeline,
      stdio: 'ignore',
      detached: true,
    },
  );
  const docsBrowser = await chromium.launch();
  try {
    const page = await docsBrowser.newPage({ viewport: { width: 1700, height: 560 } });
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    for (let tries = 0; ; tries++) {
      try {
        await page.goto(`http://127.0.0.1:${docsPort}/?fit`);
        break;
      } catch (error) {
        if (tries > 30) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    for (const shot of list) {
      await page.locator('.pipelines button', { hasText: new RegExp(`^${shot.image}$`) }).click();
      await page.waitForSelector('.chip');
      for (const chip of shot.path) {
        await page.dblclick(`[data-chip="${chip}"]`);
        await page.waitForSelector('.crumbs button');
      }
      await page.locator('.stage').screenshot({ path: `${shots}/${shot.image}.png` });
      check(true, `docs picture ${shot.image}`);
    }
  } finally {
    await docsBrowser.close();
    process.kill(-docsServer.pid);
  }
}

if (failures.length > 0) {
  console.log(`\n${failures.length} failed:\n${failures.join('\n')}`);
  process.exit(1);
}
