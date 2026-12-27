<div align="center">
  <img src="https://raw.githubusercontent.com/ybniaobu/dsh-3d-viewer/main/assets/icon-180.png" alt="3D Viewer icon" width="96" height="96">
  <h1 align="center">3D Viewer</h1>
</div>

English | [中文](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/README.zh.md)

[![GitHub](https://img.shields.io/badge/GitHub-ybniaobu-181717?logo=github&logoColor=white&style=flat-square)](https://github.com/ybniaobu/dsh-3d-viewer) [![npm](https://img.shields.io/badge/npm-dsh--3d--viewer-CB3837?logo=npm&logoColor=white&style=flat-square)](https://www.npmjs.com/package/dsh-3d-viewer?activeTab=readme)

Preview 3D models and textures from the session workspace in DSH's right sidebar. Orbit, zoom, switch camera views, materials and environments, and play embedded animations. Supported formats include FBX, OBJ, glTF, GLB, DAE, and STL models, plus PNG, JPEG, TGA, EXR, and HDR textures.

![3D Viewer preview](https://raw.githubusercontent.com/ybniaobu/dsh-3d-viewer/main/assets/preview.gif)

The character and animation in the preview GIF are **CATWALK WALKING ON X BOT** from [Mixamo](https://www.mixamo.com/).

## Installation

The plugin is distributed as the npm package `dsh-3d-viewer`.

### Install from npm (recommended)

1. Open DSH Desktop and choose **Plugins** in the sidebar.
2. Click **Add plugin** → **Install a third-party plugin**.
3. Enter `dsh-3d-viewer` (or `dsh-3d-viewer@0.3.2` to pin a version).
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

Large files and the first environment switch may take a few seconds. Large FBX files yield while they parse, so closing the preview cancels the load immediately. If no preview appears, refresh the page and then restart DSH.

### Plugin settings

Open **Plugins** → **3D Viewer** → **Settings** to configure:

- **Rendering quality** — Auto (device-based), High, Balanced, Low, or Advanced (custom). Advanced starts from the device-detected profile and exposes **MSAA** (Auto, Off, 2×, 4×, 8×), **Shadow** (Auto, Off, 512–4096), and the post-processing controls below; SSAO opens at the device profile's Low, Medium, or High level. Auto MSAA and shadow follow the detected device profile. MSAA and shadow changes apply the next time a model preview opens. The plugin controls render resolution, including the maximum pixel ratio, from the quality profile and device.
- **Post-processing (inside Advanced rendering quality)** — **tone mapping** (ACES, Neutral, AgX, or Reinhard), **exposure** (0.5–2.0), and **SSAO** (Auto, Off, Low, Medium, or High). SSAO follows the device profile (Auto resolves to Low, Medium, or High); its sample count and the radius of its two-pass separable depth-aware blur increase with the level. Changes apply immediately to open model previews. Other rendering-quality modes use the built-in post-processing values. The ground grid and shadow plane bypass post-processing and keep their original appearance.
- **Memory budget** — Auto (device-based), Low, Balanced, High, or Advanced (custom). Auto selects the Low, Balanced, or High tier from the device. Advanced exposes **texture memory budget** (Auto, 512 MB–4 GB), **texture resolution limit** (Auto, Original, 8K, 4K, 2K, or 1K), **texture preview cache** (Auto, Off, 64, 128, 256, or 512 MB), **model file size limit** (Auto, 512 MB, 1 GB, or 2 GB), **model file read cache** (Auto, Off, 32, 64, or 128 MB), and **texture decode concurrency** (Auto, 1, 2, 3, or 4). Every Auto option resolves from the device profile.
- **Appearance theme** — Follow DSH, Light, or Dark for model and texture previews. Open previews update immediately.
- **Remember material and environment** — when on, new model previews reuse the last selected material and environment. When off, each preview starts with the original material and Nature environment, and changes in one preview are not saved for the next.
- **Restore defaults** — A single Restore device defaults button in Advanced rendering quality resets MSAA, shadow, tone mapping, exposure, and SSAO together; the button at the bottom restores every setting.

## Supported formats

### Model previews

| Format | Support |
| --- | --- |
| **FBX** | Meshes, hierarchy, materials, embedded textures, animations, node data |
| **OBJ** | Polygons, groups, normals, UVs, vertex colors, lines/points, MTL, common textures |
| **glTF / GLB** | Animations, skinning, embedded resources, external `.bin` files and textures |
| **DAE** | COLLADA meshes, materials, external textures, and animations |
| **STL** | ASCII and binary, neutral PBR material, binary vertex colors |

- Embedded lights, cameras, and audio are ignored.
- External textures are read from the workspace.
- Missing FBX external textures fall back to white placeholders.
- OBJ missing MTL uses default materials. Missing textures use white placeholders.
- glTF/GLB external `.bin` files and textures must exist in the workspace. Missing resources can prevent loading.
- glTF Draco, Meshopt, and KTX2 extensions are not supported.
- DDS, KTX2, PVR, and other formats without a bundled decoder are not supported.
- MTL `map_Ks` / `map_Ns` are not fully mapped to PBR.

### Texture previews

| Format | Decoded data | Preview |
| --- | --- | --- |
| **PNG** | 8-bit RGBA | Direct pixels, alpha preserved |
| **JPG / JPEG** | 8-bit RGBA | Direct pixels, alpha preserved |
| **TGA** | 8-bit RGBA | Direct pixels, alpha preserved |
| **EXR** | 16-bit half or 32-bit float, 1–4 channels | Tone-mapped to SDR |
| **HDR** | Radiance RGBE, 16-bit half by default | Tone-mapped to SDR |

- EXR and HDR use exposure 1 and Reinhard tone mapping before sRGB output.
- EXR and HDR previews use a WebGL2 tone-mapping pass when available, with a half-float CPU fallback.
- Preview images are cached by resource address, file version, and format. The cache keeps at most four entries. Its byte budget is configured under Memory budget; Auto uses 64 MiB on low-memory devices, 128 MiB on balanced devices, and 256 MiB on high-end devices.

## Development

### Code structure

| Area | Main files |
| --- | --- |
| Host and package | `config/index.js`, `config/plugin-options.js`, `config/cordis.patch.yml`, `locale/*.json`, `package.json` |
| Core | `src/core/`: byte helpers, formats, limits, texture headers, model statistics, cache cleanup, workers |
| Client registration | `src/client.js`, `src/client/document-bytes.js`, `src/core/formats.js`, `src/core/texture-formats.js` |
| Lazy runtime | `src/runtime.js`, `src/texture-runtime.js`, `src/ui/lazy.js`, `src/ui/lazy-viewer.js`, `src/ui/hooks.js`, `src/core/chunk-require.js` |
| Lazy UI chunks | `client.ui.model.js`, `client.ui.styles.js`, `client.ui.texture.js`, `client.locales.*.js` |
| UI | `src/ui/`: chrome, axis gizmo, controls, preferences, `ui/model/` and `ui/texture/` for the two viewers |
| Scene | `src/scene/`: renderer, camera, materials, environment, grid, post-processing |
| Loaders | `src/loaders/`: model dispatch, `workspace/` reads and texture loading, `formats/` loaders |
| Vendored code | `src/vendor/`: modified FBX loader |
| Build and tests | `scripts/build.mjs`, `tests/run.mjs`, `tests/**/*.mjs` |

`locale/*.json` is the single localization source: every file contains Host `meta` and runtime `messages`. The build generates the English and Chinese entry dictionaries and six lazy locale chunks from these JSON files. `src/client.js` is the lightweight entry that registers document previews and reads document bytes. Model and texture slot bodies share the lazy wrapper in `src/ui/lazy-viewer.js`; the model viewer UI loads from `client.ui.model.js`, while `src/runtime.js` owns the full Three.js scene runtime, scene setup, and lazy dispatch of format loaders. `src/texture-runtime.js` is a smaller texture-only runtime with the decoders and WebGL preview pass, used by standalone TGA, EXR, and HDR previews so they do not download the 3D scene runtime. Format loaders, styles, non-baseline locales, and the texture viewer are separate package-local lazy chunks. The entry keeps only the English and Chinese dictionaries as DSH fallbacks.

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
