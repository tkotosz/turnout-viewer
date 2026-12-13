import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The build goes to the repository's dist/ (committed: what the PHP package serves). In development
// the documents come from the viewer's server (`npm run serve -- <folder> …`) on its default port.
export default defineConfig({
  plugins: [react()],
  // absolute: the viewer is served at the root, its addresses deep (/Users/choose/…)
  base: '/',
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { proxy: { '/api': 'http://127.0.0.1:8070' } },
});
