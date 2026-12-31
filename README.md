<div align="center">
  <img src="https://raw.githubusercontent.com/ybniaobu/dsh-3d-viewer/main/assets/icon-180.png" alt="3D Viewer icon" width="96" height="96">
  <h1 align="center">3D Viewer</h1>
</div>

English | [中文](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/README.zh.md)

[![GitHub](https://img.shields.io/badge/GitHub-ybniaobu-181717?logo=github&logoColor=white&style=flat-square)](https://github.com/ybniaobu/dsh-3d-viewer) [![npm](https://img.shields.io/badge/npm-dsh--3d--viewer-CB3837?logo=npm&logoColor=white&style=flat-square)](https://www.npmjs.com/package/dsh-3d-viewer?activeTab=readme)

Preview 3D models and textures from the session workspace in DSH's right sidebar. Orbit, zoom, switch camera views, materials and environments, and play embedded animations. Supported formats include FBX, OBJ, glTF/GLB, DAE, and STL models, plus PNG, JPEG, WebP, BMP, TGA, DDS, EXR, HDR, and TIFF textures.

![3D Viewer preview](https://raw.githubusercontent.com/ybniaobu/dsh-3d-viewer/main/assets/preview.gif)

The character and animation in the preview GIF are **CATWALK WALKING ON X BOT** from [Mixamo](https://www.mixamo.com/).

## Installation

The plugin is distributed as the npm package `dsh-3d-viewer`.

### Install from npm (recommended)

1. Open DSH Desktop and choose **Plugins** in the sidebar.
2. Click **Add plugin** → **Install a third-party plugin**.
3. Enter `dsh-3d-viewer` (or `dsh-3d-viewer@0.4.0` to pin a version).
4. Set **Registry** to the official npm registry (npmmirror also works in mainland China).
5. Click **Install**, then confirm **3D Viewer** is **On** under **Installed plugins**.

### Install from a local directory (optional)

1. Unpack the plugin directory anywhere.
2. Open DSH Desktop and choose **Plugins** in the sidebar.
3. Click **Add plugin** → **Install a third-party plugin**.
4. Enter the directory's absolute path (for example `F:\plugins\dsh-3d-viewer`) and click **Install**.
5. Confirm **3D Viewer** is **On** under **Installed plugins**.

Plugins run inside the DSH process. Install only trusted sources.

### Requirements

- DSH Desktop 0.4.0-rc.1 or any later 0.4.x release.
- WebGL 2.
- The model or texture must be in the session workspace.

## Usage

Open the right sidebar, choose **Files** (`Cmd + P` on macOS or `Ctrl + P` on Windows/Linux), and click a supported file.

**Model previews:** drag to orbit, scroll to zoom, and right-drag to pan. The toolbar resets the view, starts auto-rotation, and toggles the grid and wireframe. Click an orientation axis (or focus it and press Enter/Space) to change the camera view. The gizmo is click-only and does not rotate by dragging. Material and environment pickers are in the top-right controls. When the model has animation clips, the animation bar appears above the bottom hint: use play/pause, pick a clip by name, drag the progress slider to seek, and choose a playback speed from `0.5×` to `2×`. Switching clips resets to that clip's first frame while preserving the current play/pause state.

**Texture previews:** scroll to zoom around the current browsing-area center, and drag to pan when zoomed. Use Fit or double-click to reset. Flip Y handles bottom-up sources. The badge shows dimensions, bit depth, and zoom.

Large files and the first environment switch may take a few seconds. If no preview appears, refresh the page and then restart DSH.

## Supported formats

### Model previews

| Format | Support |
| --- | --- |
| **FBX** | Meshes, hierarchy, materials, embedded textures, animations, node data |
| **OBJ** | Polygons, groups, normals, UVs, vertex colors, lines/points, MTL, common textures |
| **glTF / GLB** | Animations, skinning, embedded resources, external `.bin` files and textures, Draco and Meshopt compression |
| **DAE** | COLLADA meshes, materials, external textures, and animations |
| **STL** | ASCII and binary, neutral PBR material, binary vertex colors |

- Embedded lights, cameras, and audio are ignored.
- External textures are read from the workspace.
- Missing FBX external textures fall back to white placeholders.
- OBJ missing MTL uses default materials. Missing textures use white placeholders.
- glTF/GLB external `.bin` files and textures must exist in the workspace. Missing resources can prevent loading.
- glTF KTX2 textures are not supported.
- KTX2, PVR, and other formats without a bundled decoder are not supported.
- MTL `map_Ks` / `map_Ns` are not fully mapped to PBR.

### Texture previews

| Format | Decoded data | Preview |
| --- | --- | --- |
| **PNG** | 8-bit RGBA | Direct pixels, alpha preserved |
| **JPG / JPEG** | 8-bit RGBA | Direct pixels, alpha preserved |
| **WebP** | 8-bit RGBA | Direct pixels, alpha preserved |
| **BMP** | 8-bit RGBA | Direct pixels, alpha preserved |
| **TGA** | 8-bit RGBA | Direct pixels, alpha preserved |
| **DDS** | BC1–BC5/BC7 as 8-bit RGBA; BC6H as half-float HDR; uncompressed RGB/RGBA | Direct pixels for LDR; HDR tone-mapped to SDR |
| **EXR** | 16-bit half or 32-bit float, 1–4 channels | Tone-mapped to SDR |
| **HDR** | Radiance RGBE, 16-bit half by default | Tone-mapped to SDR |
| **TIFF** | Baseline 1–32-bit unsigned or 16/32-bit IEEE floating-point samples as 8-bit RGBA; grayscale, RGB/RGBA, palette, or CMYK | Integers displayed directly; linear floats converted to sRGB; HDR floats tone-mapped; alpha preserved |

- EXR and HDR use exposure 1 and Reinhard tone mapping before sRGB output.
- EXR and HDR previews use a WebGL2 tone-mapping pass when available, with a half-float CPU fallback.
- DDS supports BC1–BC5 (DXT1/DXT3/DXT5, ATI1/ATI2), BC6H HDR (UF16/SF16), BC7, and uncompressed RGB/RGBA; BC4 is expanded to grayscale and BC5 reconstructs the normal-map blue channel. BC6H has no alpha channel. Cubemaps and signed BC4/BC5 variants are not supported.
- TIFF supports little- and big-endian baseline files with strips or tiles, chunky or planar samples, 1/2/4/8/16/32-bit unsigned integers or 16/32-bit IEEE floating-point samples, grayscale (with optional alpha), RGB/RGBA, palette, and CMYK, uncompressed, LZW, Deflate, or PackBits compression, predictor 2 for integers or predictor 3 for floating point, and orientations 1–8. Floating-point samples are treated as linear light: RGB is converted from linear to sRGB for preview, alpha remains linear, and values are clamped to 0–1. Floating-point images whose linear RGB exceeds 1 are treated as HDR and Reinhard tone-mapped before the sRGB transfer function. BigTIFF, JPEG/CCITT compression, signed integers, and 64-bit floating-point samples are not supported.

## Development

### Code structure

| Area | Main files |
| --- | --- |
| Host and package | `config/index.js`, `config/plugin-options.js`, `config/cordis.patch.yml`, `locale/*.json`, `package.json` |
| Core | `src/core/`: byte helpers, formats, limits, texture headers, model statistics, cache cleanup, workers |
| Client registration | `src/client.js`, `src/client/document-bytes.js`, `src/core/formats.js`, `src/core/texture-formats.js` |
| Lazy runtime | `src/runtime.js`, `src/texture-runtime.js`, `src/ui/lazy.js`, `src/ui/lazy-viewer.js`, `src/ui/hooks.js`, `src/core/chunk-require.js` |
| Lazy UI chunks | `client.ui.model.js`, `client.ui.styles.js`, `client.ui.texture.js`, `client.ui.settings.js` |
| UI | `src/ui/`: chrome, axis gizmo, controls, preferences, `ui/model/` and `ui/texture/` for the two viewers |
| Scene | `src/scene/`: renderer, camera, materials, environment, grid, post-processing |
| Loaders | `src/loaders/`: model dispatch, `workspace/` reads and texture loading, `formats/` loaders |
| Vendored code | `src/vendor/`: modified FBX loader |
| Build and tests | `scripts/build.mjs`, `tests/run.mjs`, `tests/**/*.mjs` |

`src/client.js` is the lightweight entry that registers document previews and reads document bytes. Model and texture slot bodies share the lazy wrapper in `src/ui/lazy-viewer.js`. The model viewer UI loads from `client.ui.model.js`, while `src/runtime.js` owns the full Three.js scene runtime, scene setup, and lazy dispatch of format loaders. `src/texture-runtime.js` is a smaller texture-only runtime with the decoders and WebGL preview pass. It is used for standalone TGA, EXR, and HDR texture previews, so these previews do not download the 3D scene runtime. Format loaders, styles, and the texture viewer are split into separate package-local lazy chunks.

### Test and build

Requires Node.js 24.22.3+ (24.x) or 26.13.1+.

```sh
npm ci
npm test
npm run build
```

Each test file runs in its own process. `npm run build` cleans and rebuilds `dist/`, writes build metadata and a size report under `.build/`, and enforces raw and gzip chunk budgets. Commit the rebuilt `dist/` with source and version changes. CI uses Node.js 24.22.3 and rejects stale bundles. React 19 comes from DSH at runtime. The local React dependency is only for tests and build resolution.

## License

MIT, see [LICENSE](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/THIRD_PARTY_NOTICES.md), including Three.js (MIT) and Poly Haven HDRIs (CC0). React is provided by DSH.
