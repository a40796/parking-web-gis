import { defineConfig } from '#q-app/wrappers';

export default defineConfig(() => {
  return {
    boot: ['api'],
    css: ['app.scss'],
    extras: [
      'roboto-font',
      'material-icons',
    ],
    build: {
      target: {
        browser: ['es2022', 'firefox115', 'chrome115', 'safari14'],
        node: 'node20',
      },
      typescript: {
        strict: true,
        vueShim: true,
      },
      vueRouterMode: 'hash',
      vitePlugins: [],
    },
    devServer: {
      open: false,
      port: 9000,
      proxy: {
        '/api': {
          target: 'http://localhost:3001',
          changeOrigin: true,
        },
      },
    },
    framework: {
      config: {
        brand: {
          primary: '#0f766e',
          secondary: '#0284c7',
          accent: '#6366f1',
          dark: '#0f172a',
          positive: '#10b981',
          negative: '#ef4444',
          info: '#0ea5e9',
          warning: '#f59e0b',
        },
      },
      plugins: ['Notify', 'Dialog', 'Loading'],
    },
    animations: [],
    pwa: {
      workboxMode: 'GenerateSW',
      injectPwaMetaTags: true,
      swFilename: 'sw.js',
      manifestFilename: 'manifest.json',
      useCredentialsForManifestTag: false,
    },
  };
});
