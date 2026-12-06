# Pipeline viewer

A read-only viewer for typed two-track pipelines: each pipeline drawn as a board of chips and
wires, laid out automatically. Nothing on it can be edited.

- `packages/core`: the format the PHP side exports (`format.ts`), a pipeline (or a construct
  stepped into) turned into a board (`board.ts`), and the layout (`layout.ts`, elkjs).
- `apps/web`: the React app: the pipelines listed, the board drawn, a panel for the chip selected,
  stepping inside on a double click, a breadcrumb back (Esc).

The library serves the built viewer and the pipelines with `vendor/bin/pipeline view`; the viewer
reads `api/pipelines` (their names) and `api/pipeline?name=…` (one, exported).

## Developing it

```sh
npm install
npm run check      # types, lint, formatting, unit tests
npm run ship       # build, and copy the build into ../pipeline/dist/viewer
npm run e2e        # the shipped viewer in Chromium, served by ../pipeline (PHP); a screenshot folder as argument
npm run dev        # Vite; /api goes to `php bin/pipeline view --pipelines examples/pipelines.php` in ../pipeline
```

The unit tests read `packages/core/test/pipelines.json`, written by the PHP side from its example
application. After changing the export:

```sh
(cd ../pipeline && php bin/pipeline export --pipelines examples/pipelines.php) > packages/core/test/pipelines.json
```
