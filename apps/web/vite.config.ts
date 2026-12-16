import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The build goes to the repository's dist/ (committed: what the PHP package serves). In development
// the documents come from the viewer's server (`npm run serve -- <folder> …`) on its default port.
export default defineConfig({
  plugins: [react()],
  // absolute: the viewer is served at the root, its addresses deep (/Users/choose/…)
  base: '/',
  // the scratchpad's code editor (CodeMirror) is a chunk of its own, about 520 kB, loaded only when
  // the scratchpad is opened
  build: { outDir: '../../dist', emptyOutDir: true, chunkSizeWarningLimit: 600 },
  server: { proxy: { '/api': 'http://127.0.0.1:8070' } },
});
