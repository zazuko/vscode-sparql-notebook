import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';

const watch = process.argv.includes('--watch');
const production = process.argv.includes('--production') || !watch;

/**
 * Copies oxigraph's WASM binary into out/ after each build.
 * @type {esbuild.Plugin}
 */
const copyOxigraphWasmPlugin = {
  name: 'copy-oxigraph-wasm',
  setup(build) {
    build.onEnd((result) => {
      if (result.errors.length > 0) {
        return;
      }
      fs.mkdirSync('out', { recursive: true });
      fs.copyFileSync(
        path.join('node_modules', 'oxigraph', 'node_bg.wasm'),
        path.join('out', 'node_bg.wasm')
      );
    });
  },
};

/**
 * Logs watch lifecycle markers for VS Code background task problem matchers.
 * @type {esbuild.Plugin}
 */
const watchLogPlugin = {
  name: 'watch-log',
  setup(build) {
    build.onStart(() => {
      console.log('[watch] build started');
    });
    build.onEnd((result) => {
      for (const { text, location } of result.errors) {
        console.error(`✘ [ERROR] ${text}`);
        if (location) {
          console.error(`    ${location.file}:${location.line}:${location.column}:`);
        }
      }
      console.log('[watch] build finished');
    });
  },
};

/** @type {esbuild.BuildOptions} */
const extensionConfig = {
  entryPoints: ['src/extension/extension.ts'],
  bundle: true,
  format: 'cjs',
  minify: production,
  sourcemap: true,
  platform: 'node',
  external: ['vscode'],
  outfile: 'out/extension.js',
  logLevel: 'info',
  plugins: watch ? [copyOxigraphWasmPlugin, watchLogPlugin] : [copyOxigraphWasmPlugin],
};

/** @type {esbuild.BuildOptions} */
const rendererConfig = {
  entryPoints: ['src/renderer/sparql-result-json.tsx'],
  bundle: true,
  format: 'esm',
  minify: production,
  sourcemap: true,
  platform: 'browser',
  jsx: 'automatic',
  tsconfig: 'src/renderer/tsconfig.json',
  outfile: 'out/renderer/sparql-result-json.js',
  logLevel: 'info',
  plugins: watch ? [watchLogPlugin] : [],
};

async function main() {
  if (watch) {
    const [extCtx, rendererCtx] = await Promise.all([
      esbuild.context(extensionConfig),
      esbuild.context(rendererConfig),
    ]);
    await Promise.all([extCtx.watch(), rendererCtx.watch()]);
  } else {
    await Promise.all([
      esbuild.build(extensionConfig),
      esbuild.build(rendererConfig),
    ]);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
