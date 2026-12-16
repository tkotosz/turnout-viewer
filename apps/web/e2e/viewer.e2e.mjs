// The viewer in a real browser, its server (bin/turnout-viewer) started on the documents the demo
// application writes (committed in e2e/documents/, written again by `npm run e2e:documents`): the
// pipelines listed, the board drawn, constructs stepped into, every error wire ending at a handler
// (or leaving the board), Esc going back, runs replayed, new runs coming in, examples listed apart,
// a scenario tried (a server given InMemoryTries, e2e/tries-router.php), and a piece of code run in
// the scratchpad (a server given InMemoryScratchpad, e2e/scratch-router.php).
//   npm run build && npm run e2e [-- <folder for screenshots>]
//   TURNOUT_E2E_PORTS=18300 npm run e2e   its servers on 18300 and the ports after it, not on any free one
//   npm run e2e -- --docs        the pictures of the docs: the demo application's (example-…, in
//                                the library's docs/images and this repository's), and every
//                                library docs snippet marked `<!-- Viewer: -->` (../pipeline/docs/images):
//                                the library beside the viewer needed
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const viewer = fileURLToPath(new URL('../../../', import.meta.url));
const server = join(viewer, 'bin/turnout-viewer');
// the library beside it (its docs' snippets): for --docs only
const pipeline = fileURLToPath(new URL('../../../../pipeline/', import.meta.url));
// the folder the demo's documents give their files from, for the editor's links (none needed here)
const demo = '/work/demo';
// a folder for screenshots; with --docs, the docs' pictures, named as the docs use them
const docs = process.argv[2] === '--docs';
const shots = docs ? (process.argv[3] ?? join(pipeline, 'docs/images')) : process.argv[2];
const viewerImages = docs ? (process.argv[3] ?? join(viewer, 'docs/images')) : null;
// the demo application's pictures the docs show: the library's one, and this repository's README's
const DOCS_NAMES = {
  '11-run': [viewerImages, 'example-run'],
  '2-choose': [viewerImages, 'example-choose'],
  '3-create': [shots, 'example-create-user'],
  '4-validate': [viewerImages, 'example-validate-all'],
};

// the ports its servers listen on: from TURNOUT_E2E_PORTS on when given (a range kept for it on a
// machine others use), any free one otherwise
let nextPort = Number(process.env.TURNOUT_E2E_PORTS ?? 0);
const freePort = () =>
  nextPort > 0
    ? Promise.resolve(nextPort++)
    : new Promise((resolve) => {
        const probe = createServer().listen(0, '127.0.0.1', () => {
          const { port } = probe.address();
          probe.close(() => resolve(port));
        });
      });
const port = await freePort();
// the demo's pipelines and runs, copied into a folder of their own (the run changes and adds documents)
const documents = mkdtempSync(join(tmpdir(), 'turnout-e2e-documents-'));
cpSync(fileURLToPath(new URL('./documents/', import.meta.url)), documents, { recursive: true });
// a folder of examples, empty until the run writes examples into it
const examples = mkdtempSync(join(tmpdir(), 'turnout-e2e-examples-'));
const served = spawn('php', [server, '--port', String(port), '--examples', examples, documents], {
  stdio: 'ignore',
  // its own process group, stopped as one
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
    const [folder, file] = docs ? DOCS_NAMES[name] : [shots, `viewer-${name}`];
    await page.screenshot({ path: `${folder}/${file}.png` });
  };
  const carried = async (from, rail) =>
    page.locator(`.wire.rail-${rail}[data-from="${from}"]`).first().getAttribute('data-carries');

  await page.waitForSelector('.chip');
  check(
    (await page.locator('.pipelines button').allTextContents()).join() ===
      'Delete matching users command,Sign up command,Users API',
    'the pipelines are listed: the console commands, and the application',
  );
  // a console command: its board, and its runs labeled with the command
  await page.locator('.pipelines button', { hasText: /^Sign up command$/ }).click();
  await page.waitForSelector('[data-chip="ToNewUser"]');
  check(
    (await page.locator('.chip').count()) === 8,
    'the board of Sign up command is drawn: input, three steps, three handlers, output',
  );
  check(
    (await page.locator('[data-chip="Output"]').textContent()).includes('never ✓'),
    'every error of Sign up command is answered',
  );
  await page.waitForSelector('.run');
  check(
    (await page.locator('.run', { hasText: 'users:sign-up' }).count()) === 2,
    "the command's runs are listed, labeled with the command",
  );
  await page.locator('.pipelines button', { hasText: /^Users API$/ }).click();
  await page.waitForSelector('[data-chip="Choose the endpoint"]');
  check(
    (await page.locator('.chip').count()) === 7,
    'the board of Users API is drawn: input, the same-origin check, the choose, three handlers, output',
  );
  check(
    (await page.locator('[data-chip="Output"]').textContent()).includes('never ✓'),
    'every error of Users API is handled',
  );
  await page.click('[data-chip="Output"]');
  check(
    (await page.locator('.panel').textContent()).includes('none: every error is handled'),
    'the panel says no error leaves',
  );
  await shoot('1-users');

  await page.dblclick('[data-chip="Choose the endpoint"]');
  await page.waitForSelector('[data-chip="Sign up endpoint"]');
  check(
    (await page.locator('.crumbs').textContent()).includes('Choose the endpoint'),
    'choose stepped into, in the breadcrumb',
  );
  check(
    (await carried('Input', 'value')) === 'ServerRequestInterface' &&
      (await page.locator('.wire[data-from="Input"]').count()) === 9 &&
      (await page.locator('[data-chip="first accepted"]').count()) === 1,
    'the choices in a column, the input going to each',
  );
  const split = await page
    .locator('.wire[data-from="Input"] .rail-line')
    .evaluateAll((paths) => paths.map((path) => path.getAttribute('d')));
  check(
    split.every((d) => /^M [\d.]+ [\d.]+ H [\d.]+ V [\d.]+ H [\d.]+$/.test(d)) &&
      new Set(split.map((d) => d.split(' H ')[1].split(' V ')[0])).size === 1,
    'the input split squared: level to one trunk, along it, level into each choice',
  );
  await page.click('[data-chip="first accepted"]');
  check(
    (await page.locator('.panel .routes li').count()) >= 9 &&
      (await page.locator('.panel .routes li').first().textContent()) === 'Sign up endpoint: ResponseInterface' &&
      (await page.locator('.panel .routes li .chip-name').first().textContent()) === 'Sign up endpoint',
    'the gathering chip takes from each choice, one a line, the choice named as code',
  );
  await shoot('2-choose');

  // the endpoint, then the use case it runs
  await page.dblclick('[data-chip="Sign up endpoint"]');
  await page.waitForSelector('[data-chip="Read NewUser"]');
  check(
    (await carried('Sign up', 'error')).split(', ').includes('Invalid') &&
      !(await carried('ReportInvalid', 'error')).split(', ').includes('Invalid'),
    "the endpoint's handler takes the use case's Invalid off the error rail",
  );
  await page.dblclick('[data-chip="Sign up"]');
  await page.waitForSelector('[data-chip="SaveAccount"]');
  check(
    (await page.locator('.crumbs').textContent()).match(/Sign up/g)?.length === 2,
    'the use case opens from its endpoint, both in the breadcrumb',
  );
  check(
    (await carried('SaveAccount', 'error')).includes('UserAlreadyExists'),
    'SaveAccount adds its error to the error rail',
  );
  check(
    (await carried('Note a conflict', 'error')).includes('UserAlreadyExists'),
    'its handler notes it and gives it back on the error rail',
  );
  await page.click('[data-chip="SaveAccount"]');
  check(
    (await page.locator('.panel').textContent()).includes('UserAlreadyExists → Note a conflict'),
    'the panel says where an error goes',
  );
  check(
    (await page.locator('.panel .where').textContent()).includes(
      'Turnout\\Demo\\Application\\SignUp\\Component\\SaveAccount',
    ) &&
      /src\/Application\/SignUp\/Component\/SaveAccount\.php:\d+/.test(
        await page.locator('.panel .where').textContent(),
      ) &&
      (await page.locator('.panel .where .copy').count()) === 2,
    'the panel says where a step is written: its class by its full name, its file and line, each to copy',
  );
  check((await page.locator('.panel .file-link').count()) === 0, 'no editor given: no links');
  await shoot('3-create');
  check(
    (await page.locator('.panel .routes').textContent()).includes(
      'A user with this name or email address is kept already.',
    ),
    "an error says what it is: its doc comment's first sentence",
  );
  await page
    .locator('.panel .type-link', { hasText: /^Account$/ })
    .first()
    .click();
  check(
    (await page.locator('.panel .type-card').first().textContent()).includes('Account'),
    'a type in the panel opens what it is, under it',
  );
  await page
    .locator('.panel .type-card .type-link', { hasText: /^User$/ })
    .first()
    .click();
  check(
    (await page.locator('.panel .type-card .type-card').count()) === 1,
    "a field's type in the details opens what it is too",
  );
  await page.click('[data-chip="Note a conflict"]');
  check(
    (await page.locator('.panel .type-link.opened').count()) === 0 &&
      (await page.locator('.panel .type-text .type-card').count()) === 0,
    'another chip selected: its types start closed, nothing open from the one before',
  );
  await page.click('[data-chip="SaveAccount"]');
  // the checks made into a ValidSignUp (validateAll's into): the class on the rail, not their values by name
  await page.locator('.rail-label', { hasText: 'ValidSignUp' }).click();
  check(
    (await page.locator('.panel h2').textContent()) === 'The value rail' &&
      (await page.locator('.panel').textContent()).includes('ValidSignUp'),
    'a rail clicked: the rail in the panel, with its type',
  );
  check(
    (await page.locator('.panel .kind .chip-name').allTextContents()).join() === 'validate all,NewAccount' &&
      (await page.locator('.panel .hint').textContent()) === "Click a chip, or a rail's label, to see what it is.",
    "a rail's panel names its chips as code; the hint says what to click while looking",
  );
  await page.click('[data-chip="Input"]');
  check(
    (await page.locator('.panel .type-card').first().textContent()).includes('NewUser') &&
      (await page.locator('.panel .type-card .fields').first().textContent()).includes('email: string'),
    "the Input's type in the panel: what it is, its fields",
  );
  const edge = await page.locator('.panel-edge').boundingBox();
  const narrow = (await page.locator('.panel').boundingBox()).width;
  await page.mouse.move(edge.x + 2, edge.y + 200);
  await page.mouse.down();
  await page.mouse.move(edge.x - 120, edge.y + 200, { steps: 5 });
  await page.mouse.up();
  const wide = (await page.locator('.panel').boundingBox()).width;
  await page.dblclick('.panel-edge');
  check(
    Math.round(wide - narrow) === 122 && Math.round((await page.locator('.panel').boundingBox()).width) === 300,
    "the panel's edge drags it wider; a double-click gives it its usual width",
  );
  await page.click('[data-chip="SaveAccount"]');

  await page.dblclick('[data-chip="Note a conflict"]');
  await page.waitForSelector('[data-chip="LogConflict"]');
  check(
    (await carried('Input', 'value')) === 'UserAlreadyExists',
    'a handler that is a pipeline opens, the error it takes on its value rail',
  );
  await shoot('6-handler');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-chip="SaveAccount"]');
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
  await page.waitForSelector('[data-chip="SaveAccount"]');
  check(true, 'Esc goes back');
  await page.locator('.crumbs button', { hasText: 'Choose the endpoint' }).click();
  await page.dblclick('[data-chip="List users endpoint"]');
  await page.waitForSelector('[data-chip="RespondWithUsers"]');
  await shoot('10-list');

  await page.locator('.crumbs button', { hasText: 'Choose the endpoint' }).click();
  await page.dblclick('[data-chip="Import users endpoint"]');
  await page.waitForSelector('[data-chip="Read Import"]');
  await page.dblclick('[data-chip="Import users"]');
  await page.waitForSelector('[data-chip="validate each Check a row"]');
  check(
    (await carried('validate each Check a row', 'error')) === 'Invalid',
    "a validate each collects the rows' problems into one Invalid",
  );
  await shoot('8-import');
  await page.dblclick('[data-chip="each Save a user"]');
  await page.waitForSelector('[data-chip="SaveUser"]');
  check((await page.locator('.crumbs .note').textContent()).includes('every item'), 'an each opens its item pipeline');
  await page.locator('.crumbs button', { hasText: 'Choose the endpoint' }).click();
  await page.dblclick('[data-chip="Compare two users endpoint"]');
  await page.waitForSelector('[data-chip="Read Pair"]');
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
  check(
    (await page.locator('.run').count()) === 10 &&
      (await page.locator('.runs-all').textContent()) === 'Show all 18 runs' &&
      (await page.locator('.runs h3').first().textContent()) === 'Runs 18',
    'the newest runs kept are listed, the heading saying how many there are',
  );
  await page.click('.runs-all');
  check(
    (await page.locator('.run').count()) === 18 && (await page.locator('.runs-all').count()) === 0,
    'every run kept is listed on Show all',
  );
  check(
    (await page.locator('.run.failed').count()) === 1 &&
      (await page.locator('.run.failed').textContent()).includes('POST /users'),
    'the run where something broke is listed as failed',
  );
  await page.locator('.run', { hasText: 'GET (no route)' }).click();
  await page.waitForSelector('.replay');
  check(
    (await page.locator('[data-chip="Choose the endpoint"] .run-tag').getAttribute('data-badge')) === '✖ NoneAccepted',
    'a run replayed: choose tagged with the error it gave',
  );
  check(
    (await page.locator('[data-chip="Something broke"] .run-tag').getAttribute('data-badge')) === 'not run',
    'a chip the run did not reach is tagged not run',
  );
  check(
    (await page.locator('.wire.on-path[data-from="No such route"]').first().getAttribute('data-carried')) ===
      'Response(status: 404, headers: array(1), body: array(2))',
    'the path the run took is lit, with the value that passed',
  );
  await page.locator('.wire.on-path[data-from="No such route"] .value-bubble').first().click();
  check(
    (await page.locator('.panel .hint').textContent()) === 'Click a chip, or a value on a rail, to see what it is.',
    'in a replay, the hint says to click a value on a rail',
  );
  await page.click('[data-chip="Output"]');
  check(
    (await page.locator('.this-run').textContent()).includes('went out Response(status: 404'),
    'the Output says what went out: the response, with its status',
  );
  await shoot('11-run');
  // the same-origin check in and out, choose, then the first route inside it
  for (let step = 0; step < 4; step++) await page.click('[aria-label="Next step"]');
  await page.waitForSelector('.crumbs button');
  check(
    (await page.locator('.cursor').textContent()).includes('step 4 of') &&
      (await page.locator('.crumbs').textContent()).includes('Sign up'),
    'stepping opens the board the step is on, and says where it is',
  );
  check((await page.locator('.chip.current').count()) === 1, 'the chip of the step is outlined');
  await shoot('12-step');
  await page.click('[title="Show the whole run again"]');
  await page.locator('.crumbs button').first().click();
  await page.dblclick('[data-chip="Choose the endpoint"]');
  await page.waitForSelector('[data-chip="Compare two users endpoint"]');
  check(
    (await page.locator('[data-chip="Compare two users endpoint"] .run-tag').getAttribute('data-badge')) ===
      '✖ NotAccepted',
    'stepping inside keeps the run: every route declined',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.replay', { state: 'detached' });
  check(true, 'Esc on the top board stops replaying');

  // where one is lives in the address: a reload lands in the same place, back goes back
  await page.dblclick('[data-chip="Choose the endpoint"]');
  await page.dblclick('[data-chip="Sign up endpoint"]');
  await page.waitForSelector('[data-chip="Read NewUser"]');
  await page.dblclick('[data-chip="Sign up"]');
  await page.waitForSelector('[data-chip="SaveAccount"]');
  await page.click('[data-chip="SaveAccount"]');
  const address = new URL(page.url());
  check(
    address.pathname === '/Users%20API/choose-the-endpoint/sign-up-endpoint/sign-up' &&
      address.searchParams.get('chip') === 'saveaccount',
    'the address says where one is: the boards opened, the chip picked',
  );
  await page.reload();
  await page.waitForSelector('[data-chip="SaveAccount"]');
  check(
    (await page.locator('.crumbs').textContent()).includes('Sign up') &&
      (await page.locator('.panel h2').textContent()) === 'SaveAccount',
    'a reload lands in the same place',
  );
  await page.goBack();
  await page.waitForSelector('[data-chip="Read NewUser"]');
  check(
    new URL(page.url()).pathname === '/Users%20API/choose-the-endpoint/sign-up-endpoint',
    'the browser goes back a board',
  );
  await page.locator('.crumbs button').first().click();
  await page.locator('.run', { hasText: 'GET (no route)' }).click();
  await page.waitForSelector('.replay');
  // the same-origin check in and out, choose, then the first route inside it
  for (let step = 0; step < 4; step++) await page.click('[aria-label="Next step"]');
  await page.waitForSelector('.crumbs button');
  await page.reload();
  await page.waitForSelector('.replay .replaying');
  check(
    (await page.locator('.cursor').textContent()).includes('step 4 of') &&
      (await page.locator('.crumbs').textContent()).includes('Sign up'),
    'the run replayed and its step are in the address too',
  );
  await page.goto(`http://127.0.0.1:${port}/Users%20API?run=20000101-000000-000000-0000`);
  await page.waitForSelector('.replay.missing');
  check(true, 'a run in the address that is not kept here is said so');
  await page.click('.replay .close');

  // a run of an earlier version: replayed on that version's board, when its document is kept
  const usersFile = readdirSync(join(documents, '_pipelines')).find((file) => file.startsWith('users-api-'));
  const users = JSON.parse(readFileSync(join(documents, '_pipelines', usersFile), 'utf8'));
  users.version = '0123456789ab';
  users.stages.find((stage) => stage.title === 'No such route').title = 'No such route (as it was)';
  const earlier = join(documents, '_pipelines', 'users-api-earlier.json');
  writeFileSync(earlier, JSON.stringify(users));
  utimesSync(earlier, new Date('2020-01-01'), new Date('2020-01-01'));
  const nowhere = readdirSync(join(documents, 'users-api'))
    .map((file) => JSON.parse(readFileSync(join(documents, 'users-api', file), 'utf8')))
    .find((run) => run.label === 'GET (no route)');
  const ranOn = (id, version) => {
    writeFileSync(join(documents, 'users-api', `${id}.json`), JSON.stringify({ ...nowhere, id, version }));
  };
  ranOn('20200101-000000-000000-0001', '0123456789ab');
  ranOn('20200101-000000-000000-0002', 'ffffffffffff');
  await page.goto(`http://127.0.0.1:${port}/Users%20API?run=20200101-000000-000000-0001`);
  await page.waitForSelector('.replay .its-version');
  check(
    (await page.locator('[data-chip="No such route (as it was)"]').count()) === 1 &&
      (await page.locator('[data-chip="No such route (as it was)"] .run-tag').count()) === 1,
    'a run of an earlier version is replayed on the board of that version',
  );
  await page.click('.replay .close');
  await page.waitForSelector('[data-chip="No such route"]');
  check(
    (await page.locator('.run').count()) === 20 && (await page.locator('.runs-all').count()) === 0,
    'a run picked further down than the newest (by its address) leaves every run listed',
  );
  check(
    (await page.locator('.run.other-version').count()) === 2 &&
      (await page.locator('.run.not-replayable').count()) === 1,
    'the runs of other versions are marked; the one whose version is not kept is not replayable',
  );
  await page.locator('.run.not-replayable').click();
  await page.waitForSelector('.replay.missing');
  check(
    (await page.locator('.replay.missing').textContent()).includes('not among the files'),
    'a run whose version is not among the files is not replayed, and says so',
  );
  await page.click('.replay .close');
  // a run kept whose document its schema does not accept: it says why
  writeFileSync(
    join(documents, 'users-api', '20200101-000000-000000-0003.json'),
    JSON.stringify({ ...nowhere, id: '20200101-000000-000000-0003', outcome: 'maybe' }),
  );
  await page.goto(`http://127.0.0.1:${port}/Users%20API?run=20200101-000000-000000-0003`);
  await page.waitForSelector('.replay.missing');
  check(
    (await page.locator('.replay.missing').textContent()).includes(
      "can't be read: not a valid turnout.trace/1 document: /outcome",
    ),
    'a run whose document its schema does not accept is not replayed, and says why',
  );
  await page.click('.replay .close');
  rmSync(join(documents, 'users-api', '20200101-000000-000000-0003.json'));
  rmSync(earlier);
  rmSync(join(documents, 'users-api', '20200101-000000-000000-0001.json'));
  rmSync(join(documents, 'users-api', '20200101-000000-000000-0002.json'));

  // BrokenPipe drawn or not
  await page.waitForSelector('[data-chip="Something broke"]');
  await page.click('.toggle input');
  await page.waitForSelector('[data-chip="Something broke"]', { state: 'detached' });
  check(
    (await page.locator('.chip').count()) === 6 && new URL(page.url()).searchParams.get('broken') === 'hidden',
    'BrokenPipe hidden: its handler left out, and the address says so',
  );
  await page.locator('.run.failed').click();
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

  // a request's data in a run: a sign-up, its password masked
  await page.click('.runs-all'); // the sign-up is one of the older runs
  await page.locator('.run', { hasText: 'POST /users' }).last().click();
  await page.waitForSelector('.replay');
  await page.click('[data-chip="Input"]');
  const came = await page.locator('.this-run').textContent();
  check(
    came.includes('came in ServerRequest(method: "POST", path: "/users"') &&
      came.includes('email: "grace@example.com"') &&
      came.includes('password: "***"') &&
      came.includes('confirmPassword: "***"') &&
      !came.includes('correct horse'),
    "a run replayed shows the request's method, path and body, its secrets masked",
  );
  await page.keyboard.press('Escape');
  await page.click('text=Stop replaying');

  // a step that asks: marked on its board; its question, its answer and its progress in a run
  await page.locator('.pipelines button', { hasText: /^Delete matching users command$/ }).click();
  await page.waitForSelector('[data-chip="ToDeleteMatching"]');
  await page.locator('.run', { hasText: 'users:delete-matching' }).first().click();
  await page.waitForSelector('.replay');
  await page.dblclick('[data-chip="Delete matching users"]');
  await page.waitForSelector('[data-chip="DeleteMatches"]');
  check(
    (await page.locator('[data-chip="DeleteMatches"] .effects-mark').count()) === 1 &&
      (await page.locator('[data-chip="FindMatches"] .effects-mark').count()) === 0,
    'a step that asks is marked on its board',
  );
  await page.click('[data-chip="DeleteMatches"]');
  check(
    (await page.locator('.panel').textContent()).includes('YieldsConfirmDeletionProgress'),
    'the panel lists what it yields',
  );
  const asked = await page.locator('.this-run').textContent();
  check(
    asked.includes('asked ConfirmDeletion(names: list(2), ids: list(2))') &&
      asked.includes('answered true') &&
      asked.includes('reached Deleting users 2/2') &&
      (await page.locator('[data-chip="DeleteMatches"] .run-tag').getAttribute('data-badge')) === '✓',
    'a run replayed shows the question asked, its answer and the last progress; the step still ends ✓',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.click('text=Stop replaying');
  await page.locator('.pipelines button', { hasText: /^Users API$/ }).click();
  await page.waitForSelector('[data-chip="Choose the endpoint"]');

  // an endpoint answering its use case's question from the request: the answering chip says what answers
  await page.dblclick('[data-chip="Choose the endpoint"]');
  await page.dblclick('[data-chip="Delete matching users endpoint"]');
  await page.waitForSelector('[data-chip="Delete what the request confirms"]');
  check(
    (await page.locator('[data-chip="Delete what the request confirms"] .effects-mark').textContent()).includes(
      'answers',
    ),
    'a part of a pipeline answering its questions is marked on its board',
  );
  await page.click('[data-chip="Delete what the request confirms"]');
  check(
    (await page.locator('.panel').textContent()).includes('AnswersConfirmFromRequest'),
    'the panel names what makes its answers',
  );
  await page.keyboard.press('Escape');
  await page.locator('.pipelines button', { hasText: /^Users API$/ }).click();
  await page.waitForSelector('[data-chip="Choose the endpoint"]');

  // live: a run recorded while the viewer is open comes in by itself
  // counted in the heading: the list shows the newest only
  const before = Number((await page.locator('.runs h3').first().textContent()).replace('Runs ', ''));
  const recorded = readdirSync(join(documents, 'users-api'))[0];
  const run = JSON.parse(readFileSync(join(documents, 'users-api', recorded), 'utf8'));
  writeFileSync(
    join(documents, 'users-api', 'just-now.json'),
    JSON.stringify({ ...run, id: '29991231-235959-000000-0001' }),
  );
  await page.waitForFunction(
    (count) => document.querySelector('.runs h3')?.textContent === `Runs ${count + 1}`,
    before,
    { timeout: 10000 },
  );
  check(
    (await page.locator('.runs li').first().getAttribute('class')) === 'fresh',
    'runs recorded while the viewer is open come in by themselves, at the top',
  );

  // examples: runs the tests kept, labeled with their scenarios, listed apart from the runs that happened
  const happened = await page.locator('.run').count();
  const listing = readdirSync(join(documents, 'users-api'))
    .map((file) => JSON.parse(readFileSync(join(documents, 'users-api', file), 'utf8')))
    .find((run) => run.label === 'GET /users');
  const example = (run, id, label) => {
    mkdirSync(join(examples, 'users-api'), { recursive: true });
    writeFileSync(join(examples, 'users-api', `${id}.json`), JSON.stringify({ ...run, id, label }));
  };
  example(nowhere, '20261215-100000-000001-e001', 'Routes › A path no route takes is not found');
  example(listing, '20261215-100000-000002-e002', 'Listing users › Every user is listed');
  await page.waitForSelector('.runs.examples .run');
  await page.waitForFunction(() => document.querySelectorAll('.runs.examples .run').length === 2, null, {
    timeout: 10000,
  });
  check(
    (await page.locator('.runs:not(.examples) .run').count()) === happened &&
      (await page.locator('.runs.examples .run .example-tag').count()) === 2,
    'examples are listed under a heading of their own, each marked; the runs that happened stay as they were',
  );
  check(
    (await page.locator('.runs.examples .run-result').allTextContents()).join() ===
      'Routes › A path no route takes is not found,Listing users › Every user is listed',
    'examples are listed in the order the tests ran them, labeled with their scenarios',
  );
  await page.locator('.runs.examples .run', { hasText: 'A path no route takes' }).click();
  await page.waitForSelector('.replay .replaying.example');
  check(
    (await page.locator('.replay').textContent()).includes('Replaying an example') &&
      (await page.locator('[data-chip="Choose the endpoint"] .run-tag').getAttribute('data-badge')) ===
        '✖ NoneAccepted',
    'an example is replayed like any run, the bar saying it is an example',
  );
  await shoot('12-examples');
  check((await page.locator('.try-toggle').count()) === 0, 'a viewer started without tries has no Try button');
  check(
    (await page.locator('.scratch-toggle').count()) === 0,
    'a viewer started without a scratchpad has no Scratchpad button',
  );
  await page.click('text=Stop replaying');

  await tryAScenario();
  await runAPieceOfCode();

  // started with an editor and the project's folder: a step's file is a link opening it there
  const editorPort = await freePort();
  const withEditor = spawn(
    'php',
    [server, '--port', String(editorPort), '--editor', 'zed', '--root', demo, documents],
    {
      stdio: 'ignore',
      detached: true,
    },
  );
  try {
    const linked = await browser.newPage({ viewport: { width: 1500, height: 860 } });
    for (let tries = 0; ; tries++) {
      try {
        await linked.goto(`http://127.0.0.1:${editorPort}/Users%20API/choose-the-endpoint/sign-up-endpoint/sign-up`);
        break;
      } catch (error) {
        if (tries > 50) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    await linked.waitForSelector('[data-chip="SaveAccount"]');
    await linked.click('[data-chip="SaveAccount"]');
    await linked.waitForSelector('.panel .file-link');
    const href = await linked.locator('.panel .file-link').getAttribute('href');
    check(
      href !== null && href.startsWith(`zed://file${demo}/src/Application/SignUp/Component/SaveAccount.php:`),
      'an editor given: the file is a link opening it at its line',
    );

    // the run where the store was down replayed: the step that broke says where it was thrown
    const apiRuns = join(documents, 'users-api');
    const broke = readdirSync(apiRuns)
      .map((file) => JSON.parse(readFileSync(join(apiRuns, file), 'utf8')))
      .find((run) => run.events.some((event) => event.event === 'failed'));
    await linked.goto(
      `http://127.0.0.1:${editorPort}/Users%20API/choose-the-endpoint/sign-up-endpoint/sign-up?run=${broke.id}`,
    );
    await linked.waitForSelector('.replay');
    await linked.click('[data-chip="SaveAccount"]');
    await linked.waitForSelector('.this-run .thrown-at');
    const thrown = linked.locator('.this-run .thrown-at');
    const thrownHref = await thrown.locator('a').first().getAttribute('href');
    check(
      (await thrown.textContent()).includes('thrown at src/Infrastructure/InMemoryUsers.php:') &&
        thrownHref !== null &&
        thrownHref.startsWith(`zed://file${demo}/src/Infrastructure/InMemoryUsers.php:`),
      'a step that threw: where the exception was thrown, a link opening it in the editor',
    );
  } finally {
    process.kill(-withEditor.pid);
  }
} finally {
  await browser.close();
  process.kill(-served.pid);
  rmSync(documents, { recursive: true, force: true });
  rmSync(examples, { recursive: true, force: true });
}

/**
 * The viewer given tries (InMemoryTries, in e2e/tries-router.php): a scenario put together from the
 * steps defined, run, its run replayed; copied as a scenario; and a try filled from an example.
 */
async function tryAScenario() {
  const triesPort = await freePort();
  const triesExamples = mkdtempSync(join(tmpdir(), 'turnout-e2e-tries-examples-'));
  const tried = mkdtempSync(join(tmpdir(), 'turnout-e2e-tried-'));
  const signUps = join(documents, 'sign-up-command');
  const signedUp = JSON.parse(readFileSync(join(signUps, readdirSync(signUps).sort()[0]), 'utf8'));
  // what a try keeps: a run labeled with the try's title
  writeFileSync(
    join(tried, 'tried.json'),
    JSON.stringify({ ...signedUp, id: '20261216-000000-000001-a001', label: 'Try 1' }),
  );
  // an example of the scenario the tries know
  writeFileSync(
    join(triesExamples, 'example.json'),
    JSON.stringify({ ...signedUp, id: '20261216-000000-000002-e001', label: 'Sign up › A new user signs up' }),
  );
  const triesServer = spawn('php', ['-S', `127.0.0.1:${triesPort}`, join(viewer, 'apps/web/e2e/tries-router.php')], {
    stdio: 'ignore',
    detached: true,
    env: {
      ...process.env,
      TURNOUT_VIEWER_PATHS: JSON.stringify([documents]),
      TURNOUT_VIEWER_EXAMPLES: JSON.stringify([triesExamples]),
      TURNOUT_E2E_TRIED: tried,
    },
  });
  const context = await browser.newContext({
    viewport: { width: 1500, height: 860 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    for (let tries = 0; ; tries++) {
      try {
        await page.goto(`http://127.0.0.1:${triesPort}/Sign%20up%20command`);
        break;
      } catch (error) {
        if (tries > 50) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    await page.waitForSelector('[data-chip="ToNewUser"]');
    await page.waitForSelector('.try-toggle');
    await page.click('.try-toggle');
    await page.waitForSelector('.try');
    await page.waitForFunction(() => document.querySelectorAll('.try-add option').length > 1);
    const options = await page
      .locator('.try-add optgroup')
      .evaluateAll((groups) => groups.map((group) => `${group.label}: ${group.querySelectorAll('option').length}`));
    check(options.join() === 'Given: 2,When: 2,Then: 2', 'the Try panel offers the steps the tests define, by keyword');

    const add = (label) => page.selectOption('.try-add', { label });
    const field = (step, name) => page.locator('.try-step').nth(step).locator(`input[aria-label="${name}"]`);
    await add('Given :name has an account with the email :email and the password :password');
    await field(0, 'name').fill('ada');
    await field(0, 'email').fill('ada@example.com');
    await field(0, 'password').fill('analytical engine');
    await add('When :name signs up with the email :email and the password :password');
    await field(1, 'name').fill('grace');
    await field(1, 'email').fill('grace@example.com');
    await field(1, 'password').fill('correct horse');
    const gherkin = () => page.locator('.try-gherkin').textContent();
    check(
      (await gherkin()) ===
        'Given ada has an account with the email "ada@example.com" and the password "analytical engine"\n' +
          'When grace signs up with the email "grace@example.com" and the password "correct horse"',
      'each placeholder is a field; the Gherkin is written under the steps, values quoted when they need it',
    );
    await add('Given these users have accounts: (a table)');
    await page.locator('.try-step').nth(2).locator('textarea').fill('| name | email |\n| bob | bob@example.com |');
    await page.locator('.try-step').nth(2).getByRole('button', { name: 'Move up' }).click();
    check(
      (await gherkin()).split('\n').slice(1, 4).join('\n') ===
        'And these users have accounts:\n  | name | email |\n  | bob | bob@example.com |',
      'a table step takes its rows in a text area, and a step moves up',
    );
    await page.locator('.try-step').nth(1).getByRole('button', { name: 'Remove' }).click();
    check((await page.locator('.try-step').count()) === 2, 'a step is removed');

    await page.click('.try-run');
    await page.waitForSelector('.try-result.passed');
    await page.waitForSelector('.replay .replaying.try');
    check(
      (await page.locator('.try-output').textContent()).includes('1 scenario (1 passed)') &&
        (await page.locator('.try .kept-runs .run').count()) === 1 &&
        (await page.locator('.replay').textContent()).includes('Replaying a try') &&
        (await page.locator('[data-chip="ToNewUser"] .run-tag').count()) === 1,
      "a try run: Behat's output under the steps, its run replayed on its board",
    );
    if (shots && !docs) {
      await page.screenshot({ path: `${shots}/viewer-13-try.png` });
    }

    await page.fill('.try-title input', 'Grace signs up beside ada');
    await page.click('.try-copy');
    await page.waitForSelector('.try-copied');
    check(
      (await page.evaluate(() => navigator.clipboard.readText())) ===
        '  Scenario: Grace signs up beside ada\n' +
          '    Given ada has an account with the email "ada@example.com" and the password "analytical engine"\n' +
          '    When grace signs up with the email "grace@example.com" and the password "correct horse"\n',
      'Copy as scenario: the try as a scenario, indented for a feature file',
    );

    // from an example: its scenario's steps, the Thens left out
    await page.click('text=Clear');
    await page.locator('.runs.examples .run', { hasText: 'A new user signs up' }).click();
    await page.waitForSelector('.try-from-here');
    await page.click('.try-from-here');
    await page.waitForFunction(() => document.querySelectorAll('.try-step').length === 2);
    check(
      (await gherkin()) ===
        'Given ada has an account with the email "ada@example.com" and the password "analytical engine"\n' +
          'When grace signs up with the email "grace@example.com" and the password "correct horse"' &&
        (await field(1, 'email').inputValue()) === 'grace@example.com' &&
        (await page.locator('.try-title input').inputValue()) === 'A new user signs up' &&
        (await page.locator('.try-note').textContent()).includes('its Thens left out'),
      "Try from here: the panel filled from the example's scenario, its values in the fields, the Thens left out",
    );
    await page.reload();
    await page.waitForSelector('.try-step');
    check(
      (await page.locator('.try-step').count()) === 2,
      'the Try panel stays open with its steps when the page is reloaded',
    );
  } finally {
    await context.close();
    process.kill(-triesServer.pid);
    rmSync(triesExamples, { recursive: true, force: true });
    rmSync(tried, { recursive: true, force: true });
  }
}
/**
 * The viewer given a scratchpad (InMemoryScratchpad, in e2e/scratch-router.php): a piece of code
 * run with a services file, its result shown in a sandboxed frame (var-dumper's, folding), what it
 * printed, its run replayed; one that throws; a piece saved and picked up again.
 */
async function runAPieceOfCode() {
  const scratchPort = await freePort();
  const kept = mkdtempSync(join(tmpdir(), 'turnout-e2e-kept-'));
  const pieces = join(mkdtempSync(join(tmpdir(), 'turnout-e2e-pieces-')), 'pieces.json');
  writeFileSync(pieces, JSON.stringify({ users: '$container->get(Users::class)->all()' }));
  const signUps = join(documents, 'sign-up-command');
  const signedUp = JSON.parse(readFileSync(join(signUps, readdirSync(signUps).sort()[0]), 'utf8'));
  // what the piece of code keeps: a run of the sign-up command
  writeFileSync(
    join(kept, 'kept.json'),
    JSON.stringify({ ...signedUp, id: '20261216-000000-000003-5c01', label: 'Scratch' }),
  );
  const scratchServer = spawn(
    'php',
    ['-S', `127.0.0.1:${scratchPort}`, join(viewer, 'apps/web/e2e/scratch-router.php')],
    {
      stdio: 'ignore',
      detached: true,
      env: {
        ...process.env,
        TURNOUT_VIEWER_PATHS: JSON.stringify([documents]),
        TURNOUT_E2E_KEPT: kept,
        TURNOUT_E2E_PIECES: pieces,
      },
    },
  );
  const context = await browser.newContext({ viewport: { width: 1500, height: 860 } });
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    for (let tries = 0; ; tries++) {
      try {
        await page.goto(`http://127.0.0.1:${scratchPort}/Sign%20up%20command`);
        break;
      } catch (error) {
        if (tries > 50) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    await page.waitForSelector('[data-chip="ToNewUser"]');
    await page.waitForSelector('.scratch-toggle');
    check((await page.locator('.try-toggle').count()) === 0, 'a viewer given a scratchpad only has no Try button');
    await page.click('.scratch-toggle');
    await page.waitForSelector('.scratch .cm-content');
    check(
      (await page.locator('.scratch-services option').allTextContents()).join() ===
        'none: the container as the application boots it,tests/services.php,config/services.demo-data.php',
      'the scratchpad offers no services file, and those the tool lists',
    );
    check(
      (await page.locator('.scratch-pieces .piece-name').allTextContents()).join() === 'users',
      'the pieces of code saved are listed',
    );

    const code = '$pipelines->run(SignUpCommand::class, $grace)';
    await page.selectOption('.scratch-services select', 'tests/services.php');
    await page.click('.scratch .cm-content');
    await page.keyboard.insertText(code);
    const [request] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/api/scratch') && r.method() === 'POST'),
      page.keyboard.press('Control+Enter'),
    ]);
    check(
      JSON.stringify(request.postDataJSON()) === JSON.stringify({ code, services: 'tests/services.php' }) &&
        request.headers()['content-type'] === 'application/json',
      'Ctrl+Enter runs the code, with the services file picked, as JSON',
    );
    await page.waitForSelector('.scratch-result .scratch-dump');
    await page.waitForSelector('.replay .replaying.scratch');
    check(
      (await page.locator('.scratch-output').textContent()) === 'signed up grace\n' &&
        (await page.locator('.scratch .kept-runs .run').count()) === 1 &&
        (await page.locator('.replay').textContent()).includes('Replaying from the scratchpad') &&
        (await page.locator('[data-chip="ToNewUser"] .run-tag').count()) === 1,
      'what it printed shows under the code, and the run it kept is replayed on its board',
    );
    const frame = page.frameLocator('.scratch-dump');
    await frame.locator('.sf-dump').waitFor();
    check(
      (await page.locator('.scratch-dump').getAttribute('sandbox')) === 'allow-scripts' &&
        (await frame.locator('.sf-dump').textContent()).includes('grace@example.com'),
      'the result is var-dumper’s HTML, in a frame sandboxed to run scripts only',
    );
    const reach = await page
      .frames()
      .find((f) => f !== page.mainFrame())
      .evaluate(async () => {
        let parentPage;
        try {
          parentPage = window.parent.document.title;
        } catch {
          parentPage = 'out of reach';
        }
        const server = await fetch('/api/scratch/services').then(
          () => 'reached',
          () => 'out of reach',
        );

        return `${parentPage}, ${server}`;
      });
    check(
      reach === 'out of reach, out of reach',
      "the result's frame reaches neither the viewer's page nor the server",
    );
    const deep = frame.locator('samp[data-depth="2"]').first();
    const before = await deep.getAttribute('class');
    await deep.locator('xpath=preceding-sibling::*[contains(@class, "sf-dump-toggle")][1]').click();
    const after = await deep.getAttribute('class');
    check(before !== after, "var-dumper's own script folds and unfolds the values in the frame");
    // the frame follows what it shows (laid out, folded, unfolded): given a moment to settle
    let box = null;
    let shown = null;
    for (let waited = 0; waited < 5000; waited += 100) {
      box = await page.locator('.scratch-dump').boundingBox();
      shown = await frame.locator('body').evaluate((body) => body.getBoundingClientRect().height);
      if (box !== null && Math.abs(box.height - 2 - shown) <= 20) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    check(
      box !== null && Math.abs(box.height - 2 - shown) <= 20,
      `the frame is as tall as the result (${box?.height} for ${shown})`,
    );
    if (shots && !docs) {
      await page.screenshot({ path: `${shots}/viewer-14-scratchpad.png` });
    }

    await page.fill('.scratch-name', 'sign-up-grace');
    await page.click('.scratch-save');
    await page.waitForFunction(
      () => document.querySelector('.scratch-pieces .piece-name')?.textContent === 'sign-up-grace',
    );
    check(
      (await page.locator('.scratch-pieces .piece-name').allTextContents()).join() === 'sign-up-grace,users',
      'a piece of code is saved under its name, listed first',
    );

    await page.click('.scratch .cm-content');
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText('nope()');
    await page.click('.scratch-run');
    await page.waitForSelector('.scratch-thrown');
    check(
      (await page.locator('.scratch-thrown').textContent()) === '✖ Error Call to undefined function nope()scratch:1' &&
        (await page.locator('.scratch-dump').count()) === 0,
      'a piece of code that throws says what it threw, and where',
    );

    await page.locator('.scratch-pieces button', { hasText: 'sign-up-grace' }).click();
    await page.waitForFunction(
      (wanted) => document.querySelector('.scratch .cm-content')?.textContent === wanted,
      code,
    );
    check(
      (await page.locator('.scratch-name').inputValue()) === 'sign-up-grace',
      'a piece saved is picked up again: its code in the editor, under its name',
    );
    await page.reload();
    await page.waitForSelector('.scratch .cm-content');
    check(
      (await page.locator('.scratch .cm-content').textContent()) === code &&
        (await page.locator('.scratch-services select').inputValue()) === 'tests/services.php',
      'the scratchpad stays open with its code and its services file when the page is reloaded',
    );
  } finally {
    await context.close();
    process.kill(-scratchServer.pid);
    rmSync(kept, { recursive: true, force: true });
    rmSync(dirname(pieces), { recursive: true, force: true });
  }
}
if (docs) {
  await drawTheDocsSnippets();
}

/**
 * Every library docs snippet marked `<!-- Viewer: <image> $pipeline [› chip …] -->`: the docs test writes
 * their pipelines as documents (var/docs/pipelines/, each named after its picture) and lists them
 * (var/docs/shots.json); the viewer is started on them, the chips of each path opened, and its
 * board written to docs/images/<image>.png.
 */
async function drawTheDocsSnippets() {
  execFileSync('php', ['tests/docs-snippets.php'], { cwd: pipeline, stdio: 'inherit' });
  const list = JSON.parse(readFileSync(join(pipeline, 'var/docs/shots.json'), 'utf8'));
  const docsPort = await freePort();
  const docsServer = spawn('php', [server, '--port', String(docsPort), join(pipeline, 'var/docs/pipelines')], {
    stdio: 'ignore',
    detached: true,
  });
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
