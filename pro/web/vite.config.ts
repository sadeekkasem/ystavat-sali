import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'

const page = (name: string) => new URL(`./${name}.html`, import.meta.url).pathname

export default defineConfig({
  base: './',
  plugins: [preact()],
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 0, // never inline assets as data: URLs (keeps the CSP simple)
    rollupOptions: {
      input: { index: page('index'), screen: page('screen'), staff: page('staff'), settings: page('settings') },
    },
  },
})
