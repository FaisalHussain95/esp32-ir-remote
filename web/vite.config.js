import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `DEVICE_URL=http://192.168.1.50 npm run dev` proxies the API to a real device.
const target = process.env.DEVICE_URL || 'http://ir-remote.local';
const proxy = { target, changeOrigin: true };

export default defineConfig({
  plugins: [preact(), viteSingleFile()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Everything (JS, CSS, any asset) is inlined into one index.html: no external
    // requests, so the UI works offline on the device's setup access point.
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    reportCompressedSize: false,
  },
  server: {
    proxy: {
      '/api': proxy,
      '/presets.json': proxy,
    },
  },
});
