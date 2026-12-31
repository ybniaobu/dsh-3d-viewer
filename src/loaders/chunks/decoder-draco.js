// Lazy decoder chunk: fetched only when a glTF document uses
// KHR_draco_mesh_compression. The class is Three.js's DRACOLoader; the decoder
// JS and WASM it fetches are served by the Host route configured in gltf.js.
export { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
