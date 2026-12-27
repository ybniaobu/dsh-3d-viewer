import assert from 'node:assert/strict';
import {
  BoxGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
} from 'three';
import { loadModelBytes } from '../../src/loaders/model-loader.js';
import { loadGltfModel } from '../../src/loaders/formats/gltf.js';
import { disposeObject, stripEmbeddedSceneNodes } from '../../src/core/model.js';

globalThis.__DSH3DV_REQUIRE__ = {
  async: async () => ({ loadGltfModel }),
};

const root = new Group();
const mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
const light = new DirectionalLight();
const camera = new PerspectiveCamera();
const marked = new Group();
marked.userData.dsh3dEmbeddedSceneNode = true;
root.add(mesh, light, camera, marked);

assert.equal(stripEmbeddedSceneNodes(root), 3);
assert.equal(root.children.length, 1);
assert.equal(root.children[0], mesh, 'only model geometry should remain');

// A light or camera node may own geometry children. Removing the node must
// preserve the children and their hierarchy.
const parent = new Group();
const lightWithChild = new DirectionalLight();
const childMesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
lightWithChild.name = 'Embedded lamp';
lightWithChild.position.set(1, 2, 3);
const originalLightUuid = lightWithChild.uuid;
childMesh.position.set(4, 0, 0);
lightWithChild.add(childMesh);
parent.add(lightWithChild);

assert.equal(stripEmbeddedSceneNodes(parent), 1);
assert.equal(parent.children.length, 1);
assert.equal(parent.children[0].isLight, undefined, 'the light node itself must be removed');
assert.equal(parent.children[0].name, 'Embedded lamp');
assert.equal(parent.children[0].position.x, 1);
assert.equal(parent.children[0].position.y, 2);
assert.equal(parent.children[0].position.z, 3);
assert.equal(
  parent.children[0].uuid,
  originalLightUuid,
  'the carrier must keep the removed node UUID so COLLADA animation tracks still bind',
);
assert.equal(parent.children[0].children[0], childMesh, 'geometry children must survive');

// A glTF scene with KHR_lights_punctual must lose its light before preview.
const gltf = {
  asset: { version: '2.0' },
  extensionsUsed: ['KHR_lights_punctual'],
  extensions: {
    KHR_lights_punctual: {
      lights: [{ type: 'point', intensity: 3, color: [1, 0, 0] }],
    },
  },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: 'Lamp', extensions: { KHR_lights_punctual: { light: 0 } } }],
};
const loaded = await loadModelBytes(JSON.stringify(gltf), 'gltf');
const leftover = [];
loaded.object.traverse((child) => {
  if (child.isLight === true || child.isCamera === true || child.isAudio === true) {
    leftover.push(child);
  }
});
assert.deepEqual(leftover, [], 'embedded lights and cameras should be stripped');

loaded.assets.dispose();
disposeObject(loaded.object);
mesh.geometry.dispose();
mesh.material.dispose();

console.log('Embedded scene nodes verified:', {
  removedFromGraph: 3,
  gltfEmbeddedLights: leftover.length,
});
