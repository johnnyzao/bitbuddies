import { defineConfig } from 'vite';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHandler } from './tools/static';
import { buildCircuitScript, writeCircuitScene } from '../scripts/build-circuit-scene.mjs';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const circuitView = r('./src/ui/circuit-view.ts');
const api = `http://127.0.0.1:${process.env.BITBUDDIES_PORT ?? 4747}`;
const brandFonts = r('../identity/assets/brand/fonts');
const brandAssets = r('../identity/assets/brand/bitbuddies');
const resolvePackage = createRequire(import.meta.url).resolve;
const vitePackage = resolvePackage('vite/package.json');
const resolveViteDependency = createRequire(vitePackage).resolve;
const bundledPackages = [
  ['@fontsource/pixelify-sans', 'pixelify-sans-fontsource-OFL.txt'],
  ['@xterm/xterm', 'xterm-MIT.txt'],
  ['@xterm/addon-fit', 'xterm-addon-fit-MIT.txt'],
] as const;

export default defineConfig({
  root: r('./'),
  appType: 'mpa',
  plugins: [{
    name: 'standalone-circuit-view',
    apply: 'build',
    enforce: 'pre',
    async load(id) {
      if (id.replaceAll('\\', '/') !== circuitView.replaceAll('\\', '/')) return;
      // The street also ships independently. Sharing a Vite chunk with the host
      // would make a retained street load the office from its previous release.
      const { code, modules } = await buildCircuitScript(circuitView, { format: 'es' });
      for (const source of modules) this.addWatchFile(r('../' + source.split('?')[0]));
      return code;
    },
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk' || chunk.facadeModuleId?.replaceAll('\\', '/') !== circuitView.replaceAll('\\', '/')) continue;
        if (chunk.imports.length || chunk.dynamicImports.length) this.error('The Circuit view must be self-contained.');
      }
    },
  }, {
    name: 'bitbuddies-identity',
    // The static demo must not offer to install the host's root-scoped web app.
    transformIndexHtml(html, context) {
      if (context.bundle && this.environment.config.base.endsWith('/demo/')) {
        return html.replace(/\s*<link rel="manifest"[^>]*>/, '');
      }
    },
    resolveId(id) {
      if (id.startsWith('/identity/') && /\.m?js(?:\?|$)/.test(id)) return { id, external: true };
    },
    configureServer(server) {
      const serve = createStaticHandler(r('../identity'));
      server.middlewares.use('/assets/brand/bitbuddies', (req, res) => {
        const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
        serve(req, res, `/assets/brand/bitbuddies${pathname}`);
      });
      server.middlewares.use('/identity', (req, res) => {
        const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
        if (pathname === '/escritorio/mundo' || pathname.startsWith('/escritorio/mundo/')) {
          res.statusCode = 404;
          return res.end();
        }
        serve(req, res, pathname);
      });
      const serveCircuit = createStaticHandler(r('../circuit/scene'));
      server.middlewares.use('/circuit', (req, res) => {
        serveCircuit(req, res, new URL(req.url ?? '/', 'http://localhost').pathname);
      });
    },
    async writeBundle({ dir }) {
      const output = dir ?? r('./dist');
      // Vite emits the imported fonts under bundle/. Keep their licenses in the distribution.
      for (const license of ['jersey15-OFL.txt', 'pixelifysans-OFL.txt']) {
        cpSync(join(brandFonts, license), join(output, 'assets/brand/fonts', license));
      }
      const noticePath = join(output, 'THIRD-PARTY-NOTICES');
      mkdirSync(noticePath, { recursive: true });
      for (const [dependency, notice] of bundledPackages) {
        const directory = dirname(resolvePackage(dependency + '/package.json'));
        cpSync(join(directory, 'LICENSE'), join(noticePath, notice));
      }
      // These small runtime modules are emitted separately from the build tools.
      const viteNotice = readFileSync(join(dirname(vitePackage), 'LICENSE.md'), 'utf8');
      const coreBoundary = viteNotice.indexOf('# Licenses of bundled dependencies');
      if (coreBoundary < 0) throw new Error('Review the Vite license before packaging its runtime helpers');
      writeFileSync(join(noticePath, 'vite-runtime-MIT.txt'), viteNotice.slice(0, coreBoundary).trimEnd() + '\n');
      const rolldown = dirname(resolveViteDependency('rolldown/package.json'));
      cpSync(join(rolldown, 'LICENSE'), join(noticePath, 'rolldown-runtime-MIT.txt'));
      cpSync(brandAssets, join(output, 'assets/brand/bitbuddies'), {
        recursive: true,
        filter: source => !source.endsWith('.py'),
      });
      cpSync(r('../circuit/scene'), join(output, 'circuit'), {
        recursive: true,
        filter: source => !source.endsWith('.ts'),
      });
      await writeCircuitScene(join(output, 'circuit'));
    },
  }],
  // The browser loads the active language dictionary in src/main.ts.
  resolve: { alias: [{ find: /^\.\/locales\/all$/, replacement: r('../shared/locales/none.ts') }] },
  publicDir: r('./public'),
  build: {
    outDir: r('./dist'),
    emptyOutDir: true,
    // Files generated with hash go to /bundle/ (immutable cache on server); /assets/ is only
    // for public files (fixed names, revalidated to each access).
    assetsDir: 'bundle',
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: r('./index.html') } },
  },
  server: {
    host: '127.0.0.1',
    port: Number(process.env.VITE_PORT ?? 5173),
    proxy: {
      '/api': {
        target: api,
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', (request, incoming) => {
            if (incoming.headers.host && incoming.headers.origin === `http://${incoming.headers.host}`) {
              request.setHeader('origin', api);
            }
          });
        },
      },
    },
  },
});
