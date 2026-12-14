// @ts-check
import svelte from '@astrojs/svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

// Static site: the whole game runs in the browser, with no backend.
// Deployed as a Cloudflare Pages project at
// https://robot-lab.didattica.mattia-marini.com/ (see .github/workflows/deploy.yml).
export default defineConfig({
  site: 'https://robot-lab.didattica.mattia-marini.com',
  build: {
    inlineStylesheets: 'always',
  },
  integrations: [svelte()],
  vite: {
    plugins: [tailwindcss()],
  },
});
