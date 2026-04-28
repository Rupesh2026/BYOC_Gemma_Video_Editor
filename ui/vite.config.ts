import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3006',
        changeOrigin: true,
        timeout: 120000,       // 2 min — Gemma generation can take 20-40s
        proxyTimeout: 120000,
      },
      '/ws': { target: 'ws://localhost:3006', ws: true },
    },
    watch: {
      usePolling: true,
    },
  },
});
