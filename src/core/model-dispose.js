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

    const materialList = Array.isArray(material) ? material : null;
    const materialCount = materialList === null ? 1 : materialList.length;
    for (let materialIndex = 0; materialIndex < materialCount; materialIndex += 1) {
      const entry = materialList === null ? material : materialList[materialIndex];
      if (entry === undefined || entry === null) continue;
      materials.add(entry);

      for (const key in entry) {
        if (!Object.prototype.hasOwnProperty.call(entry, key)) continue;
        const value = entry[key];
        if (value === null || typeof value !== 'object') continue;
        if (value.isTexture === true) {
          textures.add(value);
        } else if (Array.isArray(value)) {
          for (const nested of value) {
            if (nested !== null && typeof nested === 'object' && nested.isTexture === true) {
              textures.add(nested);
            }
          }
        }
      }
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
