import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            // 여러 페이지가 함께 쓰는 작은 모듈을 묶되 로그인 의존성은 분리한다.
            {
              name: 'app-shared',
              test: /[\\/]src[\\/](api|hooks|mocks|components|pages|types)[\\/](?!auth|client|ApiError|latency)/,
              minShareCount: 6,
            },
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/, minShareCount: 2 },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
})
