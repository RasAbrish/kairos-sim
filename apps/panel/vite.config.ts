import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Read-only panel: serves the static /snapshot.json from public/. No proxy, no API, no server code.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { name: 'panel', environment: 'jsdom', include: ['src/**/*.test.tsx'] },
});
