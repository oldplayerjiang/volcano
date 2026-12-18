import { defineConfig } from 'vite';

export default defineConfig({
  // 相对路径，构建产物可以放在任意子目录下
  base: './',
  server: {
    host: true,
    port: 5173
  },
  preview: {
    host: true,
    port: 4173
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // three 体积大且稳定，单独成块以便业务代码更新时复用长期缓存
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
        }
      }
    }
  }
});
