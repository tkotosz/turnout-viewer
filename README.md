# Pipeline viewer

A read-only viewer for typed two-track pipelines: each pipeline drawn as a railway of chips, the
value rail and the error rail running through every one. Nothing on it can be edited.

- `packages/core`: the format the PHP side exports (`format.ts`), and a pipeline (or a construct
  stepped into) turned into a board (`board.ts`): a railway, every chip a two-track function
  (value rail on top, error rail below), each rail labeled with what it carries there, laid out
  in fixed rows.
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
npm run e2e -- --docs   # the same, writing the screenshots of the library's docs (../pipeline/docs/images)
npm run dev        # Vite; /api goes to `php bin/pipeline view --pipelines examples/pipelines.php` in ../pipeline
```

The unit tests read `packages/core/test/pipelines.json` and the runs in `packages/core/test/runs`,
written by the PHP side from its example application. After changing the export or the example:

```sh
(cd ../pipeline && php bin/pipeline export --pipelines examples/pipelines.php) > packages/core/test/pipelines.json
php packages/core/test/record-runs.php ../pipeline    # the runs they replay, in packages/core/test/runs
```

## License

MIT, see `LICENSE`.
