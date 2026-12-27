import { Box3, Group, Vector3 } from 'three';
import {
  MAX_TEXTURE_BYTES,
  MAX_TEXTURE_COUNT,
  MAX_TEXTURE_DIMENSION,
  assertTextureDimensions,
  totalTextureBudget,
} from './limits.js';
import { resizeTextureImage } from './texture-image.js';

/** Normalized bits used when a position component is NaN. */
const NAN_BITS = 0x7fc00000;
const hashFloats = new Float64Array(3);
const hashWords = new Uint32Array(hashFloats.buffer);

/**
 * Hash three IEEE-754 float bit patterns into one 32-bit bucket key.
 *
 * @param {number} x X bits.
 * @param {number} y Y bits.
 * @param {number} z Z bits.
 * @returns {number} 32-bit hash.
 */
function hashPosition(x, y, z) {
  let hash = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b);
  hash = Math.imul(hash ^ y, 0xc2b2ae35);
  hash = Math.imul(hash ^ z, 0x27d4eb2f);
  return hash ^ (hash >>> 15);
}

/**
 * Compare two vertices of a non-interleaved Float32 position attribute.
 *
 * @param {Float32Array} array Position storage.
 * @param {number} a First vertex index.
 * @param {number} b Second vertex index.
 * @returns {boolean} True when the positions are identical (NaN equals NaN).
 */
function samePosition(array, a, b) {
  const ao = a * 3;
  const bo = b * 3;
  for (let component = 0; component < 3; component += 1) {
    const left = array[ao + component];
    const right = array[bo + component];
    if (left === right) continue;
    if (left !== left && right !== right) continue;
    return false;
  }
  return true;
}

/**
 * Count distinct positions without allocating one string per vertex.
 *
 * FBX exporters commonly split a shared vertex by normal or UV seam, so
 * deduplicating by exact position keeps the HUD count meaningful.
 *
 * @param {Float32Array} array Position storage.
 * @param {number} count Number of vertices.
 * @param {{ slots: Uint32Array | null }} scratch Reusable hash table.
 * @returns {number} Distinct position count.
 */
function countUniqueFloat32(array, count, scratch) {
  const bits = new Uint32Array(array.buffer, array.byteOffset, array.length);
  let capacity = 16;
  while (capacity < count * 2) capacity *= 2;
  const mask = capacity - 1;
  let slots = scratch.slots;
  if (slots === null || slots.length < capacity) {
    slots = new Uint32Array(capacity);
    scratch.slots = slots;
  } else {
    slots.fill(0, 0, capacity);
  }
  let unique = 0;

  for (let index = 0; index < count; index += 1) {
    const offset = index * 3;
    const x = array[offset];
    const y = array[offset + 1];
    const z = array[offset + 2];
    const xBits = x === 0 ? 0 : (x !== x ? NAN_BITS : bits[offset]);
    const yBits = y === 0 ? 0 : (y !== y ? NAN_BITS : bits[offset + 1]);
    const zBits = z === 0 ? 0 : (z !== z ? NAN_BITS : bits[offset + 2]);
    const key = hashPosition(xBits, yBits, zBits) >>> 0;

    let slot = key & mask;
    let owner = slots[slot];
    let duplicate = false;
    while (owner !== 0) {
      if (samePosition(array, owner - 1, index)) {
        duplicate = true;
        break;
      }
      slot = (slot + 1) & mask;
      owner = slots[slot];
    }

    if (!duplicate) {
      slots[slot] = index + 1;
      unique += 1;
    }
  }

  return unique;
}

/**
 * Compare three position components with the same semantics as the fast
 * float32 path: signed zero collapses and every NaN is one value.
 *
 * @param {number} ax First X.
 * @param {number} ay First Y.
 * @param {number} az First Z.
 * @param {number} bx Second X.
 * @param {number} by Second Y.
 * @param {number} bz Second Z.
 * @returns {boolean} Whether both positions are identical.
 */
function samePositionNumbers(ax, ay, az, bx, by, bz) {
  return (ax === bx || (ax !== ax && bx !== bx))
    && (ay === by || (ay !== ay && by !== by))
    && (az === bz || (az !== az && bz !== bz));
}

/**
 * Hash one numeric position without converting it to a string.
 *
 * Float64 storage preserves the original value for both float32 interleaved
 * attributes and wider custom attributes. The equality check below remains
 * exact even when two distinct values happen to share a hash bucket.
 *
 * @param {number} x X component.
 * @param {number} y Y component.
 * @param {number} z Z component.
 * @returns {number} Unsigned 32-bit hash.
 */
function hashNumberPosition(x, y, z) {
  hashFloats[0] = x;
  hashFloats[1] = y;
  hashFloats[2] = z;
  const xBits = x === 0 ? 0 : x !== x ? NAN_BITS : hashWords[0];
  const yBits = y === 0 ? 0 : y !== y ? NAN_BITS : hashWords[2];
  const zBits = z === 0 ? 0 : z !== z ? NAN_BITS : hashWords[4];
  const xHigh = x === 0 || x !== x ? 0 : hashWords[1];
  const yHigh = y === 0 || y !== y ? 0 : hashWords[3];
  const zHigh = z === 0 || z !== z ? 0 : hashWords[5];
  return hashPosition(xBits ^ xHigh, yBits ^ yHigh, zBits ^ zHigh) >>> 0;
}

/**
 * Count distinct positions for an interleaved or non-float attribute without
 * materializing one string per vertex.
 *
 * @param {import('three').BufferAttribute | import('three').InterleavedBufferAttribute} position Position attribute.
 * @param {number} count Position count.
 * @param {{ slots: Uint32Array | null }} scratch Reusable hash table.
 * @returns {number} Distinct position count.
 */
function countUniqueGeneric(position, count, scratch) {
  let capacity = 16;
  while (capacity < count * 2) capacity *= 2;
  const mask = capacity - 1;
  let slots = scratch.slots;
  if (slots === null || slots.length < capacity) {
    slots = new Uint32Array(capacity);
    scratch.slots = slots;
  } else {
    slots.fill(0, 0, capacity);
  }
  let unique = 0;

  for (let index = 0; index < count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const key = hashNumberPosition(x, y, z);
    let slot = key & mask;
    let owner = slots[slot];
    let duplicate = false;

    while (owner !== 0) {
      const candidate = owner - 1;
      if (samePositionNumbers(
        x,
        y,
        z,
        position.getX(candidate),
        position.getY(candidate),
        position.getZ(candidate),
      )) {
        duplicate = true;
        break;
      }
      slot = (slot + 1) & mask;
      owner = slots[slot];
    }

    if (!duplicate) {
      slots[slot] = index + 1;
      unique += 1;
    }
  }

  return unique;
}

/**
 * Count distinct positions for any BufferAttribute.
 *
 * Both the common non-interleaved Float32 path and the interleaved/wider
 * fallback avoid one string allocation per vertex.
 *
 * @param {import('three').BufferAttribute | import('three').InterleavedBufferAttribute} position Position attribute.
 * @param {{ slots: Uint32Array | null }} scratch Reusable hash table.
 * @returns {number} Distinct position count.
 */
function countUniquePositions(position, scratch) {
  const count = position.count;
  if (count <= 0) return 0;

  if (position.itemSize === 3
    && position.array instanceof Float32Array
    && position.isInterleavedBufferAttribute !== true) {
    return countUniqueFloat32(position.array, count, scratch);
  }

  return countUniqueGeneric(position, count, scratch);
}

/**
 * Collect the values the HUD and the camera fit need from one parsed graph.
 * Vertices are measured per mesh by distinct position, then summed across
 * meshes. This keeps the count meaningful for FBX exports that split vertices
 * by normal or UV seam instead of sharing an index buffer.
 *
 * The graph is walked once, carrying visibility down the tree, so an invisible
 * branch costs one check instead of one ancestor scan per descendant.
 *
 * @param {import('three').Object3D} object Parsed model graph.
 * @param {{ countVertices?: boolean }} [options] Set `countVertices` false for a
 *   fast first pass; unique positions can be filled in later by
 *   `collectModelVertices`.
 * @returns {{
 *   meshes: number,
 *   renderables: number,
 *   vertices: number,
 *   triangles: number,
 *   materials: number,
 *   box: Box3,
 *   size: Vector3,
 *   center: Vector3,
 *   maxDimension: number,
 * }} Mesh counts and a world-space bounding volume.
 */
export function collectModelStats(object, { countVertices = true } = {}) {
  object.updateMatrixWorld(true);
  const box = new Box3();
  const size = new Vector3();
  const center = new Vector3();
  const scratch = new Box3();

  let meshes = 0;
  let renderables = 0;
  let vertices = 0;
  let triangles = 0;
  const materials = new Set();
  const vertexScratch = { slots: null };

  /** @param {import('three').Object3D} node */
  const visit = (node) => {
    if (node.visible === false) return;

    if (node.material !== undefined && node.material !== null) {
      collectMaterials(node.material, materials);
    }

    const geometry = node.geometry;
    if (geometry !== undefined && geometry !== null) {
      const isMesh = node.isMesh === true;
      const isLine = node.isLine === true;
      const isPoints = node.isPoints === true;

      if (isMesh || isLine || isPoints) {
        renderables += 1;
        geometry.computeBoundingBox();
        if (geometry.boundingBox !== null) {
          box.union(scratch.copy(geometry.boundingBox).applyMatrix4(node.matrixWorld));
        }

        if (isMesh) {
          meshes += 1;
          const position = geometry.getAttribute('position');
          if (position !== undefined && position.count > 0) {
            vertices += countVertices
              ? countUniquePositions(position, vertexScratch)
              : position.count;
            const index = geometry.getIndex();
            triangles += Math.floor((index === null ? position.count : index.count) / 3);
          }
        }
      }
    }

    const children = node.children;
    for (let index = 0; index < children.length; index += 1) visit(children[index]);
  };

  visit(object);

  box.getSize(size);
  box.getCenter(center);

  return {
    meshes,
    renderables,
    vertices,
    triangles,
    materials: materials.size,
    box,
    size,
    center,
    maxDimension: Math.max(size.x, size.y, size.z),
  };
}

/**
 * Count exact distinct positions for the meshes visible in one graph.
 *
 * This is separated from `collectModelStats` so the viewer can paint its first
 * frame with approximate counts and fill in the expensive deduplicated value
 * while the page is idle.
 *
 * @param {import('three').Object3D} object Parsed model graph.
 * @returns {number} Distinct positions across visible meshes.
 */
export function collectModelVertices(object) {
  const scratch = { slots: null };
  let vertices = 0;

  /** @param {import('three').Object3D} node */
  const visit = (node) => {
    if (node.visible === false) return;

    if (node.isMesh === true && node.geometry !== undefined && node.geometry !== null) {
      const position = node.geometry.getAttribute('position');
      if (position !== undefined && position.count > 0) {
        vertices += countUniquePositions(position, scratch);
      }
    }

    const children = node.children;
    for (let index = 0; index < children.length; index += 1) visit(children[index]);
  };

  visit(object);
  return vertices;
}

/**
 * Remove lights, cameras, and audio nodes that belong to the source file.
 *
 * FBX and glTF documents can carry their own lights and cameras. The preview
 * supplies its own lighting and camera, so embedded ones would double-light
 * the model or leave stray nodes in the graph.
 *
 * @param {import('three').Object3D} root Parsed scene graph.
 * @returns {number} Number of removed nodes.
 */
export function stripEmbeddedSceneNodes(root) {
  const embedded = [];
  root.traverse((child) => {
    if (child.isLight === true || child.isCamera === true || child.isAudio === true
      || child.userData?.dsh3dEmbeddedSceneNode === true) {
      embedded.push(child);
    }
  });

  for (const node of embedded) {
    const parent = node.parent;
    if (parent === null) {
      // The root is normally the scene container. If a malformed file makes
      // the root itself a light or camera, leaving it in place preserves its
      // children rather than dropping the only scene object.
      continue;
    }

    if (node.children.length > 0) {
      // A light or camera node can carry geometry children (notably in glTF
      // and FBX). Replace the removed node with an empty transform carrier so
      // the children keep both their hierarchy and their world transform.
      const carrier = new Group();
      // COLLADA animation tracks bind to nodes by UUID. Keeping the removed
      // node's UUID lets tracks continue to drive the carrier's children.
      carrier.uuid = node.uuid;
      carrier.name = node.name;
      carrier.position.copy(node.position);
      carrier.quaternion.copy(node.quaternion);
      carrier.scale.copy(node.scale);
      carrier.matrixAutoUpdate = node.matrixAutoUpdate;
      carrier.matrix.copy(node.matrix);
      carrier.visible = node.visible;
      carrier.userData = { ...node.userData };
      delete carrier.userData.dsh3dEmbeddedSceneNode;

      const index = parent.children.indexOf(node);
      for (const child of [...node.children]) carrier.add(child);
      parent.add(carrier);
      const addedIndex = parent.children.indexOf(carrier);
      if (index !== -1 && addedIndex !== -1) {
        parent.children.splice(addedIndex, 1);
        parent.children.splice(index, 0, carrier);
      }
    }

    node.removeFromParent();
    node.dispose?.();
  }
  return embedded.length;
}

/**
 * Add every material reachable from one renderable node to the shared set.
 *
 * @param {unknown} material Material or material array.
 * @param {Set<object>} materials Accumulating material set.
 */
function collectMaterials(material, materials) {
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
 * Collect every texture referenced by materials in one model graph.
 *
 * @param {import('three').Object3D} root Parsed model graph.
 * @returns {Set<object>} Unique textures.
 */
function collectModelTextures(root) {
  const materials = new Set();
  const textures = new Set();
  root.traverse((node) => {
    if (node.material !== undefined && node.material !== null) {
      collectMaterials(node.material, materials);
    }
  });
  for (const material of materials) collectMaterialTextures(material, textures);
  return textures;
}

/**
 * Shrink oversized model textures before GPU upload.
 *
 * @param {import('three').Object3D} root Parsed model graph.
 * @param {number} maxEdge Maximum edge in pixels. Zero keeps original dimensions.
 * @returns {void}
 */
export function limitModelTextureResolution(root, maxEdge) {
  if (!(maxEdge > 0)) return;
  for (const texture of collectModelTextures(root)) {
    if (texture.isCompressedTexture === true) continue;
    const limited = resizeTextureImage(texture.image, maxEdge);
    if (!limited.resized) continue;
    texture.image = limited.image;
    texture.needsUpdate = true;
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
  const textures = collectModelTextures(root);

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
