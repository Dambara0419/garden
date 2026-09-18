import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    // macOS の Docker では bind mount の変更通知が届かないことがあるので
    // ポーリングで見張る。これが無いとホットリロードが効かない。
    watch: { usePolling: true, interval: 300 },
    proxy: {
      '/api': {
        // Docker の中では api というサービス名で引ける。
        // ホストで npm run dev するときは api というホスト名が無いので、
        // API_TARGET=http://localhost:3000 を渡して切り替える。
        target: process.env.API_TARGET ?? 'http://api:3000',
        changeOrigin: true,
      },
    },
  },
});
