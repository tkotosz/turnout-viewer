# Pipeline viewer

See `README.md` for what it is and how to build and test it.

- The viewer draws what the PHP side exports and does no type reasoning; a change to what is
  shown that needs knowledge of types belongs in the export (`Picture\Export` in the library).
- Before finishing a change: `npm run check`, then `npm run ship` and `npm run e2e`. The shipped
  build in the library's `dist/viewer` is committed there. A change to how boards look also
  refreshes the library's docs pictures: `npm run e2e -- --docs` (the example application's, and
  every docs snippet marked `// Viewer:`).
- TypeScript is pinned to 6.0 (`typescript-eslint` supports up to it).
