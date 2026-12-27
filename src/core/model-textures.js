import {
  MAX_TEXTURE_BYTES,
  MAX_TEXTURE_COUNT,
  MAX_TEXTURE_DIMENSION,
  assertTextureDimensions,
  totalTextureBudget,
} from './limits.js';

/**
 * Add every material reachable from one renderable node to the shared set.
 *
 * @param {unknown} material Material or material array.
 * @param {Set<object>} materials Accumulating material set.
 */
export function collectMaterials(material, materials) {
  if (Array.isArray(material)) {
    for (const entry of material) {
      if (entry !== undefined && entry !== null) materials.add(entry);
    }
  } else if (material !== undefined && material !== null) {
    materials.add(material);
  }
}

/**
 * Add every texture referenced by one material's own properties.
 *
 * @param {object} material Material instance.
 * @param {Set<object>} textures Accumulating texture set.
 * @returns {void}
 */
export function collectMaterialTextures(material, textures) {
  for (const key in material) {
    if (!Object.prototype.hasOwnProperty.call(material, key)) continue;
    const value = material[key];
    if (value?.isTexture === true) {
      textures.add(value);
    } else if (Array.isArray(value)) {
      for (const entry of value) {
        if (entry?.isTexture === true) textures.add(entry);
      }
    }
  }
}

/**
 * Reject textures that exceed the decoded resource ceiling.
 *
 * The loaders already wait for every texture, so image dimensions and raw
 * DataTexture bytes are available here before the first frame.
 *
 * @param {import('three').Object3D} root Parsed model graph.
 * @param {number} [maxTextureDimension] Hardware texture edge limit.
 * @param {number} [maxTotalTextureBytes] Aggregate decoded texture budget.
 * @returns {void}
 */
export function validateModelTextures(
  root,
  maxTextureDimension = MAX_TEXTURE_DIMENSION,
  maxTotalTextureBytes = totalTextureBudget(),
) {
  const materials = new Set();
  const textures = new Set();

  root.traverse((node) => {
    // Points, lines, and sprites are rendered too, so their materials must
    // participate in the same texture budget as mesh materials.
    if (node.material !== undefined && node.material !== null) {
      collectMaterials(node.material, materials);
    }
  });

  for (const material of materials) {
    collectMaterialTextures(material, textures);
  }

  if (textures.size > MAX_TEXTURE_COUNT) {
    throw new Error(
      `The model has ${textures.size} textures; the preview limit is ${MAX_TEXTURE_COUNT}.`,
    );
  }

  const edgeLimit = Number.isFinite(maxTextureDimension) && maxTextureDimension > 0
    ? Math.min(MAX_TEXTURE_DIMENSION, maxTextureDimension)
    : MAX_TEXTURE_DIMENSION;
  let totalBytes = 0;
  for (const texture of textures) {
    const image = texture?.image;
    const width = Number(image?.width ?? image?.naturalWidth ?? 0);
    const height = Number(image?.height ?? image?.naturalHeight ?? 0);
    if (width > edgeLimit || height > edgeLimit) {
      throw new Error(`A texture exceeds the renderer's ${edgeLimit}px edge limit.`);
    }
    if (width > 0 && height > 0) assertTextureDimensions(width, height);
    const bytes = image?.data?.byteLength
      ?? (width > 0 && height > 0 ? width * height * 4 : 0);
    if (typeof bytes === 'number') {
      if (bytes > MAX_TEXTURE_BYTES) {
        throw new Error('A decoded texture exceeds the preview byte limit.');
      }
      totalBytes += bytes;
      if (totalBytes > maxTotalTextureBytes) {
        throw new Error('The decoded textures exceed the preview total budget.');
      }
    }
  }
}
