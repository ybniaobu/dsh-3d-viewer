# glTF compression fixtures

`triangle-draco.glb` and `triangle-meshopt.glb` are tiny single-triangle GLBs
with one `POSITION` accessor and one index buffer. The first stores its
geometry as `KHR_draco_mesh_compression`; the second uses
`EXT_meshopt_compression`. Both extensions are marked required.

They were generated with:

- `@gltf-transform/core`, `@gltf-transform/extensions`,
  `@gltf-transform/functions` 4.5.1
- `draco3d` 1.5.9
- `meshoptimizer` 1.3.0

The Draco fixture is decoded by Three.js in the browser; the Meshopt fixture
is decoded directly in Node.js by the test suite. Both files are small enough
to commit as binary test inputs.
