import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Amplify injects these two while it builds. Both are safe in a browser. Without them, sharing by link is switched off.
export default defineConfig({
  plugins: [react()],
  define: { __BACKEND_URL__: JSON.stringify(process.env.AMPLIFY_BACKEND_URL ?? ''), __BACKEND_KEY__: JSON.stringify(process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '') },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000, maxWorkers: 2 },
});
