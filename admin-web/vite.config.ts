import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Permite importar ../shared (lógica comum com app e backend).
export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: [path.resolve(__dirname, '..')] } },
  // Gera direto em firebase/hosting: o Firebase só publica pastas dentro do projeto dele.
  build: { outDir: '../firebase/hosting', emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 1500 },
});
