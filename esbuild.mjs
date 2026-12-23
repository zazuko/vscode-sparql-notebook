import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const watch = process.argv.includes('--watch');
const production = process.argv.includes('--production') || !watch;

const webviewNodeModules = path.resolve('src/webview/endpoint/endpoint-view/node_modules');
const ngcBin = path.join(webviewNodeModules, '.bin', process.platform === 'win32' ? 'ngc.cmd' : 'ngc');
const rendererNgcOutDir = path.resolve('out/renderer-ngc');

/**
 * Compiles src/renderer with Angular's AOT compiler (ngc) into out/renderer-ngc
 * before esbuild bundles it.
 */
function compileRendererWithNgc() {
  execFileSync(
    ngcBin,
    ['-p', 'src/renderer/tsconfig.json', '--noEmit', 'false', '--outDir', rendererNgcOutDir],
    { stdio: 'inherit' }
  );
  // Copy CSS files alongside the compiled JS so esbuild resolves relative CSS imports
  const copyCssRecursive = (srcDir, destDir) => {
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(destPath, { recursive: true });
        copyCssRecursive(srcPath, destPath);
      } else if (entry.isFile() && entry.name.endsWith('.css')) {
        fs.mkdirSync(destDir, { recursive: true });
        fs.copyFileSync(srcPath, destPath);
      }
    }
  };
  copyCssRecursive(path.resolve('src/renderer'), rendererNgcOutDir);
}

/**
 * Runs Angular's partial-Ivy linker on @angular/*.mjs files from node_modules.
 * @type {esbuild.Plugin}
 */
const angularLinkerPlugin = {
  name: 'angular-linker',
  setup(build) {
    const babel = require(require.resolve('@babel/core', { paths: [webviewNodeModules] }));
    const { createEs2015LinkerPlugin } = require(
      require.resolve('@angular/compiler-cli/linker/babel', { paths: [webviewNodeModules] })
    );
    const { NodeJSFileSystem } = require(
      require.resolve('@angular/compiler-cli', { paths: [webviewNodeModules] })
    );
    const linkerPlugin = createEs2015LinkerPlugin({
      fileSystem: new NodeJSFileSystem(),
    });

    build.onLoad({ filter: /node_modules[\\/]@angular[\\/].*\.mjs$/ }, async (args) => {
      const code = await fs.promises.readFile(args.path, 'utf8');
      const result = await babel.transformAsync(code, {
        filename: args.path,
        plugins: [linkerPlugin],
        configFile: false,
        babelrc: false,
        browserslistConfigFile: false,
        compact: false,
        sourceMaps: false,
      });
      return {
        contents: result?.code ?? code,
        loader: 'js',
      };
    });
  },
};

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
  entryPoints: [path.join(rendererNgcOutDir, 'sparql-result-json.js')],
  bundle: true,
  format: 'esm',
  minify: production,
  sourcemap: true,
  platform: 'browser',
  nodePaths: [webviewNodeModules],
  outfile: 'out/renderer/sparql-result-json.js',
  logLevel: 'info',
  plugins: watch ? [angularLinkerPlugin, watchLogPlugin] : [angularLinkerPlugin],
};

async function main() {
  compileRendererWithNgc();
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
