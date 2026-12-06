import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the pipelines come from `pipeline view` (the PHP side) on its default port.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { proxy: { '/api': 'http://127.0.0.1:8070' } },
});
