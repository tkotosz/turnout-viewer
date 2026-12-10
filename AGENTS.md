# Turnout viewer

See `README.md` for what it is, how to start it, and how to build and test it.

- The viewer draws the documents the library gives (`turnout.pipeline/1`, `turnout.trace/1`) and
  does no type reasoning; a change to what is shown that needs knowledge of types belongs in the
  library's export (`Export\PipelineExport` in `tkotosz/turnout-pipeline`). Where the documents come from
  is not its concern: its server reads the folders it is started on.
- Before finishing a change: `npm run check`, then `npm run build` and `npm run e2e`. A change to
  how boards look also refreshes the docs pictures: `npm run e2e -- --docs` (this README's, the
  library's demo picture, and every library docs snippet marked `// Viewer:`). `npm run ship`
  copies the build into `../turnout/dist/viewer`, committed there, for `vendor/bin/turnout view`.
- TypeScript is pinned to 6.0 (`typescript-eslint` supports up to it).
