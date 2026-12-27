import { LoadingManager } from 'three';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { abortError, decodeText, warn } from '../../core/bytes.js';
import { MAX_MODEL_BYTES, MAX_TEXTURE_BYTES, totalTextureBudget } from '../../core/limits.js';
import { disposeObject } from '../../core/model.js';
import { createWorkspaceAssetLoader } from '../workspace/assets.js';
import { readWithBasenameFallback } from '../workspace/read.js';
import { createTextureLoadBudget } from '../workspace/texture-loader.js';

/**
 * Read every `mtllib` filename in an OBJ document.
 *
 * Scanning the text directly avoids splitting a multi-megabyte OBJ into one
 * string per line just to find a handful of material-library declarations.
 *
 * @param {string} text OBJ text.
 * @returns {Array<{ declaration: string, names: string[] }>} MTL declarations in document order.
 */
function materialLibraries(text) {
  const libraries = [];
  for (const match of text.matchAll(/^[^\S\r\n]*mtllib[^\S\r\n]+(.+?)[^\S\r\n]*$/gimu)) {
    const declaration = match[1].trim();
    if (declaration !== '') {
      libraries.push({ declaration, names: declaration.split(/\s+/u) });
    }
  }
  return libraries;
}

/**
 * Merge loaded MTL creators into the single `create(name)` face OBJLoader
 * consumes. Names from earlier libraries win if two libraries define the same
 * material.
 *
 * @param {Array<{ materials: any }>} libraries Parsed material libraries.
 * @returns {any} OBJLoader-compatible material creator.
 */
function combineMaterialCreators(libraries) {
  if (libraries.length === 1) return libraries[0].materials;
  const creators = libraries.map((library) => library.materials);
  return {
    create(materialName) {
      for (const creator of creators) {
        if (Object.hasOwn(creator.materialsInfo, materialName)) {
          return creator.create(materialName);
        }
      }
      return creators[0].create(materialName);
    },
  };
}

/**
 * Keep every MTL library's texture loader alive until the model is disposed.
 *
 * @param {Array<{ assets: any }>} libraries Loaded MTL libraries.
 * @returns {any} Asset controller with the workspace loader face.
 */
function combineAssetControllers(libraries) {
  if (libraries.length === 1) return libraries[0].assets;
  const assets = libraries.map((library) => library.assets);
  return {
    async settle() {
      await Promise.all(assets.map((asset) => asset.settle()));
    },
    releaseBlobUrls() {
      for (const asset of assets) asset.releaseBlobUrls();
    },
    dispose() {
      for (const asset of assets) asset.dispose();
    },
    onTextureLoad(listener) {
      const disposers = assets.map((asset) => asset.onTextureLoad(listener));
      return () => {
        for (const dispose of disposers) dispose();
      };
    },
  };
}

/**
 * Load every readable MTL library. Each `mtllib` declaration is treated as one
 * filename first so paths containing spaces keep working. If that declaration
 * cannot be loaded, each whitespace-separated name is read and every usable
 * library is combined rather than treating the names as fallback alternatives.
 *
 * The material creator is returned before creating any materials. OBJLoader
 * creates only the materials referenced by `usemtl` while parsing geometry,
 * which starts just those textures.
 *
 * @param {string} text OBJ text.
 * @param {{
 *   readWorkspaceFile: Function,
 *   resourceAddress: string,
 *   signal?: AbortSignal,
 *   onWarn: (message: string) => void,
 *   textureMemoryBytes?: number,
 *   textureMaxDimension?: number,
 * }} options Workspace reader and diagnostics.
 * @returns {Promise<{ materials: object, assets: object } | null>} Combined materials and asset loader.
 */
async function loadObjMaterials(text, options) {
  const libraries = materialLibraries(text);
  if (libraries.length === 0) return null;

  const budget = createTextureLoadBudget({
    limit: options.textureMemoryBytes ?? totalTextureBudget(),
  });
  const signal = options.signal === undefined
    ? budget.signal
    : AbortSignal.any([options.signal, budget.signal]);
  const readLibrary = (path) => options.readWorkspaceFile(options.resourceAddress, path, {
    signal,
    maxBytes: MAX_MODEL_BYTES,
  });
  const loadedLibraries = [];

  const loadCandidate = async (candidate) => {
    if (budget.error !== null) throw budget.error;
    if (signal.aborted) throw abortError();

    let result;
    try {
      result = await readWithBasenameFallback(readLibrary, candidate);
    } catch (error) {
      if (budget.error !== null) throw budget.error;
      if (signal.aborted) throw abortError();
      options.onWarn(`[dsh-3d-viewer] Could not read MTL "${candidate}": ${String(error)}`);
      return null;
    }
    if (budget.error !== null) throw budget.error;
    if (signal.aborted) throw abortError();
    if (result === undefined || result.ok !== true) {
      options.onWarn(`[dsh-3d-viewer] Could not read MTL "${candidate}": ${result?.error?.message ?? 'unknown error'}`);
      return null;
    }

    let assets = null;
    try {
      const materialsText = decodeText(result.value.data);
      assets = createWorkspaceAssetLoader({
        readFile: (path) => options.readWorkspaceFile(options.resourceAddress, path, {
          baseFile: result.value.absolutePath,
          signal,
          maxBytes: MAX_TEXTURE_BYTES,
        }),
        signal: options.signal,
        onWarn: options.onWarn,
        textureMemoryBytes: options.textureMemoryBytes,
        textureMaxDimension: options.textureMaxDimension,
        textureBudget: budget,
      });

      const loader = new MTLLoader(assets.manager);
      const materials = loader.parse(materialsText, '');
      if (budget.error !== null) throw budget.error;
      if (signal.aborted) throw abortError();
      return { materials, assets };
    } catch (error) {
      assets?.dispose();
      if (budget.error !== null) throw budget.error;
      if (signal.aborted) throw abortError();
      options.onWarn(`[dsh-3d-viewer] Could not parse MTL "${candidate}": ${String(error)}`);
      return null;
    }
  };

  try {
    for (const library of libraries) {
      if (budget.error !== null) throw budget.error;
      if (signal.aborted) throw abortError();
      const whole = await loadCandidate(library.declaration);
      if (whole !== null) {
        loadedLibraries.push(whole);
        continue;
      }
      if (library.names.length <= 1) continue;

      for (const name of library.names) {
        if (budget.error !== null) throw budget.error;
        if (signal.aborted) throw abortError();
        const individual = await loadCandidate(name);
        if (individual !== null) loadedLibraries.push(individual);
      }
    }
  } catch (error) {
    for (const library of loadedLibraries) library.assets.dispose();
    throw error;
  }

  if (loadedLibraries.length === 0) return null;
  return {
    materials: combineMaterialCreators(loadedLibraries),
    assets: combineAssetControllers(loadedLibraries),
  };
}

/**
 * Parse one complete OBJ file with Three.js.
 *
 * @param {Uint8Array | ArrayBuffer | string} data Complete file bytes or decoded text.
 * @returns {import('three').Group} The parsed OBJ scene graph.
 */
export function parseObjBytes(data) {
  const loader = new OBJLoader(new LoadingManager());
  loader.manager.onError = (url) => {
    warn(`[dsh-3d-viewer] Could not load a referenced OBJ resource: ${url}`);
  };
  return loader.parse(decodeText(data));
}

/**
 * Load an OBJ scene, including its MTL material library and image textures
 * when the workspace reader is available.
 *
 * @param {Uint8Array | ArrayBuffer | string} data OBJ bytes or text.
 * @param {{
 *   readWorkspaceFile?: Function,
 *   resourceAddress?: string,
 *   signal?: AbortSignal,
 *   onWarn?: (message: string) => void,
 *   textureMemoryBytes?: number,
 *   textureMaxDimension?: number,
 * }} [options] Workspace reader, address, and cancellation.
 * @returns {Promise<{ object: import('three').Object3D, assets: object | null }>} Scene and asset controls.
 */
export async function loadObjModel(data, options = {}) {
  const text = decodeText(data);
  const onWarn = options.onWarn ?? warn;
  let materials = null;
  let assets = null;

  if (typeof options.readWorkspaceFile === 'function' && typeof options.resourceAddress === 'string') {
    const loaded = await loadObjMaterials(text, {
      readWorkspaceFile: options.readWorkspaceFile,
      resourceAddress: options.resourceAddress,
      signal: options.signal,
      onWarn,
      textureMemoryBytes: options.textureMemoryBytes,
      textureMaxDimension: options.textureMaxDimension,
    });
    materials = loaded?.materials ?? null;
    assets = loaded?.assets ?? null;
  }

  try {
    if (options.signal?.aborted === true) throw abortError();
    const loader = new OBJLoader();
    if (materials !== null) loader.setMaterials(materials);
    const object = loader.parse(text);
    // OBJLoader creates only the materials referenced by the geometry; their
    // texture work is pending now. Wait for both before returning so the first
    // displayed frame has geometry and materials ready.
    await assets?.settle();
    if (options.signal?.aborted === true) {
      disposeObject(object);
      throw abortError();
    }
    assets?.releaseBlobUrls();
    return { object, assets };
  } catch (error) {
    assets?.dispose();
    throw error;
  }
}
