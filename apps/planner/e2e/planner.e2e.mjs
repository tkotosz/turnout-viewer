// The planner in a real browser, its server (bin/turnout-planner) started on a copy of the
// project its PHP tests plan in (tests/Planner/project), given a vendor/ of this repository's
// packages (its autoloader, PHPStan and Turnout's extension, PHP_CodeSniffer): a plan put
// together on the board (steps from the palette, a new component, a handler, a step that does not
// fit marked and removed), kept as a draft and opened again, then generated: the files written,
// and PHPStan and PHPCS finding nothing in them; then a plan with new types (a data class, a domain
// error) and test stubs (the project given a tests' namespace and PHPUnit, no Behat).
//   npm run build && npm run e2e:planner [-- <folder for screenshots>]
//   TURNOUT_E2E_PORTS=18300 npm run e2e:planner   its server on 18300, not on any free one
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const vendor = join(repository, 'vendor');
const shots = process.argv[2];

const port =
  Number(process.env.TURNOUT_E2E_PORTS ?? 0) ||
  (await new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  }));

// the project, copied (the planner writes into it), with a vendor/ of this repository's packages
const project = mkdtempSync(join(tmpdir(), 'turnout-e2e-planner-'));
cpSync(join(repository, 'tests/Planner/project'), project, { recursive: true });
mkdirSync(join(project, 'vendor/bin'), { recursive: true });
writeFileSync(
  join(project, 'vendor/autoload.php'),
  `<?php\n$loader = require ${JSON.stringify(join(vendor, 'autoload.php'))};\n` +
    `$loader->addPsr4('Shop\\\\', dirname(__DIR__) . '/src/');\n\nreturn $loader;\n`,
);
// PHPStan's extensions are included from vendor/ by the project's phpstan.dist.neon
symlinkSync(join(vendor, 'tkotosz'), join(project, 'vendor/tkotosz'));
symlinkSync(join(vendor, 'bin/phpstan'), join(project, 'vendor/bin/phpstan'));
symlinkSync(join(vendor, 'bin/phpcbf'), join(project, 'vendor/bin/phpcbf'));
symlinkSync(join(vendor, 'bin/phpunit'), join(project, 'vendor/bin/phpunit'));
// its tests' namespace: unit test stubs are written there
const composer = JSON.parse(readFileSync(join(project, 'composer.json'), 'utf8'));
writeFileSync(
  join(project, 'composer.json'),
  JSON.stringify({ ...composer, 'autoload-dev': { 'psr-4': { 'Shop\\Tests\\': 'tests/' } } }, null, 4),
);

const served = spawn('php', [join(repository, 'bin/turnout-planner'), '--port', String(port), project], {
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
  const shoot = async (name) => shots && (await page.screenshot({ path: `${shots}/planner-${name}.png` }));
  const chips = async () => page.locator('.chip').evaluateAll((all) => all.map((chip) => chip.dataset.chip));
  const carried = async (from, rail) =>
    page.locator(`.wire.rail-${rail}[data-from="${from}"]`).first().getAttribute('data-carries');
  const saved = async () => {
    await page.waitForFunction(() => document.querySelector('.saving')?.dataset.saving === 'saved');
  };

  // the palette: the project's components and pipelines, by namespace
  await page.waitForSelector('.palette-item');
  check(
    (await page.locator('.palette-item').evaluateAll((all) => all.map((item) => item.dataset.class))).join() ===
      [
        'Shop\\Application\\PlaceOrder\\Component\\CheckItems',
        'Shop\\Application\\PlaceOrder\\Component\\ReserveStock',
        'Shop\\Application\\Shared\\AnswerProblem',
        'Shop\\Application\\Shared\\StampOrder',
        'Shop\\Application\\ShowOrder\\ShowOrder',
      ].join(),
    "the palette lists the project's classes with an __invoke(), and not the one without",
  );
  check(
    (await page.locator('.palette h3').allTextContents()).join() ===
      'Application\\PlaceOrder\\Component,Application\\Shared,Application\\ShowOrder',
    'grouped by namespace',
  );
  await page.fill('.palette-filter', 'receipt');
  check((await page.locator('.palette-item').count()) === 1, 'the filter finds a component by a type it gives');
  await page.fill('.palette-filter', '');

  // a new plan: its name, its class, the type it takes
  await page.fill('input[name=new-name]', 'Place order');
  check(
    (await page.inputValue('input[name=new-class]')) === 'Shop\\Application\\PlaceOrder\\PlaceOrder',
    "the class is suggested from the name, in the project's namespace",
  );
  await page.fill('input[name=new-input]', 'Shop\\Application\\PlaceOrder\\Data\\NewOrder');
  await page.click('text=Start planning');
  await page.waitForSelector('[data-chip="Input"]');
  check((await chips()).join() === 'Input,Output', 'a new plan is an empty board: its input and output');

  // steps from the palette, each placed after the one picked
  await page.click('.palette-item[data-class$="CheckItems"]');
  await page.click('.palette-item[data-class$="ReserveStock"]');
  await page.waitForSelector('[data-chip="ReserveStock"]');
  check((await chips()).join() === 'Input,CheckItems,ReserveStock,Output', 'components placed in order');
  check(
    (await carried('CheckItems', 'error')) === 'EmptyOrder' && (await carried('ReserveStock', 'value')) === 'Order',
    'the rails say what they carry: the value, the errors so far',
  );

  // a new component: a step giving a receipt
  await page.click('.new-step');
  await page.fill('input[name=component-name]', 'WriteReceipt');
  check(
    (await page.inputValue('input[name=component-input]')) === 'Shop\\Domain\\Order' &&
      (await page.locator('.component-form').textContent()).includes(
        'src/Application/PlaceOrder/Component/WriteReceipt.php',
      ),
    "a new component takes the rail's value by default, and goes in the plan's Component folder",
  );
  await page.fill('input[name=component-value]', 'Shop\\Domain\\Receipt');
  await page.click('text=Add it');
  await page.waitForSelector('[data-chip="WriteReceipt"]');
  check(
    (await page.locator('.palette h3').first().textContent()) === 'New in this plan',
    "the new component is placed, and in this plan's palette",
  );

  // a handler from the palette, for the errors on the rail
  await page.click('.palette-item[data-class$="AnswerProblem"]');
  await page.waitForSelector('[data-chip="AnswerProblem"]');
  check(
    (await page.locator('[data-chip="AnswerProblem"]').getAttribute('class')).includes('kind-handler'),
    'a component taking domain errors is placed as a handler',
  );
  const output = await page.locator('[data-chip="Output"]').textContent();
  check(
    output.includes('Receipt') && output.includes('BrokenPipe') && !output.includes('EmptyOrder'),
    'the handler takes the domain errors: only a BrokenPipe leaves',
  );

  // a step that does not take the rail's value: marked, then removed
  await page.click('.palette-item[data-class$="ShowOrder"]');
  await page.waitForSelector('[data-chip="ShowOrder"] .chip-mark');
  check(
    (await page.locator('[data-chip="ShowOrder"] .chip-mark').getAttribute('data-marks')) ===
      'takes string, but the rail carries Receipt',
    'a step whose input does not take the value on the rail is marked',
  );
  await page.click('.side button.danger');
  await page.waitForSelector('[data-chip="ShowOrder"]', { state: 'detached' });

  // a name for a stage
  await page.click('[data-chip="ReserveStock"]');
  await page.fill('input[name=stage-name]', 'Reserve the stock');
  await page.waitForSelector('[data-chip="Reserve the stock"]');
  await saved();
  check(existsSync(join(project, 'var/planner/place-order.json')), 'the draft is kept in var/planner/');
  await shoot('1-plan');

  // picked up again
  await page.goto(`http://127.0.0.1:${port}/?draft=place-order`);
  await page.waitForSelector('[data-chip="WriteReceipt"]');
  check(
    (await chips()).join() === 'Input,CheckItems,Reserve the stock,WriteReceipt,AnswerProblem,Output',
    'the draft opens again as it was left',
  );

  // generated: the files written, PHPStan run on them
  await page.click('.generate');
  await page.waitForSelector('.generated', { timeout: 120_000 });
  await shoot('2-generated');
  const generated = await page.locator('.generated').textContent();
  check(
    generated.includes('src/Application/PlaceOrder/PlaceOrder.php') &&
      generated.includes('src/Application/PlaceOrder/Component/WriteReceipt.php') &&
      generated.includes('phpcbf, phpstan'),
    "the pipeline's class and the new component's are written, then phpcbf and PHPStan run",
  );
  check((await page.locator('.phpstan-clean').count()) === 1, 'PHPStan finds no error in them');
  check(!existsSync(join(project, 'var/planner/place-order.json')), 'the draft is removed');
  const code = readFileSync(join(project, 'src/Application/PlaceOrder/PlaceOrder.php'), 'utf8');
  check(
    code.includes('/** @return Pipeline<NewOrder, Receipt, BrokenPipe> */') &&
      code.includes("->pipe(ReserveStock::class, 'Reserve the stock')") &&
      code.includes('->pipeError(AnswerProblem::class);'),
    'the pipeline is written as planned: its @return from the rails, the stage named',
  );
  check(
    readFileSync(join(project, 'src/Application/PlaceOrder/Component/WriteReceipt.php'), 'utf8').includes(
      "throw new LogicException('Not implemented yet');",
    ),
    'the new component is written, not implemented yet',
  );
  const phpstan = JSON.parse(
    execFileSync(
      'php',
      ['vendor/bin/phpstan', 'analyse', '--error-format=json', '--no-progress', '--memory-limit=1G'],
      {
        cwd: project,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    ),
  );
  check(phpstan.totals.errors + phpstan.totals.file_errors === 0, 'the whole project passes PHPStan (level max)');
  let style = 'clean';
  try {
    execFileSync('php', [join(vendor, 'bin/phpcs'), '-q', 'src', 'tests'], { cwd: project, encoding: 'utf8' });
  } catch (error) {
    style = error.stdout;
  }
  check(style === 'clean', `the project passes its code style (PSR-12)${style === 'clean' ? '' : `:\n${style}`}`);

  check(
    existsSync(join(project, 'tests/Unit/Application/PlaceOrder/WriteReceiptTest.php')) &&
      generated.includes('No feature: the project has no behat.php'),
    'a unit test stub for the new component; no feature, the project has no Behat, and the panel says so',
  );

  // another plan: new types, a construct stepped into, a new component marked NoThrow, PHPStan's error on its chip
  await page.click('.close-plan');
  await page.fill('input[name=new-name]', 'Print receipt');
  await page.fill('input[name=new-input]', 'Shop\\Domain\\Order');
  await page.click('text=Start planning');
  await page.waitForSelector('[data-chip="Input"]');
  check(
    (await page.locator('.test-stubs').textContent()).includes('No feature: the project has no behat.php'),
    'the panel says which test stubs Generate writes, and why not the others',
  );
  await page.click('.new-type');
  await page.fill('input[name=type-name]', 'Printed');
  check(
    (await page.locator('.type-form').textContent()).includes('src/Application/PrintReceipt/Data/Printed.php'),
    "a new data class goes in the plan's Data folder",
  );
  await page.fill('input[name=field-name-0]', 'receipt');
  await page.fill('input[name=field-type-0]', 'Shop\\Domain\\Receipt');
  await page.click('.add-field');
  await page.fill('input[name=field-name-1]', 'copies');
  await page.fill('input[name=field-type-1]', 'positive-int');
  await page.click('text=Add it');
  await page.click('.new-type');
  await page.fill('input[name=type-name]', 'PrinterOffline');
  await page.check('input[name=type-kind] >> nth=1');
  check(
    (await page.locator('.type-form').textContent()).includes('src/Application/PrintReceipt/Error/PrinterOffline.php'),
    "a new domain error goes in the plan's Error folder",
  );
  await page.fill('input[name=field-name-0]', '');
  await page.click('text=Add it');
  await page.waitForSelector('.new-types li[data-type$="PrinterOffline"]');
  check((await page.locator('.new-types li').count()) === 2, "the new types are listed in the plan's panel");
  await page.click('.add-choose');
  await page.waitForSelector('[data-chip="choose"]');
  await page.dblclick('[data-chip="choose"]');
  await page.waitForSelector('[data-chip="choice1"]');
  check(
    (await page.locator('.crumbs').textContent()).includes('Print receipt›choose'),
    'a construct opens to its own board: its choices',
  );
  await page.dblclick('[data-chip="choice1"]');
  await page.waitForSelector('.crumbs b:text("choice1")');
  await page.click('.new-step');
  await page.fill('input[name=component-name]', 'PrintIt');
  await page.fill('input[name=component-value]', 'Shop\\Application\\PrintReceipt\\Data\\Printed');
  await page.check('.component-form .errors label[title$="PrinterOffline"] input');
  await page.check('input[name=component-nothrow]');
  await page.click('text=Add it');
  await page.waitForSelector('[data-chip="PrintIt"]');
  await page.click('.crumbs button:text("Print receipt")');
  await page.waitForSelector('[data-chip="choose"]');
  check(
    (await carried('choose', 'value')) === 'Printed' &&
      (await carried('choose', 'error')) === 'PrinterOffline, NoneAccepted',
    "the choose gives its choice's value, and its errors: the new domain error known as one, and NoneAccepted",
  );
  check(
    await page.locator('.new-types li[data-type$="Printed"] .remove-type').isDisabled(),
    'a new type the plan names cannot be removed',
  );
  await saved();
  await page.click('.generate');
  await page.waitForSelector('.generated', { timeout: 120_000 });
  const printed = readFileSync(join(project, 'src/Application/PrintReceipt/Data/Printed.php'), 'utf8');
  check(
    printed.includes('/** @param positive-int $copies */') &&
      printed.includes('public function __construct(public Receipt $receipt, public int $copies)') &&
      readFileSync(join(project, 'src/Application/PrintReceipt/Error/PrinterOffline.php'), 'utf8').includes(
        'final readonly class PrinterOffline implements DomainError',
      ),
    'the new types are written: a data class of its fields, a domain error',
  );
  check(
    existsSync(join(project, 'tests/Unit/Application/PrintReceipt/PrintItTest.php')),
    "the new component's unit test stub is written",
  );
  await page.dblclick('[data-chip="choose"]');
  await page.dblclick('[data-chip="choice1"]');
  await page.waitForSelector('[data-chip="PrintIt"] .chip-mark');
  check(
    (await page.locator('[data-chip="PrintIt"] .chip-mark').getAttribute('data-marks')).includes(
      'is #[NoThrow] but throws LogicException',
    ),
    "PHPStan's error is on the chip of the component it is in: a NoThrow stub throws until it is written",
  );
  await shoot('3-phpstan');
} finally {
  await browser.close();
  try {
    process.kill(-served.pid);
  } catch {
    // stopped already
  }
  rmSync(project, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} failed:\n${failures.map((f) => `- ${f}`).join('\n')}`);
  process.exit(1);
}
console.log('\nThe planner works end to end.');
