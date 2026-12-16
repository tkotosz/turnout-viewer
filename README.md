# Turnout viewer

[![License](https://poser.pugx.org/tkotosz/turnout-viewer/license)](https://packagist.org/packages/tkotosz/turnout-viewer)
[![Latest Stable Version](https://poser.pugx.org/tkotosz/turnout-viewer/version)](https://packagist.org/packages/tkotosz/turnout-viewer)
[![CI](https://github.com/tkotosz/turnout-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/tkotosz/turnout-viewer/actions/workflows/ci.yml)

A read-only viewer for Turnout's typed two-track pipelines: each pipeline drawn as a railway of
chips, the value rail and the error rail running through every one, and its recorded runs
replayed on it. Nothing on it can be edited; the code is the source.

It draws documents the library (`tkotosz/turnout-pipeline`) gives: a pipeline (`turnout.pipeline/1`,
from `PipelineExport::of()`) and a run (`turnout.trace/1`, from the `Recorder`). Where they come
from does not matter: each says what it is.

It also carries the planner ([Planning a pipeline](#planning-a-pipeline)): a new pipeline planned on
the same board, then its code written once, `vendor/bin/turnout-planner`.

## Installing and starting it

A Composer package, for development: its build comes with it, served by PHP's built-in server, so
no Node is needed.

```sh
composer require --dev tkotosz/turnout-viewer
vendor/bin/turnout-viewer <folder or file> …          # then open http://127.0.0.1:8070
vendor/bin/turnout-viewer --port 8071 var/pipelines var/traces
vendor/bin/turnout-viewer --editor vscode --root . var/traces   # a step's file opens in VS Code
vendor/bin/turnout-viewer var/traces --examples var/examples     # and the examples the tests kept (below)
```

It stops with Ctrl+C. An application on Turnout's web framework (`tkotosz/turnout`) starts it with
`vendor/bin/turnout view` instead: on the application's pipelines, exported fresh on every request,
and the runs it keeps.

The documents give where each step is written relative to their project
(`src/Application/SignUp/Component/SaveAccount.php`), never from the machine's root. Given an editor
(`--editor vscode`, `zed` or `phpstorm`, or the `TURNOUT_EDITOR` variable) and the project's folder
(`--root`), the file in the panel is a link opening the editor at its line; with none, there are no
links. Another editor is given as its address, with `{path}` (the file's whole path, needing
`--root`) or `{file}` (as the document gives it), and `{line}`:
`--editor 'subl://open?url=file://{path}&line={line}'`.

It reads every `.json` file under the folders given (every level), again on each request: documents
written while it is open come in by themselves. Files that are not Turnout documents, or of a
format it does not read, are skipped, and the terminal says which and why. A pipeline or a run is
checked against its format's JSON Schema (`tkotosz/turnout-schemas`) when it is opened: one the
schema does not accept is not shown, and the terminal says the first things wrong with it. A
pipeline written in
several versions is shown in its newest (the file changed last); a run recorded on another
version is replayed on the board of the version it ran on, when that version's document is among
the files (its stages may no longer be where they are in the newest), and only listed otherwise.

To try it, in this repository: `composer install`, then
`bin/turnout-viewer apps/web/e2e/documents`: the pipelines of a demo application (a small users
API and two console commands) and a few runs of each.

## Reading a board

- **Two rails** run through every chip: the **value rail** on top (solid, colored by type) and
  the **error rail** below (dashed, red).
- **Labels on the rails** between two chips say what they carry there: the value's type above
  the value rail, the errors so far below the error rail. Read along the error rail to see the
  union grow at each step and shrink at each handler. A long type is shortened (an array shape
  by its keys: `array{name, email, password, …}`), the whole on hover. **Click a label** (in a
  replay, the value on the rail) to see the rail in the panel: what it carries, and what each
  type is.
- **A chip** is a step (blue), an error handler (red), a tee (teal), or something that opens
  (purple: a nested pipeline, a construct). Its title is the name it was given
  (`pipe($fn, 'Price the order')`), its class, or a closure's types.
- **The hub** (the white dot) is where a chip switches rails: a step's domain errors curve down
  to the error rail (`+ UserAlreadyExists`), a handler's recovered value curves up (`takes …`).
- **`⚡ BrokenPipe`** on the error rail is what an exception becomes: it appears after every chip
  not marked `#[NoThrow]`, and disappears at the handler that takes it. The **⚡ BrokenPipe**
  switch at the top right hides it, and the handlers taking it alone, to read the domain flow by
  itself; the board is laid out again without them. (Replaying a run where something broke draws
  it anyway: the run's path goes along it.)
- **⇄ asks** on a chip: a step marked `#[Effects]`, which reports progress or asks questions in
  the middle of its work (the library's "Steps that yield effects"). The panel lists what it
  yields.
- **Input and Output** chips are the board's ends. The Output says `never ✓` when no error is
  left. Clicked, the panel shows their types.
- **Click a chip** to see what it is in the panel on the right: its class by its full name (or
  closure), the file and line it is written at (each with a copy button; the file a link to the
  editor when one is given), what it takes and gives, each error it can give and where that
  error goes (with what the error is: its doc comment's first sentence), and what an exception
  in it becomes. A construct (`choose`, `all`, …) says it is the library's, and where it is
  written. A board a class made (a route's pipeline) says which class, and where, when nothing is
  picked.
- **A type in the panel** opens what the class is when clicked (what a chip takes and gives,
  its errors, a rail's type, a field's type in the details): its full name, its doc comment's
  first sentence, its fields, and the file it is written in (a link to the editor when one is
  given). The Input, the Output and a rail show theirs at once. The pipeline's document says it
  (`types`).
- **The panel's edge** drags to make it wider or narrower; it keeps that width, and a
  double-click on the edge gives it its usual width.
- **Drag** the board to move it, and use the mouse wheel to zoom.

## Stepping inside

Double-click a chip marked **⤵ opens**: a nested pipeline, a handler or a tee that is a pipeline,
or a construct. The breadcrumb at the top leads back; Esc goes back one level, and so does the
browser's back button. The address says where you are (the boards opened, by their titles as
slugs, the chip picked, the run replayed and its step), so a reload lands in the same place and a
link to it can be shared: `http://127.0.0.1:8070/Users%20API/choose-the-endpoint/sign-up-endpoint/sign-up?chip=saveaccount`.
Inside:

- **choose**: the choices one under the other, in the order they are tried. The input goes to
  the first; what a choice does not accept goes on to the one under it.
  The value of the choice that took it, and the errors any choice gives, come together on the
  right ("first accepted"); the last one not accepting it gives `NoneAccepted`.

  ![Inside the demo's choose: its nine endpoints](docs/images/example-choose.png)

- **all, validateAll**: the parts in a column, each by its name, the input split to each, every
  part's two rails going straight into the chip gathering their values by name. The errors leave
  together: "the first error" (all) or "collected → Invalid" (validateAll).

  ![Inside the demo's sign-up validation: five checks](docs/images/example-validate-all.png)

- **each, validateEach**: the pipeline run for every item.
- **A handler that is a pipeline**: the error it takes comes in as its value.
- **A tee that is a pipeline**: the value comes in as its value, and goes on unchanged outside.

## Replaying runs

- **The runs** of the pipeline on the board are listed in the panel, newest first: time, label,
  outcome, duration. Click one to replay it. Runs written while the viewer is open come in by
  themselves (the list is asked for every 2 seconds while the tab is shown).
- **The path** the run took is lit along the rails, the rest faded: read it left to right to see
  where it switched to the error rail and where a handler switched it back. Each lit segment
  carries what passed there (the value when it fits, its class otherwise; all of it on hover).
- **Each chip's header** says how it went: `✓`, an error `✖ UserAlreadyExists`, an exception
  `⚡ RuntimeException`, `×3` when it ran several times (the steps of an `each`), or `not run`.
- **Step inside** a construct or a nested pipeline: the run stays, its boards lit the same way.
- **Step by step**: ◀ and ▶ go through the run in order. The boards the step is on open by
  themselves, the path is lit only up to the step, the chip of the step is outlined (`running`
  while it runs, `not yet` for what is to come), and the bar says what happens: `step 12 of 24 ·
SaveAccount gives UserAlreadyExists(…)` (the breadcrumb above it says where). **Whole run** goes back.
- **A step that asks** shows each question it asked and the answer it got (`null`: nobody
  answered), and the last progress it reported (`Deleting users 2/2`). Stepping through, a
  question is a step of its own: `DeleteMatches asks ConfirmDeletion(…) → true`.
- **Click a chip** to see what it took and gave in this run; the Input and Output say what came in
  and what went out. A value kept opens to all of it: every field, nested ones indented. A
  request shows its method, path, headers and body, a response its status, headers and body;
  secrets (a password, a token, the `Authorization` header) come masked as `***`. A step that
  threw says where the exception was thrown (`thrown at src/Infrastructure/Users.php:42`), and,
  thrown in an installed package, where the project's code called into it (`from …`): links
  opening the editor when one is given.
- **Stop replaying** with its button, or Esc on the top board.
- **A run in a link** is replayed when it is among the documents given here; otherwise the viewer
  says so. A run recorded on another version of the pipeline is not replayed on this one.

The demo's run for a path no route takes, replayed: the choose gave `NoneAccepted`, its handler
answered, the handlers before and after it did not run.

![The demo's run for a path no route takes, replayed](docs/images/example-run.png)

## Example runs

An example run is a run the tests kept: a test sets a known state, runs a pipeline on a chosen
input, and the run is kept, labeled with the test's title (a Behat scenario's:
`Visit › Each visit is counted`). It shows how the pipeline carries one example of a rule, on test
data; it is not something that happened. Examples are told apart by the folder they are in: a
folder given with `--examples` (as many times as needed) holds examples, every other folder runs
that happened. The documents are the same (`turnout.trace/1`): a run copied out of a folder of
examples is an ordinary run.

In the list of runs, the examples come under a heading of their own, **Examples**, below the runs
that happened, each marked `example`, in the order the tests ran them. One is replayed like any
run; the bar says **Replaying an example**. A file under both kinds of folder (`var`, and
`--examples var/examples`) is read once, as an example.

## Trying a scenario

A viewer given `Tries` can also run something: a small scenario put together in the viewer, run
exactly as the application's tests run (Behat, on the tests' in-memory adapters), and its runs
replayed at once. The `Given` steps set the state, a `When` acts, `Then`s (if any) check. No HTTP,
no network, no database. A tool that can run the application's tests gives the viewer its `Tries`
(below); `vendor/bin/turnout-viewer` alone has none, shows no Try button, and only reads files.

- **Try** at the top right opens the Try panel, on the left of the board.
- **Add a step** picks a `Given`, `When` or `Then` from the steps the tests define (what
  `behat -dl` lists): a try is never typed as free text, so it cannot hold a step the tests do not
  define. Each placeholder (`:name`, `:email`) is a field of its own; a step taking a table or a
  text block gets a text area (a table's rows as in a feature file: `| name | email |`).
- **The steps** are listed in order, each moved up (↑) or down (↓), or removed (✕). The Gherkin
  they make is shown under them, read only: a value that is not a word or a number is put in quotes
  (`"ada@example.com"`), a keyword repeated is written `And`.
- **Run** runs the try. When it ends, it says whether it passed, lists the runs it kept, and
  replays the last one on its board (a try's `Given`s set the state, so its `When`'s run is
  usually the last); a click replays another. The bar says **Replaying a try**. Behat's output
  comes under the steps.
- **Try from here**, in the bar when an example is replayed: the panel is filled with the steps of
  the example's scenario (found by its label, `<Feature> › <Scenario>`; a scenario outline's row
  with its values), each value in its field, the `Then`s left out. Change a name, a count, a step,
  and run. A line no step defines is left out, and the panel says which.
- **Copy as scenario** copies the try as a scenario, indented for a feature file, under the title
  written in the panel. The viewer never writes into a feature file: it does not edit code.

The panel and its last try are kept in the browser's tab: a reload finds them as they were.

### Giving the viewer tries

A tool implements `Tries` and gives it to the `Server` (as it gives its `Documents`):

```php
interface Tries
{
    /** @return list<StepDefinition> the step definitions of the application's tests */
    public function steps(): array;

    /** @return ?list<ScenarioStep> the steps of the scenario of a title, its Background's first; null: none */
    public function scenario(string $title): ?array;

    /** Runs a try: the steps of one scenario as Gherkin, without the Feature: and Scenario: lines. */
    public function run(string $steps): TryResult;
}

new Server($documents, $editorLink, tries: $tries)->serve();
```

- A `StepDefinition` is a step a context defines: its `StepKeyword` (`Given`, `When`, `Then`), its
  pattern as Behat lists it, the pattern split into `parts` (text as written, and `Placeholder`s:
  a Turnip placeholder's value is put in quotes when it needs them, a regex group's is written as
  it is), and the `StepArgument` it takes (`Table`, `Text`), if any.
- A `ScenarioStep` is a line of a scenario: its keyword (an `And` takes the one before it), its
  text, the definition it matches (null: none does), its values in the order of the placeholders,
  and its table's rows or its text block's text.
- A `TryResult` says whether the try passed, Behat's output, and the `Document`s it kept: its runs
  (`turnout.trace/1`) and the pipelines they ran on (`turnout.pipeline/1`).

`InMemoryTries` is one without Behat, for tests: the steps and the scenarios given, and a try
passing (keeping the documents given) when its every line matches a step given.

## The scratchpad

A viewer given a `Scratchpad` can run a piece of PHP in the application: the code typed beside the
board, its result shown under it, and the runs it kept replayed at once. A tool that can run code
in the application gives it (the framework's `turnout view`, in development);
`vendor/bin/turnout-viewer` alone has none, and shows no Scratchpad button.

- **Scratchpad** at the top right opens the pane, on the left of the board.
- **The code** is typed as at the shell's prompt (no `<?php`), PHP highlighted. Each run is in a new
  process: a change to the application's code is in the next run.
- **Services laid over the container**: none (the container as the application boots it), or one of
  the files the tool lists (`tests/services.php`: the tests' in-memory adapters).
- **Run** (or Ctrl+Enter) runs it. Its result shows under the code as var-dumper shows it (values
  folded and unfolded), then what it printed; when it threw, the exception's class, message, file
  and line. The runs it kept are listed, and the last one replayed on its board; a click replays
  another. The bar says **Replaying from the scratchpad**.
- **Save** (or Ctrl+S) keeps the code under the name written beside it (letters, digits, `.`, `_`,
  `-`); the pieces saved last are listed under **Saved pieces**, and a click picks one up again.

The pane, its code and its last result are kept in the browser's tab: a reload finds them as they
were.

The result is the tool's HTML (var-dumper's `HtmlDumper`, with its own style and script), shown in
an iframe sandboxed to run scripts only: var-dumper's script folds the values, and the frame has an
origin of its own, so nothing in it reaches the viewer's page, its storage or the server. Its page
lets nothing load (no requests, no images) but its inline style and scripts.

### Giving the viewer a scratchpad

A tool implements `Scratchpad` and gives it to the `Server`:

```php
interface Scratchpad
{
    /** @return list<string> the services files that can be laid over the container */
    public function servicesFiles(): array;

    /** Runs a piece of code (no `<?php`), with one of servicesFiles() laid over the container, or none. */
    public function run(string $code, ?string $services): ScratchResult;

    /** @return list<ScratchPiece> the pieces of code kept, the one saved last first */
    public function saved(): array;

    public function load(string $name): ?string;

    public function save(string $name, string $code): void;
}

new Server($documents, $editorLink, scratchpad: $scratchpad)->serve();
```

- A `ScratchResult` is its result as HTML (null when it threw), what it printed, what it threw (a
  `Thrown`: the exception's class, message, file and line) and the `Document`s it kept: its runs
  (`turnout.trace/1`) and the pipelines they ran on (`turnout.pipeline/1`).
- A `ScratchPiece` is a piece of code kept: its name, and when it was saved (a Unix time).
- The server hands over only what it checked: a services file the scratchpad lists, a name of
  letters, digits, `.`, `_` and `-` (`Server::PIECE_NAME`). And it answers only the viewer's own
  page on 127.0.0.1 or localhost (the request's Host and Origin), a POST only with a JSON body:
  another page open in the browser cannot run code through it.

`InMemoryScratchpad` is one running nothing, for tests: the services files given, the result given
for each piece of code (one it has none for throws a `LogicException`), and the pieces kept in
memory.

## Planning a pipeline

The package carries a second app, the planner: a new pipeline planned on the board before it is
written. Its steps are picked from the components the project has, new components are added by
name and types where none fits, the constructs and the error handlers are placed on the rails, and
**Generate** writes the code: the class making the pipeline, and an empty class for each new
component. Implementing those is the developer's work; PHPStan and the tests take it from there.
The planner writes code once and never edits it: once generated, the code is the pipeline, and the
viewer shows it as it shows any other.

```sh
vendor/bin/turnout-planner             # in the project's folder; then open http://127.0.0.1:8071
vendor/bin/turnout-planner --port 8072 ../shop
```

It is for development: it listens on 127.0.0.1, answers only its own page (as the scratchpad does),
and is refused in a project whose `APP_ENV` is `prod`. `APP_ENV` is read as a Turnout application
reads it, kept simple: the environment's variable when it is set; otherwise the last `APP_ENV=`
line of `.env`, then of `.env.local`; `prod` when there is a `.env` naming none. A project with no
`.env` and no variable has no environments, and is planned in. A tool starting it on its project
(the framework's `turnout plan`) calls `Turnout\Viewer\Planner\Planner::start($root, $port, $autoload)`.

- **The palette**, on the left: the classes under the project's own namespaces (its
  `composer.json`'s `autoload.psr-4`) with an `__invoke()`, grouped by namespace, with a filter (a
  name or a type). Each is read as the library reads a class named in a pipeline
  (`ComponentDescription`, `ComponentExport`): what it takes, the value it gives and its domain
  errors (in red). A class whose `__invoke()` takes nothing and returns a `Pipeline` is a pipeline
  (purple), read from its `@return Pipeline<In, Out, Errors>`. Nothing is made: no container, no
  dependency. **Scan again** reads the classes again.
- **A new plan** is given its name, the class it goes in (suggested from the name:
  `Shop\Application\PlaceOrder\PlaceOrder`, written in the file its namespace gives) and the type it
  takes. A plan is kept as a draft as it changes (`var/planner/<name>.json`, the planner's own
  format), so an unfinished plan can be left and opened again from the list (or the address,
  `?draft=<name>`), or discarded.
- **On the board**, a click in the palette places a component after the chip picked (the Input: at
  the start; nothing: at the end): as a step, a nested pipeline, or, when it takes domain errors
  only, an error handler. The panel on the right adds a **new component**, or a **construct**
  (`choose`, `all`, `validateAll`, `each`, `validateEach`, or a tee given a pipeline of its own),
  started with one part taking what the rail carries there. Double-click a construct to step
  inside: a choose's choices, an all's parts (each named, moved, removed, added), then each part's
  steps, placed the same way. A stage picked is given a name (`pipe($step, 'Name')`), placed as a
  step or a tee, moved, **replaced** (the next click in the palette), or removed; an all is given the
  class its values are made **into**.
- **The rails** are labeled as on the viewer's board, worked out in the browser as stages are
  added: a step's value goes on, its errors join the error rail; a handler takes the errors its
  input names (the class, a parent of it, an interface it implements; `DomainError` takes all) and
  its value joins the value. A step whose input does not take the rail's value is marked on its chip
  (⚠), and so is a handler that takes no error the rail carries. This guides; PHPStan has the last
  word.
- **A new type**, from the plan's panel ("New type…"): a data class or a domain error, its name, its
  fields (a name and a type each, in order) and its namespace (the plan's `Data` or `Error`
  namespace at first; the folder it goes in shown). From then on it is a class like the project's:
  offered in every type field, a domain error among a new component's errors and on the error
  rail. It is listed in the plan's panel, and can be removed while the plan names it nowhere.
- **A new component** is given its name and kind (a step, a tee, an error handler), the type it
  takes (the rail's value, or for a handler the errors on the rail, at first), the value it gives,
  the domain errors it gives (the project's, or others written), whether it is `#[NoThrow]`, and
  its namespace (the plan's `Component` namespace at first; the folder it goes in shown). It is
  placed at once and listed in the palette, under **New in this plan**. Types are the project's
  classes and PHP's own, written with their full names (`list<Shop\Domain\Item>`, `?string`).
- **Test stubs**, written by Generate unless "Write test stubs" is unticked, as far as the project
  allows them (the panel says which, and why not the others):
  - for a use case (a class named as its namespace's last part, `Shop\Application\PlaceOrder\PlaceOrder`)
    in a project with a `behat.php` and a `LastResult` in its tests' `Application` namespace (the
    Turnout skeleton's layout): its feature (`features/place_order.feature`: a title, an empty
    "Rules:", one scenario to fill) and its context (`<tests>\Application\PlaceOrderContext`), whose
    `When` runs the use case on its input made from the step's words (`place order with :items`)
    into `LastResult`, the context added to `behat.php`'s `withContexts(…)`. An input the words
    cannot give (a class or a list among its parameters) is left to be made by hand: the step
    throws until it is;
  - for each new component, in a project with PHPUnit and a tests' namespace
    (`autoload-dev.psr-4`): a unit test marked incomplete, in the tests' `Unit` namespace as the
    component's (a last `Component` left out).
- **Generate** writes the pipeline's class, each new component's that the plan places, each new
  type's and the test stubs, and removes the draft. It never overwrites: when a class or a file is
  there already, nothing is written and the panel says which. Then the project's own tools run on the new files, when it has them:
  `vendor/bin/phpcbf` (with its PHPCS configuration), then `vendor/bin/phpstan analyse`. PHPStan's
  errors are shown on the chips, by file and line (one in a new component's file on the chips
  naming it); the files stay written for the developer to fix.

What Generate writes, for a plan of two steps from the palette, a new one and a handler:

```php
final readonly class PlaceOrder
{
    /** @return Pipeline<NewOrder, Receipt, BrokenPipe> */
    public function __invoke(): Pipeline
    {
        return Pipeline::for(NewOrder::class, 'Place order')
            ->pipe(CheckItems::class)
            ->pipe(ReserveStock::class, 'Reserve the stock')
            ->pipe(WriteReceipt::class)
            ->pipeError(AnswerProblem::class);
    }
}

final readonly class WriteReceipt
{
    /** @throws LogicException not implemented yet */
    public function __invoke(Order $order): Receipt
    {
        throw new LogicException('Not implemented yet');
    }
}
```

Each with its namespace and its imports, sorted. A type the native types cannot say is written in
PHPDoc too (`@param list<Item> $items`). A component marked `#[NoThrow]` is written with the
attribute: its stub's throw is then reported by PHPStan until it is written, which is the reminder.
A pipeline's or a part's input that is not a class is written as a `Type` (`Type::string()`,
`Type::listOf(Item::class)`, `Type::nullable(…)`).

A new type is written as the project's own are, its fields promoted in a `#[NoThrow]` constructor:

```php
final readonly class Printed
{
    /** @param positive-int $copies */
    #[NoThrow]
    public function __construct(public Receipt $receipt, public int $copies)
    {
    }
}

final readonly class PrinterOffline implements DomainError
{
}
```

## Its parts

- `src/`, `bin/`: the PHP package. `bin/turnout-viewer` starts PHP's built-in server with
  `bin/router.php`, which hands the request to the `Server`: the build's files, and what the app
  asks (`api/pipelines`, `api/pipeline?name=…[&version=…]`, `api/runs?name=…`,
  `api/run?name=…&id=…`, `api/editor`; given `Tries`: `api/try/steps`,
  `api/try/scenario?title=…`, `POST api/try`; given a `Scratchpad`: `api/scratch/services`,
  `POST api/scratch`, `api/scratch/pieces`, `api/scratch/piece?name=…`, `POST api/scratch/piece`),
  answered from `Documents` (`Folders`: the `.json` files
  under the paths given, and under the folders of examples as examples:
  `new Folders($paths, $examples)`) sorted out by the `Library` (pipelines by name and version,
  runs, each saying whether it is an example, files skipped), the document given checked by
  `SchemaCheck`. A `Document` made with `example: true` is an example. A tool given its documents another way
  (the framework's `turnout view`: exported on the spot) implements `Documents` and serves its own
  `Server` from a router of its own.
- `dist/`: the app's build, committed: what the package serves.
- `packages/core`: the formats (`format.ts`, `run.ts`), checked against the types generated from
  the JSON Schemas (`test/schema-types.ts`, by `tsc`), and a pipeline (or a construct stepped into)
  turned into a board (`board.ts`): every chip a two-track function, each rail labeled with what it
  carries there, laid out in fixed rows.
- `packages/core/src/tries.ts`: a try's steps written as Gherkin, and a scenario's steps made a try.
- `packages/core/src/scratch.ts`: the page a scratchpad's result is shown in.
- `apps/web`: the React app: the pipelines listed, the board drawn, a panel for the chip selected,
  stepping inside on a double click, a breadcrumb back (Esc), runs replayed, the Try panel, the
  scratchpad (its code editor, CodeMirror, a chunk of its own loaded when the pane opens).
- `src/Planner`, `bin/turnout-planner`, `bin/planner-router.php`: the planner's server
  (`PlannerServer`, PHP's built-in server started by `Planner::start()`): the project (`Project`: its
  namespaces, its `APP_ENV`), the palette (`Palette`), the drafts (`Drafts`), a plan as the page
  sends it (`Plan`, its new components and types) written as code (`Code`), with its test stubs
  (`TestStubs`), by `Generator`, which runs the project's tools. It
  answers `api/project`, `api/palette`, `api/drafts`, `api/draft?name=…`, `POST api/draft`,
  `POST api/draft/remove` and `POST api/generate`.
- `apps/planner`: the planner's React app, built into `dist/planner/`, drawing the viewer's board
  (`packages/core`, and the web app's `BoardView` and styles): the palette, the panel's forms, the
  draft's format and its editing (`draft.ts`), and the rails worked out as stages are added
  (`rails.ts`).

## Developing it

```sh
composer install   # the PHP package's dependencies, and the schemas' TypeScript types (tkotosz/turnout-schemas)
npm install
npm run check      # types, lint, formatting, unit tests
npm run build      # the app's build, in dist/: commit it with the change to the source
npm run serve -- <folder> …   # bin/turnout-viewer, on the build as it is
npm start -- <folder> …       # built first
npm run dev        # Vite, with hot reload; /api goes to `npm run serve` on port 8070
npm run dev:planner   # the planner in Vite; /api goes to `php bin/turnout-planner <project>` on port 8071
npm run e2e        # the built planner in Chromium, a plan made and generated on a copy of
                   # tests/Planner/project (npm run e2e:planner), then the built viewer, on
                   # apps/web/e2e/documents (and given InMemoryTries: apps/web/e2e/tries-router.php;
                   # InMemoryScratchpad: apps/web/e2e/scratch-router.php); a screenshot folder as
                   # argument (npm run e2e:viewer for the viewer alone)
npm run e2e -- --docs   # the same, writing the docs' pictures: this README's (docs/images) and the
                        # library's (../pipeline/docs/images, the library beside this repository)
npm run e2e:documents   # apps/web/e2e/documents written again by the demo application (../demo)

vendor/bin/phpunit           # the PHP package's tests
vendor/bin/phpstan analyse   # level max
vendor/bin/phpcs             # code style (PSR-12, classes imported with use); vendor/bin/phpcbf fixes it
infection                    # mutation testing (PHP 8.4 with pcov)
```

CI builds the app again and fails when `dist/` differs from the build of the source: the Node
version is pinned there for that (`.github/workflows/ci.yml`).

The unit tests read `packages/core/test/pipelines.json` and the runs in `packages/core/test/runs`,
written from the demo application with the library. After changing the formats or the demo:

```sh
php packages/core/test/write-fixtures.php ../demo
```

## License

MIT, see `LICENSE`.
