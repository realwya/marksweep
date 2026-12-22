import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: 'MarkSweep(Redesign)',
    description: 'Garbage collection for your X bookmarks.',
    permissions: ['storage', 'unlimitedStorage'],
    host_permissions: ['https://x.com/*', 'https://api.x.com/*', 'https://abs.twimg.com/*'],
  },
});
