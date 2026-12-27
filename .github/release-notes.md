# DSH 3D Viewer 0.4.0

Preview FBX, OBJ, glTF, GLB, DAE, and STL models plus PNG, JPEG, TGA, EXR, and HDR textures directly in DSH's right sidebar.

**Requires DSH Desktop 0.4.0-rc.1 or any later 0.4.x release** (built and tested with React 19).

## What's new in 0.4.0

### Settings and rendering

- Moved tone mapping, exposure, SSAO, and Bloom controls into Advanced rendering quality, then removed the Bloom setting and effect.
- Added device-aware automatic MSAA, shadow, SSAO, and texture memory budget options, with concrete device-resolved SSAO display.
- Unified low, medium, and high memory presets under one shared device-tier configuration.
- Simplified the settings page with one combined Restore device defaults action and consistent group styling.

### Architecture and bundle size

- Made `locale/*.json` the single translation source for Host metadata and runtime messages, then inlined all eight languages into the client entry.
- Removed legacy render-mode fields, obsolete locale keys, dead helpers, and duplicated compatibility paths.
- Reduced the standalone texture runtime by bundling only Three.js core classes.
- Consolidated tests and build helpers; all 53 test files pass.

### Resource safety and loading

- Lowered the root model limit and single-texture limit to 1 GiB.
- Made the aggregate decoded texture budget device-aware: 1 GiB on low-memory devices, 2 GiB on balanced devices, and 4 GiB on high-end devices.
- Added a bounded texture preparation queue so a large model cannot start reading and decoding every texture at once.
- Stopped queued texture work once the aggregate texture budget is exceeded.
- Added early cache version probes so a cached texture preview does not read the complete file first.
- Cleared document bytes and texture preview caches when the plugin deactivates.

### Rendering and textures

- Cached shadow maps between scene changes; auto-rotation no longer re-renders the shadow map every frame.
- Moved TGA decoding into the texture worker alongside EXR and HDR.
- Added a WebGL LDR pass for TGA previews instead of converting pixels on the main thread.
- Decoded PNG/JPEG model textures with `ImageBitmap` in the workspace and local glTF paths, preserving flip behavior and releasing bitmaps on disposal.
- Reduced repeated texture worker input copies and shared cached preview bitmaps with lease-based lifetime management.
- Added a separate TGA/EXR/HDR texture-only runtime chunk and lazy-loaded model UI so standalone texture previews do not download the 3D scene runtime.

### Loader and lifecycle fixes

- Added NFC normalization for glTF Unicode URI aliases.
- Released parsed FBX objects on failure paths and split multiple `mtllib` names in OBJ files.
- Stopped direct parser calls from mutating the global Three.js loading manager.
- Added environment failure feedback and 30-second HDRI/initial-environment timeouts.
- Hardened document stat/version handling and made the HDRI route explicitly anonymous.
- Reduced transient allocations in animation, camera, texture-view, vertex-stat, and material traversal paths.

### Architecture and build

- Split texture decoding from texture loading/lifecycle and split model texture validation/disposal from `core/model.js`.
- Renamed the UI texture preview loader to avoid collisions with the workspace texture loader.
- Made the build clean `dist`, emit esbuild metafiles and a size report, and enforce raw/gzip size budgets.

## Highlights

- Orbit, zoom, pan, keyboard navigation, reset view, and auto-rotate
- Orientation-axis camera presets
- Six material presets and four built-in HDRI environments
- PNG, JPEG, TGA, EXR, and HDR previews with tone mapping, alpha, and dimension/bit-depth/zoom metadata
- Animation playback with clip switching, seeking, speed control, and progress
- Mesh, vertex, triangle, and file-size statistics
- Embedded lights, cameras, and audio in source files are ignored
- Eight-language UI matching DSH's language setting
- Lazy format loaders, texture runtime, model UI, and UI chunks

## Install

1. Download the `dsh-3d-viewer-*.tgz` asset from this release.
2. In DSH Desktop 0.4.0-rc.1 or any later 0.4.x release, open **Plugins** → **Add plugin** → **Install a third-party plugin**.
3. Select the downloaded tarball, or enter its absolute path, and click **Install**.

The npm package is published as `dsh-3d-viewer`. npm publishing happens separately from this GitHub Release and may lag behind it. When it is available, the plugin can also be installed by name from the official npm registry.
