import react from '@vitejs/plugin-react'
import { cp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  clearScreen: false,
  build: {
    copyPublicDir: false,
  },
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [
    react(),
    {
      name: 'copy-public-assets',
      apply: 'build',
      async writeBundle(options) {
        const localIcons = resolve('public/local-aws-icons')
        const localAzure = resolve('public/local-azure-icons')
        const localBrands = resolve('public/local-brand-icons')
        const localDevicon = resolve('public/local-devicon-icons')
        const archive = resolve('public/Archive.zip')
        await cp('public', options.dir ?? 'dist', {
          recursive: true,
          filter: (source) =>
            resolve(source) !== archive &&
            (process.env.ITKDRAW_INCLUDE_LOCAL_AWS === '1' || resolve(source) !== localIcons) &&
            (process.env.ITKDRAW_INCLUDE_LOCAL_AZURE === '1' || resolve(source) !== localAzure) &&
            (process.env.ITKDRAW_INCLUDE_LOCAL_BRAND_ICONS === '1' || resolve(source) !== localBrands) &&
            (process.env.ITKDRAW_INCLUDE_LOCAL_DEVICON === '1' || resolve(source) !== localDevicon),
        })
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
})
