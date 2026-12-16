import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The build goes to the repository's dist/planner/ (committed: what the PHP package serves), after
// the viewer's (which empties dist/). In development the API is the planner's server
// (`php bin/turnout-planner <project>`) on its default port.
export default defineConfig({
  plugins: [react()],
  base: '/',
  build: { outDir: '../../dist/planner', emptyOutDir: true },
  server: { port: 5174, proxy: { '/api': 'http://127.0.0.1:8071' } },
});
