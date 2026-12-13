# DSH 3D Viewer

Preview FBX, OBJ, glTF, GLB, DAE, and STL models plus PNG, JPEG, TGA, EXR, and HDR textures directly in DSH's right sidebar.

**Requires DSH Desktop 0.3.0-rc.1 or any later 0.3.x release** (built and tested on 0.3.0-rc.1 with React 19).

## What's new in 0.3.1

- Aligned the client runtime with DSH 0.3 and React 19 while keeping React external to the plugin bundle.
- Enforced resource ceilings for root models, individual textures, decoded texture totals, and glTF/DAE external resources.
- Added pre-decode texture header checks and validation against the active GPU's maximum texture size.
- Added a 15-minute loading watchdog with a localized timeout error and post-timeout checkpoints.
- Computed the exact deduplicated vertex count before the first frame, so the HUD no longer changes after opening.
- Removed orientation-axis drag rotation; the axes remain clickable camera presets.
- Pinned the animation speed menu in the browser top layer and made texture zoom anchor to the browsing-area center.
- Removed rounded corners from texture previews.
- Split model loading, workspace texture handling, texture canvas helpers, and document byte reading into focused modules.
- Added a jsdom model-viewer effect test and unit tests for center zoom, document bytes, and viewer error text. All 36 test files pass.

## Highlights

- Orbit, zoom, pan, keyboard navigation, reset view, and 15-second auto-rotate
- Orientation-axis camera presets
- Six material presets and four built-in HDRI environments
- PNG, JPEG, TGA, EXR, and HDR previews with tone mapping, alpha, and dimension/bit-depth/zoom metadata
- Animation playback with clip switching, seeking, speed control, and progress
- Mesh, vertex, triangle, and file-size statistics
- Embedded lights, cameras, and audio in source files are ignored
- Eight-language UI matching DSH's language setting
- Three.js loads lazily; HDRIs ship with the plugin and are served by a local host route

## Install

1. Download the `dsh-3d-viewer-*.tgz` asset from this release.
2. In DSH Desktop 0.3.0-rc.1 or any later 0.3.x release, open **Plugins** → **Add plugin** → **Install a third-party plugin**.
3. Select the downloaded tarball, or enter its absolute path, and click **Install**.

The npm package is published as `dsh-3d-viewer`. npm publishing happens separately from this GitHub Release and may lag behind it; when it is available, the plugin can also be installed by name from the official npm registry.
