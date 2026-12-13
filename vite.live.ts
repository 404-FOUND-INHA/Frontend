import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config.ts'

// Local presentation server. Do not enable this proxy for the sample preview or builds.
export default mergeConfig(base, defineConfig({
  // dev:live always uses the local proxy, even with a mock .env.local.
  define: {
    'import.meta.env.VITE_API_MODE': JSON.stringify('http'),
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify(''),
  },
  server: {
    host: 'localhost',
    strictPort: true,
    port: 5174,
    proxy: {
      '/api': {
        target: 'https://api.libsync.cloud',
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (outgoing, req) => {
            if (req.headers.origin === 'http://localhost:5174') outgoing.removeHeader('origin')
          })
        },
      },
    },
  },
}))
