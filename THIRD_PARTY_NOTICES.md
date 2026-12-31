# Third-party notices

This project's own source code is licensed under the MIT License. See
[LICENSE](LICENSE). The following third-party components are included in or
used by this package.

## Three.js

The distributed chunks under `dist/` bundle the following MIT-licensed Three.js code:

- Three.js core and browser module (`three`)
- Loaders: `FBXLoader`, `OBJLoader`, `MTLLoader`, `GLTFLoader`, `DRACOLoader`,
  `STLLoader`, `ColladaLoader`, `TGALoader`, `EXRLoader`, `HDRLoader`
- Controls: `OrbitControls`
- Post-processing: `EffectComposer`, `RenderPass`, `ShaderPass`, `SSAOPass`
- Three.js addon dependencies and helpers used by these components (`fflate`,
  `NURBSCurve`, `NURBSUtils`, `BufferGeometryUtils`, `SkeletonUtils`,
  `ColladaParser`, `ColladaComposer`, `SimplexNoise`, `Pass`, `MaskPass`,
  `CopyShader`, `SSAOShader`)

`src/vendor/fbx-loader-pbr.js` is a modified copy of Three.js's `FBXLoader`.

The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Google Draco

The Draco decoder files
`assets/decoders/draco/gltf/draco_wasm_wrapper.js` and
`assets/decoders/draco/gltf/draco_decoder.wasm` are copied verbatim from the
Three.js release used by this package
(`three/examples/jsm/libs/draco/gltf/`) and are part of
[Google Draco](https://github.com/google/draco). They ship as files in the
package and are served at runtime by the plugin's Host route
(`/dsh-3d-viewer/decoders/`). `dist/client.decoders.draco.js` bundles
Three.js's `DRACOLoader` adapter, which is MIT-licensed and included under
Three.js above.

License: Apache License 2.0. The full license text ships in
[assets/decoders/draco/LICENSE-2.0.txt](assets/decoders/draco/LICENSE-2.0.txt).
The license is also available at
<https://www.apache.org/licenses/LICENSE-2.0>.

## meshoptimizer

`dist/client.decoders.meshopt.js` bundles `meshopt_decoder.module.js` from
Three.js (`three/examples/jsm/libs/`), part of
[meshoptimizer](https://github.com/zeux/meshoptimizer). The decoder is fetched
only when a glTF document uses Meshopt compression.

The MIT License

Copyright (C) 2016-2026, by Arseny Kapoulkine (arseny.kapoulkine@gmail.com)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Poly Haven HDRIs

`assets/hdri/*.hdr` are Poly Haven assets released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). CC0 requires no
attribution. The source links and license note are kept in
[assets/hdri/LICENSE.md](assets/hdri/LICENSE.md) for provenance.
The HDRIs ship as files in the package and are served at runtime by the
plugin's Host route (`/dsh-3d-viewer/hdri/`). They are not embedded in
`client.js` or `client.runtime.js`.

## React

The viewer source imports React, but the production bundle externalizes it
(`--external:react`). React is supplied by the DSH host at runtime and is not
included in this package.

## Preview asset

The README preview GIF features **CATWALK WALKING ON X BOT** from
[Mixamo](https://www.mixamo.com/). The character and animation are used only
for the preview image and are not part of the plugin runtime. The preview GIF
is a rendered image. The source character and animation files are not included
in this package.

**License:** Mixamo characters and animations are royalty-free for personal,
commercial, and non-profit projects under
[Adobe's Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html).
