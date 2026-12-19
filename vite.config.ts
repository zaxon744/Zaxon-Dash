import tailwindcss from '@tailwindcss/vite';
import legacy from '@vitejs/plugin-legacy';
import react from '@vitejs/plugin-react';
import postcssCascadeLayers from '@csstools/postcss-cascade-layers';
import postcssColorMixFunction from '@csstools/postcss-color-mix-function';
import postcssOklabFunction from '@csstools/postcss-oklab-function';
import fs from 'fs';
import path from 'path';
import postcss from 'postcss';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    build: {
      minify: 'terser' as const,
      terserOptions: {
        safari10: true,
        ecma: 2015 as const,
        format: {
          comments: false,
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      legacy({
        targets: ['ie >= 11', 'iOS >= 9', 'Safari >= 9'],
        renderLegacyChunks: true,
        modernPolyfills: true,
      }),
      // Post-process emitted Tailwind v4 CSS so older iPad Safari (iOS 10-14)
      // receives flattened @layer rules plus rgb/rgba fallbacks for oklch & color-mix.
      {
        name: 'legacy-css-compat',
        apply: 'build',
        async closeBundle(error?: Error): Promise<void> {
          if (error) return;
          const assetsDir = path.resolve(__dirname, 'dist/assets');
          if (!fs.existsSync(assetsDir)) return;
          const processor = postcss([
            postcssColorMixFunction({ preserve: true }),
            postcssOklabFunction({ preserve: true }),
            postcssCascadeLayers(),
          ]);
          const cssFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.css'));
          for (const file of cssFiles) {
            const fullPath = path.join(assetsDir, file);
            const raw = fs.readFileSync(fullPath, 'utf8');
            const result = await processor.process(raw, { from: fullPath, to: fullPath });
            fs.writeFileSync(fullPath, result.css, 'utf8');
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
