import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

// vite.config.ts(alias '@' 등)를 그대로 재사용하고 테스트 설정만 덧붙인다.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
      // 개발자의 .env.local(VITE_API_MODE=http)과 상관없이 Mock으로 돌린다. http 모드 테스트는 각 파일에서 vi.stubEnv로 바꾼다.
      env: { VITE_API_MODE: 'mock' },
    },
  }),
)
