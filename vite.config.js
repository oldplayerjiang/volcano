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
    // 保持默认告警阈值，避免大 chunk 回归被掩盖；Cesium 已显式分包，告警仅代表真实异常
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        // 大依赖单独成块以便业务代码更新时复用长期缓存
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/cesium')) return 'cesium';
        }
      }
    }
  }
});
