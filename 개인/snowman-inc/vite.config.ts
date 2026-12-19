import { defineConfig } from 'vite';

// GitHub Pages 의 하위 폴더에서도 열리도록 상대 경로로 빌드
export default defineConfig({
  base: './',
  build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
});
