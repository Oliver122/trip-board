import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv, type ProxyOptions } from 'vite'
import { appFilesPlugin } from './app-files'
import { joinPreviewPlugin } from './join-preview'

// Same defaults as @tripboard/shared. The config is loaded by Node, which
// cannot follow the shared package's .js specifiers back to .ts sources.
const defaultWebPort = 5180
const defaultApiPort = 4080

function apiProxy(apiPort: number) {
  return {
    '/api': {
      target: `http://127.0.0.1:${apiPort}`,
      rewrite: (path: string) => path.replace(/^\/api/, ''),
    },
  }
}

/**
 * The preview runs on a port of its own, which the API refuses as a foreign
 * origin. Requests of its own pages pass as the web origin; others stay as
 * they are and are refused.
 */
function previewProxy(apiPort: number, webOrigin: string) {
  const configure: ProxyOptions['configure'] = (proxy) => {
    proxy.on('proxyReq', (toApi, request) => {
      if (request.headers.origin === `http://${request.headers.host}`) {
        toApi.setHeader('origin', webOrigin)
      }
    })
  }
  return { '/api': { ...apiProxy(apiPort)['/api'], configure } }
}

function devHosts(origin: string): string[] {
  const hosts = new Set(['localhost', '127.0.0.1'])
  try {
    hosts.add(new URL(origin).hostname)
  } catch {
    // WEB_ORIGIN is optional while the config is loading.
  }
  return [...hosts]
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '../..', '')
  const webPort = Number(env.WEB_PORT || defaultWebPort)
  const apiPort = Number(env.API_PORT || defaultApiPort)
  const webOrigin = env.WEB_ORIGIN || `http://127.0.0.1:${defaultWebPort}`

  return {
    plugins: [
      joinPreviewPlugin(apiPort),
      react(),
      tailwindcss(),
      appFilesPlugin(),
    ],
    build: {
      modulePreload: {
        resolveDependencies(_filename, deps) {
          return deps.filter(
            (dep) =>
              !dep.includes('maplibre') &&
              !/MapView|TripMap|ImportDialog/.test(dep),
          )
        },
      },
    },
    optimizeDeps: {
      exclude: ['maplibre-gl'],
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      host: '127.0.0.1',
      allowedHosts: devHosts(webOrigin),
      port: webPort,
      strictPort: true,
      proxy: apiProxy(apiPort),
    },
    preview: {
      host: '127.0.0.1',
      proxy: previewProxy(apiPort, webOrigin),
    },
  }
})
