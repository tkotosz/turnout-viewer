# Turnout viewer

See `README.md` for what it is, how to start it, and how to build and test it.

- The viewer draws the documents the library gives (`turnout.pipeline/1`, `turnout.trace/1`) and
  does no type reasoning; a change to what is shown that needs knowledge of types belongs in the
  library's export (`Export\PipelineExport` in `tkotosz/turnout-pipeline`). Where the documents come
  from is not its concern: `Documents` gives them (`Folders`, or a tool's own). It runs nothing
  itself: trying a scenario is a tool's, given as `Tries` (none: no Try button), and so is running a
  piece of code, given as a `Scratchpad` (none: no scratchpad).
- The planner (`apps/planner`, `src/Planner`, `vendor/bin/turnout-planner`) is the one part that
  writes code: a new pipeline's class, its new components' and new types', and its test stubs,
  once, never over a file that is there (the one file it adds to is a project's `behat.php`: a new
  use case's context). It works out the rails in the browser only to guide (`apps/planner/src/rails.ts`, as the
  library's export does); PHPStan, run on what it writes, has the last word. Development only:
  127.0.0.1, its own page, refused when the project's `APP_ENV` is `prod`.
- It is a Composer package (`tkotosz/turnout-viewer`) carrying its build: `dist/` is committed, and
  CI fails when it is not the build of the source. A change to `apps/` or `packages/` (or to the npm
  dependencies) is committed with `npm run build`'s `dist/`.
- Before finishing a change: `vendor/bin/phpunit`, `vendor/bin/phpstan analyse`, `vendor/bin/phpcs`,
  `npm run check`, then `npm run build` and `npm run e2e`. A change to how boards look also refreshes
  the docs pictures: `npm run e2e -- --docs` (this README's, the library's demo picture, and every
  library docs snippet marked `// Viewer:`).
- Mutation testing (Infection, 95% of the covered mutants caught, in CI): `infection` with PHP 8.4
  and pcov.
- TypeScript is pinned to 6.0 (`typescript-eslint` supports up to it).
