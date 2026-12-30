import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = import.meta.dirname;
// Otisk obsahu obou map (web/public/world*.topo.json): jde do adresy (?v=…), takže mapy můžou mít dlouhou cache.
const topoV = createHash('sha256')
  .update(readFileSync(join(root, 'public/world.lo.topo.json')))
  .update(readFileSync(join(root, 'public/world.topo.json')))
  .digest('hex').slice(0, 10);

// Hrubá mapa se začne stahovat hned s HTML, souběžně s JavaScriptem (glóbus ji potřebuje jako první).
const preloadTopo = (): Plugin => ({
  name: 'preload-topo',
  transformIndexHtml: () => [{ tag: 'link', attrs: { rel: 'preload', href: `/world.lo.topo.json?v=${topoV}`, as: 'fetch', crossorigin: '' }, injectTo: 'head' }],
});

// Data zemí jako JSON.parse('…') místo JS objektu: menší a rychleji zpracované (import 'virtual:countries').
const countriesJson = (): Plugin => {
  const file = join(root, '../data/countries.json');
  return {
    name: 'countries-json',
    resolveId: (id) => (id === 'virtual:countries' ? '\0virtual:countries' : null),
    load(id) {
      if (id !== '\0virtual:countries') return null;
      this.addWatchFile(file);
      const min = JSON.stringify(JSON.parse(readFileSync(file, 'utf8')));
      return `export default JSON.parse(${JSON.stringify(min)});`;
    },
  };
};

export default defineConfig({
  root,
  plugins: [react(), preloadTopo(), countriesJson()],
  define: { __TOPO_V__: JSON.stringify(topoV) },
  server: {
    port: 5173,
    host: true,
    // v lokálním vývoji běží API přes `npm run worker:dev` na portu 8787 (jiný port: API_PORT=…)
    proxy: { '/api': `http://localhost:${process.env.API_PORT ?? 8787}` },
    fs: { allow: ['..'] },
  },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2020', chunkSizeWarningLimit: 900 },
});
