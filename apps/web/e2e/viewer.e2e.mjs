// The viewer in a real browser, served by the PHP side from its example application:
// the pipelines listed, the board drawn, constructs stepped into, every error wire ending at a
// handler (or leaving the board), Esc going back.
//   npm run ship && npm run e2e [-- <folder for screenshots>]
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const pipeline = fileURLToPath(new URL('../../../../pipeline/', import.meta.url));
const shots = process.argv[2];

const port = await new Promise((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const server = spawn('php', ['bin/pipeline', 'view', '--port', String(port), '--pipelines', 'examples/pipelines.php'], {
  cwd: pipeline,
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
  const shoot = async (name) => shots && (await page.screenshot({ path: `${shots}/viewer-${name}.png` }));
  const errorWiresEndRight = async () =>
    page.$$eval(
      '.wire.error',
      (wires) => wires.length > 0 && wires.every((w) => ['handler', 'errors'].includes(w.dataset.toKind ?? '')),
    );

  await page.waitForSelector('.chip');
  check((await page.locator('.pipelines button').allTextContents()).join() === 'Users', 'the pipelines are listed');
  check(
    (await page.locator('.chip').count()) === 6,
    'the board of Users is drawn: input, choose, two handlers, throws, value',
  );
  check(await errorWiresEndRight(), 'every error wire of Users ends at a handler');
  await shoot('1-users');

  await page.dblclick('[data-chip="choose"]');
  await page.waitForSelector('[data-chip="Create a user"]');
  check((await page.locator('.crumbs').textContent()).includes('choose'), 'choose stepped into, in the breadcrumb');
  check((await page.locator('.wire.declined').count()) === 2, 'a choice not accepting passes on to the next one');
  await shoot('2-choose');

  await page.dblclick('[data-chip="Create a user"]');
  await page.waitForSelector('[data-chip="SaveUser"]');
  check(await errorWiresEndRight(), 'every error wire of Create a user ends at a handler or leaves');
  await page.click('[data-chip="SaveUser"]');
  check(
    (await page.locator('.panel').textContent()).includes('UserAlreadyExists → UserAlreadyExists → Response'),
    'the panel says where an error goes',
  );
  await shoot('3-create');

  await page.dblclick('[data-chip="validate all"]');
  await page.waitForSelector('[data-chip="into User"]');
  check(
    (await page.locator('.wire[data-to-kind="combine"]').count()) === 2,
    'both parts go into the combining function',
  );
  await shoot('4-validate');

  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-chip="SaveUser"]');
  check(true, 'Esc goes back');
  await page.locator('.crumbs button', { hasText: 'choose' }).click();
  await page.dblclick('[data-chip="List users"]');
  await page.dblclick('[data-chip="Describe every user"]');
  await page.waitForSelector('[data-chip="each Describe a user"]');
  await shoot('5-nested');
  await page.dblclick('[data-chip="each Describe a user"]');
  await page.waitForSelector('[data-chip="Describe"]');
  check((await page.locator('.crumbs .note').textContent()).includes('every item'), 'an each opens its item pipeline');
} finally {
  await browser.close();
  process.kill(-server.pid);
}
if (failures.length > 0) {
  console.log(`\n${failures.length} failed:\n${failures.join('\n')}`);
  process.exit(1);
}
