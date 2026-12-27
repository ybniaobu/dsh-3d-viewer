import { collectMaterialTextures, collectMaterials } from './model-textures.js';

/**
 * Dispose every geometry, material, texture, skeleton, and embedded Blob URL
 * reachable from one graph. Shared resources are released once.
 *
 * @param {import('three').Object3D} root Parsed graph or whole scene.
 */
export function disposeObject(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const skeletons = new Set();
  const blobUrls = new Set();

  root.traverse((child) => {
    if (child.geometry !== undefined && child.geometry !== null) {
      geometries.add(child.geometry);
    }
    if (child.isSkinnedMesh === true && child.skeleton !== undefined && child.skeleton !== null) {
      skeletons.add(child.skeleton);
    }

    const material = child.material;
    if (material === undefined || material === null) return;

    collectMaterials(material, materials);
    if (Array.isArray(material)) {
      for (const entry of material) {
        if (entry !== undefined && entry !== null) {
          collectMaterialTextures(entry, textures);
        }
      }
    } else {
      collectMaterialTextures(material, textures);
    }
  });

  for (const texture of textures) {
    const source = texture.image?.src;
    if (typeof source === 'string' && source.startsWith('blob:')) blobUrls.add(source);
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) {
      texture.image.close?.();
    }
    texture.dispose();
  }

  if (typeof URL.revokeObjectURL === 'function') {
    for (const url of blobUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // A URL already released by the browser is harmless.
      }
    }
  }

  for (const skeleton of skeletons) skeleton.dispose();
  for (const material of materials) material.dispose();
  for (const geometry of geometries) geometry.dispose();
}
