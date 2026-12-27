import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import esbuild from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const bundlePath = resolve(root, '.build/client.bundle.cjs');
const distDir = resolve(root, 'dist');

await mkdir(dirname(bundlePath), { recursive: true });
await rm(distDir, { recursive: true, force: true });
await mkdir(distDir, { recursive: true });
const metafiles = {};

// Use the JS API rather than node_modules/esbuild/bin/esbuild: that path is a
// JS shim on Windows but the native binary on Linux, so spawning it with node
// fails in CI. The API resolves the platform binary itself.
metafiles.entry = (await esbuild.build({
  absWorkingDir: root,
  entryPoints: [resolve(root, 'src/client.js')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome120', 'edge120'],
  external: ['react'],
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
  define: {
    // The HDRI route URL carries this, so an upgrade never reuses a cached file.
    __DSH3D_VIEWER_VERSION__: JSON.stringify(pkg.version),
  },
  outfile: bundlePath,
  metafile: true,
})).metafile;

const code = (await readFile(bundlePath, 'utf8')).trimEnd();
const wrapped = `/*! dsh-3d-viewer | UI entry bundle. The Three.js/scene/texture runtime and format loaders are package-local lazy chunks. HDRIs ship as files and are served by the host route in index.js. See THIRD_PARTY_NOTICES.md for third-party licenses. */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  factory(require) {
    globalThis.__DSH3DV_REQUIRE__ = require;
    var module = { exports: {} };
    var exports = module.exports;
${code}
    return module.exports;
  },
});
`;

await writeFile(resolve(distDir, 'client.js'), wrapped);
console.log(`Built dist/client.js (${Buffer.byteLength(wrapped)} bytes) for ${pkg.name}.`);

// The heavy 3D/texture runtime is loaded only when a preview opens. It owns
// Three and installs the bridge consumed by the lazy format chunks.
const runtimeBundle = resolve(root, '.build/runtime.cjs');
metafiles.runtime = (await esbuild.build({
  absWorkingDir: root,
  entryPoints: [resolve(root, 'src/runtime.js')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome120', 'edge120'],
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
  define: {
    __DSH3D_VIEWER_VERSION__: JSON.stringify(pkg.version),
  },
  outfile: runtimeBundle,
  metafile: true,
})).metafile;
const runtimeCode = (await readFile(runtimeBundle, 'utf8')).trimEnd();
const runtimeName = 'client.runtime.js';
const runtimeWrapped = `/*! dsh-3d-viewer runtime chunk | bundles Three.js, scene, and texture preview support (MIT). See THIRD_PARTY_NOTICES.md. */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  chunk: ${JSON.stringify(runtimeName)},
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
${runtimeCode}
    return module.exports;
  },
});
`;
await writeFile(resolve(distDir, runtimeName), runtimeWrapped);
console.log(`Built dist/${runtimeName} (${Buffer.byteLength(runtimeWrapped)} bytes) for ${pkg.name}.`);

// Standalone TGA/EXR/HDR previews need decoders and the small WebGL texture
// preview pass, but not the 3D scene runtime. Keep this a separate small
// chunk so opening a texture never downloads the full model renderer.
const textureRuntimeBundle = resolve(root, '.build/texture-runtime.cjs');
metafiles.textureRuntime = (await esbuild.build({
  absWorkingDir: root,
  entryPoints: [resolve(root, 'src/texture-runtime.js')],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome120', 'edge120'],
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
  metafile: true,
  outfile: textureRuntimeBundle,
})).metafile;
const textureRuntimeCode = (await readFile(textureRuntimeBundle, 'utf8')).trimEnd();
const textureRuntimeName = 'client.texture-runtime.js';
const textureRuntimeWrapped = `/*! dsh-3d-viewer texture runtime chunk | bundles texture decoders and the WebGL preview pass. See THIRD_PARTY_NOTICES.md. */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  chunk: ${JSON.stringify(textureRuntimeName)},
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
${textureRuntimeCode}
    return module.exports;
  },
});
`;
await writeFile(resolve(distDir, textureRuntimeName), textureRuntimeWrapped);
console.log(`Built dist/${textureRuntimeName} (${Buffer.byteLength(textureRuntimeWrapped)} bytes) for ${pkg.name}.`);

// Format loaders are package-local chunks. They are self-contained CJS and
// receive the entry bundle's Three instance through a tiny require shim, so a
// format is only downloaded when it is first opened.
const CHUNK_ENTRIES = Object.freeze({
  'formats.fbx': 'src/loaders/formats/fbx.js',
  'formats.obj': 'src/loaders/formats/obj.js',
  'formats.gltf': 'src/loaders/formats/gltf.js',
  'formats.stl': 'src/loaders/formats/stl.js',
  'formats.dae': 'src/loaders/formats/dae.js',
  'textures.tga': 'src/loaders/chunks/tex-tga.js',
  'textures.exr': 'src/loaders/chunks/tex-exr.js',
  'textures.hdr': 'src/loaders/chunks/tex-hdr.js',
});
for (const [name, entry] of Object.entries(CHUNK_ENTRIES)) {
  const chunkBundle = resolve(root, `.build/chunk-${name}.cjs`);
  const chunkResult = await esbuild.build({
    absWorkingDir: root,
    entryPoints: [resolve(root, entry)],
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: ['chrome120', 'edge120'],
    // Externalise only the bare package. esbuild's string `external` also
    // matches subpaths, which would leave `three/addons/*` as a require that a
    // chunk cannot resolve.
    plugins: [{
      name: 'three-exact',
      setup(build) {
        build.onResolve({ filter: /^three$/ }, () => ({ path: 'three', external: true }));
      },
    }],
    minify: true,
    legalComments: 'none',
    logLevel: 'warning',
    metafile: true,
    outfile: chunkBundle,
  });
  metafiles[`format:${name}`] = chunkResult.metafile;

  const chunkCode = (await readFile(chunkBundle, 'utf8')).trimEnd();
  const chunkName = `client.${name}.js`;
  const chunkWrapped = `/*! dsh-3d-viewer ${name} loader chunk | bundles Three.js addons (MIT). See THIRD_PARTY_NOTICES.md. */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  chunk: ${JSON.stringify(chunkName)},
  factory(require) {
    var localRequire = (id) => id === 'three' ? globalThis.__DSH3DV_THREE__ : require(id);
    var module = { exports: {} };
    var exports = module.exports;
    (function (require, module, exports) {
${chunkCode}
    })(localRequire, module, module.exports);
    return module.exports;
  },
});
`;
  await writeFile(resolve(distDir, chunkName), chunkWrapped);
  console.log(`Built dist/${chunkName} (${Buffer.byteLength(chunkWrapped)} bytes) for ${pkg.name}.`);
}

// Styles, non-baseline locales, and the texture viewer are UI chunks. They are
// requested only when the viewer starts, the locale is selected, or a texture
// document is opened; the formats above stay independent.
const AUX_CHUNK_ENTRIES = Object.freeze({
  'ui.styles': { entry: 'src/ui/styles.js' },
  'ui.model': { entry: 'src/ui/model/model-viewer.js', external: ['react'] },
  'ui.texture': { entry: 'src/ui/texture/texture-viewer.js', external: ['react'] },
  'ui.settings': { entry: 'src/ui/settings/plugin-settings-page.js', external: ['react'] },
  'locales.de': { entry: 'src/ui/dictionaries/de.js' },
  'locales.es': { entry: 'src/ui/dictionaries/es.js' },
  'locales.fr': { entry: 'src/ui/dictionaries/fr.js' },
  'locales.ja': { entry: 'src/ui/dictionaries/ja.js' },
  'locales.pt': { entry: 'src/ui/dictionaries/pt.js' },
  'locales.ru': { entry: 'src/ui/dictionaries/ru.js' },
});
for (const [name, definition] of Object.entries(AUX_CHUNK_ENTRIES)) {
  const chunkBundle = resolve(root, `.build/chunk-${name}.cjs`);
  const chunkResult = await esbuild.build({
    absWorkingDir: root,
    entryPoints: [resolve(root, definition.entry)],
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    target: ['chrome120', 'edge120'],
    external: definition.external,
    minify: true,
    legalComments: 'none',
    logLevel: 'warning',
    metafile: true,
    outfile: chunkBundle,
  });
  metafiles[`aux:${name}`] = chunkResult.metafile;

  const chunkCode = (await readFile(chunkBundle, 'utf8')).trimEnd();
  const chunkName = `client.${name}.js`;
  const chunkWrapped = `/*! dsh-3d-viewer ${name} UI chunk | ${definition.entry}. See THIRD_PARTY_NOTICES.md. */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  chunk: ${JSON.stringify(chunkName)},
  factory(require) {
    var localRequire = (id) => id === 'three' ? globalThis.__DSH3DV_THREE__ : require(id);
    var module = { exports: {} };
    var exports = module.exports;
    (function (require, module, exports) {
${chunkCode}
    })(localRequire, module, module.exports);
    return module.exports;
  },
});
`;
  await writeFile(resolve(distDir, chunkName), chunkWrapped);
  console.log(`Built dist/${chunkName} (${Buffer.byteLength(chunkWrapped)} bytes) for ${pkg.name}.`);
}

// EXR/HDR/TGA parsing is CPU-heavy for large images. This lazy chunk carries a
// standalone worker bundle; the preview creates a Blob worker from its source
// string and falls back to the main-thread decoders when workers are blocked.
const workerBundle = resolve(root, '.build/tex-worker.iife.js');
metafiles.worker = (await esbuild.build({
  absWorkingDir: root,
  entryPoints: [resolve(root, 'src/loaders/chunks/tex-worker.js')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome120', 'edge120'],
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
  // EXRLoader/HDRLoader/TGALoader only need Three's core classes. Resolving `three` to
  // three.core.js keeps WebGLRenderer and the rest of the browser build out of
  // this worker, cutting the lazy worker by more than half.
  plugins: [{
    name: 'three-core-worker',
    setup(build) {
      build.onResolve({ filter: /^three$/ }, () => ({
        path: resolve(root, 'node_modules/three/build/three.core.js'),
      }));
    },
  }],
  outfile: workerBundle,
  metafile: true,
})).metafile;
const workerCode = (await readFile(workerBundle, 'utf8')).trimEnd();
const workerName = 'client.textures.worker.js';
const workerWrapped = `/*! dsh-3d-viewer EXR/HDR/TGA worker chunk | bundles Three.js addons (MIT). See THIRD_PARTY_NOTICES.md. */
window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  chunk: ${JSON.stringify(workerName)},
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    exports.workerSource = ${JSON.stringify(workerCode)};
    return module.exports;
  },
});
`;
await writeFile(resolve(distDir, workerName), workerWrapped);
console.log(`Built dist/${workerName} (${Buffer.byteLength(workerWrapped)} bytes) for ${pkg.name}.`);
await writeFile(resolve(root, '.build/metafile.json'), JSON.stringify(metafiles));

// Keep the lazy chunk layout from silently regressing. Budgets are intentionally
// generous, but they catch an accidental full-Three runtime or model UI import
// landing in the always-loaded entry.
const SIZE_BUDGETS = Object.freeze({
  'client.js': { raw: 32 * 1024, gzip: 12 * 1024 },
  'client.runtime.js': { raw: 760 * 1024, gzip: 205 * 1024 },
  'client.texture-runtime.js': { raw: 300 * 1024, gzip: 75 * 1024 },
  'client.textures.worker.js': { raw: 160 * 1024, gzip: 50 * 1024 },
  'client.ui.model.js': { raw: 40 * 1024, gzip: 14 * 1024 },
  'client.ui.texture.js': { raw: 36 * 1024, gzip: 14 * 1024 },
  'client.ui.settings.js': { raw: 40 * 1024, gzip: 12 * 1024 },
  'client.ui.styles.js': { raw: 28 * 1024, gzip: 7 * 1024 },
  'client.formats.dae.js': { raw: 96 * 1024, gzip: 28 * 1024 },
  'client.formats.fbx.js': { raw: 84 * 1024, gzip: 28 * 1024 },
  'client.formats.gltf.js': { raw: 76 * 1024, gzip: 24 * 1024 },
  'client.formats.obj.js': { raw: 44 * 1024, gzip: 15 * 1024 },
  'client.formats.stl.js': { raw: 10 * 1024, gzip: 5 * 1024 },
  'client.textures.exr.js': { raw: 48 * 1024, gzip: 16 * 1024 },
  'client.textures.hdr.js': { raw: 10 * 1024, gzip: 5 * 1024 },
  'client.textures.tga.js': { raw: 10 * 1024, gzip: 5 * 1024 },
  'client.locales.de.js': { raw: 8 * 1024, gzip: 4 * 1024 },
  'client.locales.es.js': { raw: 8 * 1024, gzip: 4 * 1024 },
  'client.locales.fr.js': { raw: 8 * 1024, gzip: 4 * 1024 },
  'client.locales.ja.js': { raw: 10 * 1024, gzip: 5 * 1024 },
  'client.locales.pt.js': { raw: 8 * 1024, gzip: 4 * 1024 },
  'client.locales.ru.js': { raw: 18 * 1024, gzip: 6 * 1024 },
});
const TOTAL_SIZE_BUDGET = Object.freeze({
  raw: Math.round(1.65 * 1024 * 1024),
  gzip: 460 * 1024,
});

const files = (await readdir(distDir)).filter((file) => file.endsWith('.js')).sort();
const report = [];
let totalRaw = 0;
let totalGzip = 0;
for (const file of files) {
  const bytes = await readFile(resolve(distDir, file));
  const raw = bytes.byteLength;
  const gzip = gzipSync(bytes, { level: 9 }).byteLength;
  totalRaw += raw;
  totalGzip += gzip;
  report.push({ file, raw, gzip });
  const budget = SIZE_BUDGETS[file];
  if (budget === undefined) {
    throw new Error(`dist/${file} has no size budget; update build.mjs before adding a chunk.`);
  }
  if (raw > budget.raw || gzip > budget.gzip) {
    throw new Error(
      `dist/${file} exceeds its size budget (raw ${raw}/${budget.raw}, gzip ${gzip}/${budget.gzip}).`,
    );
  }
}
if (totalRaw > TOTAL_SIZE_BUDGET.raw || totalGzip > TOTAL_SIZE_BUDGET.gzip) {
  throw new Error(
    `dist exceeds its total size budget (raw ${totalRaw}/${TOTAL_SIZE_BUDGET.raw}, gzip ${totalGzip}/${TOTAL_SIZE_BUDGET.gzip}).`,
  );
}
await writeFile(
  resolve(root, '.build/size-report.json'),
  JSON.stringify({ files: report, raw: totalRaw, gzip: totalGzip }, null, 2),
);
console.log(
  `dist size guard passed: ${files.length} files, ${totalRaw} bytes raw, ${totalGzip} bytes gzip.`,
);
