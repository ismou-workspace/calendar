import { ismouPage } from '@ismou-workspace/ui/vite';
import { phosphorIcons } from '@ismou-workspace/ui/vite/phosphor-icons';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** The calendar API in development; in production it serves this client itself. */
const CALENDAR_API_URL = 'http://localhost:4300';

export default defineConfig({
  plugins: [react(), tailwindcss(), ismouPage('calendar'), phosphorIcons()],
  server: {
    port: 5176,
    strictPort: true,
    proxy: {
      '/api': CALENDAR_API_URL,
      '/.well-known': CALENDAR_API_URL,
    },
  },
});
