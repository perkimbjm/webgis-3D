import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Vite configuration to enable React support.  The server port is set to 3000
// for convenience, but can be changed if needed.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
  },
});