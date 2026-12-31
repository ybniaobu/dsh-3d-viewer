/**
 * Host entry of the 3D viewer bundle.
 *
 * The viewer itself runs in the browser, but some of its assets are packaged
 * as files instead of base64 inside the client bundle: the four HDRI
 * environments, and the Draco decoder used by compressed glTF files. A web
 * page has no URL for a file inside an installed plugin package, so this half
 * registers read-only routes that serve those files from the package the host
 * already loaded, and the browser fetches them like any other asset.
 *
 * The routes are public by design. The HDRIs are CC0 images and the decoder
 * files are third-party static assets; both routes answer only GET/HEAD, and
 * they map a fixed whitelist of names to files — they never accept a
 * caller-chosen path, so there is nothing to traverse and nothing secret to
 * leak. This mirrors how other Host plugins serve their own assets.
 */
import { readFile } from 'node:fs/promises';
import Schema from '@deepseek-ai/schemastery';
import {
  APPEARANCE_THEMES,
  CUSTOM_QUALITY_DEFAULTS,
  CUSTOM_MEMORY_DEFAULTS,
  DECODER_ROUTE,
  DOCUMENT_CACHE_BUDGETS,
  ENVIRONMENT_IDS,
  EXPOSURE_RANGE,
  HDRI_ROUTE,
  MEMORY_BUDGET_MODES,
  MODEL_FILE_LIMITS,
  MSAA_OPTIONS,
  PREVIEW_CACHE_BUDGETS,
  QUALITY_MODES,
  RENDER_EFFECT_DEFAULTS,
  SSAO_LEVELS,
  SHADOW_MAP_SIZES,
  TEXTURE_MEMORY_BUDGETS,
  TEXTURE_RESOLUTION_LIMITS,
  TEXTURE_WORKER_COUNTS,
  TONE_MAPPING_MODES,
} from './plugin-options.js';

/**
 * Configuration exposed on the Plugins page. Every field is volatile so
 * changing it updates the shared Client form without restarting the Host row.
 */
export const Config = Schema.object({
  renderQuality: Schema.union([...QUALITY_MODES]).default('auto')
    .description('Rendering quality used for model previews.')
    .volatile(),
  appearanceTheme: Schema.union([...APPEARANCE_THEMES]).default('follow')
    .description('Light or dark appearance of model and texture previews. Follow uses the DSH theme.')
    .volatile(),
  rememberAppearance: Schema.boolean().default(true)
    .description('Remember the last material and environment across model previews.')
    .volatile(),
  msaaSamples: Schema.union([...MSAA_OPTIONS]).default(CUSTOM_QUALITY_DEFAULTS.msaaSamples)
    .description('Custom multisample anti-aliasing sample count. Auto follows the device profile; zero disables MSAA.')
    .volatile(),
  shadowMapSize: Schema.union([...SHADOW_MAP_SIZES]).default(CUSTOM_QUALITY_DEFAULTS.shadowMapSize)
    .description('Custom shadow-map edge in pixels. Auto follows the device profile; zero disables shadows.')
    .volatile(),
  memoryBudgetMode: Schema.union([...MEMORY_BUDGET_MODES]).default('auto')
    .description('Memory budget mode. Low, Balanced, and High apply fixed presets. Custom exposes individual budgets.')
    .volatile(),
  textureMemoryBudget: Schema.union([...TEXTURE_MEMORY_BUDGETS]).default(CUSTOM_MEMORY_DEFAULTS.textureMemoryBudget)
    .description('Aggregate decoded texture memory budget in MiB for custom memory mode. Auto follows the device profile.')
    .volatile(),
  textureResolutionLimit: Schema.union([...TEXTURE_RESOLUTION_LIMITS]).default(CUSTOM_MEMORY_DEFAULTS.textureResolutionLimit)
    .description('Maximum texture edge in pixels. Zero keeps the original texture size.')
    .volatile(),
  previewCacheBudget: Schema.union([...PREVIEW_CACHE_BUDGETS]).default(CUSTOM_MEMORY_DEFAULTS.previewCacheBudget)
    .description('Texture preview cache limit in MiB. Auto follows device memory and off disables caching.')
    .volatile(),
  modelFileLimit: Schema.union([...MODEL_FILE_LIMITS]).default(CUSTOM_MEMORY_DEFAULTS.modelFileLimit)
    .description('Maximum root model file size in MiB.')
    .volatile(),
  documentCacheBudget: Schema.union([...DOCUMENT_CACHE_BUDGETS]).default(CUSTOM_MEMORY_DEFAULTS.documentCacheBudget)
    .description('Root model byte cache limit in MiB. Zero disables caching.')
    .volatile(),
  textureWorkerCount: Schema.union([...TEXTURE_WORKER_COUNTS]).default(CUSTOM_MEMORY_DEFAULTS.textureWorkerCount)
    .description('Parallel texture decode workers. Zero follows device capability.')
    .volatile(),
  memoryCustomTouched: Schema.boolean().default(false)
    .description('Whether the custom memory controls were edited by the user.')
    .volatile(),
  toneMapping: Schema.union([...TONE_MAPPING_MODES]).default(RENDER_EFFECT_DEFAULTS.toneMapping)
    .description('Tone-mapping operator used for the final rendered image.')
    .volatile(),
  exposure: Schema.number()
    .min(EXPOSURE_RANGE.min)
    .max(EXPOSURE_RANGE.max)
    .step(EXPOSURE_RANGE.step)
    .default(RENDER_EFFECT_DEFAULTS.exposure)
    .description('Exposure multiplier for the final rendered image.')
    .volatile(),
  ssao: Schema.union([...SSAO_LEVELS]).default(RENDER_EFFECT_DEFAULTS.ssao)
    .description('Screen-space ambient occlusion quality: auto, off, low, medium, or high. Auto follows the device profile.')
    .volatile(),
});

/**
 * Route prefix registered with the host web server.
 *
 * No trailing slash: `webServer.match` accepts a prefix only when the request
 * pathname equals it or starts with `${prefix}/`. A registered `/hdri/` would
 * therefore never match `/hdri/nature.hdr`.
 */
export { HDRI_ROUTE, DECODER_ROUTE };

/** Packaged environment files derived from the shared environment ids. */
const HDRI_FILES = new Set(ENVIRONMENT_IDS.map((id) => `${id}.hdr`));

const HDRI_TYPE = 'image/vnd.radiance';

/**
 * Packaged decoder files served to the glTF loader. Only the glTF build of
 * the Draco decoder ships: it matches `KHR_draco_mesh_compression` and the
 * explicit `js`/`wasm` URLs the client passes to `DRACOLoader`.
 */
const DECODER_FILES = new Map([
  ['draco/gltf/draco_wasm_wrapper.js', 'text/javascript; charset=utf-8'],
  ['draco/gltf/draco_decoder.wasm', 'application/wasm'],
]);

// The client appends `?v=<package version>`, so a long immutable lifetime is
// safe: an upgrade changes the URL instead of reusing a stale cached response.
const ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/**
 * Create a reader for one packaged asset directory.
 *
 * The files belong to an installed (immutable) package, so caching decoded
 * query results is safe; a rebuilt package restarts the host.
 *
 * @param {string} directory Directory under `assets/`.
 * @returns {(file: string) => Promise<Buffer>} Cached reader.
 */
function createAssetReader(directory) {
  /** @type {Map<string, Promise<Buffer>>} */
  const cache = new Map();
  return (file) => {
    const cached = cache.get(file);
    if (cached !== undefined) return cached;

    const task = readFile(new URL(`../assets/${directory}/${file}`, import.meta.url));
    task.catch(() => cache.delete(file));
    cache.set(file, task);
    return task;
  };
}

/** Packaged HDRIs read once per host process. */
const readHdriFile = createAssetReader('hdri');

/** Packaged decoder files read once per host process. */
const readDecoderFile = createAssetReader('decoders');

/**
 * Answer one request with a short plain-text response.
 *
 * @param {import('node:http').ServerResponse} response Response to finish.
 * @param {number} status HTTP status.
 * @param {string} message Body text.
 * @param {Record<string, string | number>} [headers] Extra headers.
 * @param {boolean} [headOnly] Omit the body for a HEAD request.
 */
function sendText(response, status, message, headers = {}, headOnly = false) {
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(message),
    ...headers,
  });
  response.end(headOnly ? undefined : message);
}

/**
 * Create a read-only route serving a fixed whitelist of packaged files.
 *
 * @param {{
 *   route: string,
 *   files: Set<string> | Map<string, string>,
 *   typeOf: (file: string) => string,
 *   read: (file: string) => Promise<Buffer>,
 *   kind: string,
 *   missing: string,
 *   unreadable: string,
 * }} options Route definition.
 * @returns {{
 *   kind: 'prefix',
 *   path: string,
 *   handler: (request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>,
 * }} A WebRoute for the host `webServer` service.
 */
function createStaticRoute(options) {
  const prefix = `${options.route}/`;
  return {
    kind: 'prefix',
    path: options.route,
    // The packaged files are public and the whitelist above never reads a
    // caller-chosen path. Serve them without a session cookie, matching the
    // public immutable cache policy below.
    auth: 'anonymous',

    async handler(request, response) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendText(response, 405, 'Method not allowed', { allow: 'GET, HEAD' });
        return;
      }

      const headOnly = request.method === 'HEAD';
      let pathname;
      try {
        pathname = new URL(request.url ?? '', 'http://localhost').pathname;
      } catch {
        sendText(response, 400, 'Malformed request URL', {}, headOnly);
        return;
      }

      // Only exact whitelisted names resolve. Percent escapes are never
      // decoded, so `..%2fpackage.json` stays a miss.
      const file = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : '';
      if (!options.files.has(file)) {
        sendText(response, 404, options.missing, {}, headOnly);
        return;
      }

      let body;
      try {
        body = await options.read(file);
      } catch (error) {
        console.warn(`[dsh-3d-viewer] Could not read the packaged ${options.kind} "${file}".`, error);
        sendText(response, 500, options.unreadable, {}, headOnly);
        return;
      }

      response.writeHead(200, {
        'content-type': options.typeOf(file),
        'content-length': body.length,
        'cache-control': ASSET_CACHE_CONTROL,
      });
      if (headOnly) response.end();
      else response.end(body);
    },
  };
}

/**
 * Create the read-only route that serves the packaged HDRIs.
 *
 * @returns {ReturnType<typeof createStaticRoute>} A WebRoute for the host `webServer` service.
 */
export function createHdriRoute() {
  return createStaticRoute({
    route: HDRI_ROUTE,
    files: HDRI_FILES,
    typeOf: () => HDRI_TYPE,
    read: readHdriFile,
    kind: 'HDRI',
    missing: 'Unknown HDRI',
    unreadable: 'The packaged HDRI could not be read',
  });
}

/**
 * Create the read-only route that serves the packaged glTF decoder files.
 *
 * @returns {ReturnType<typeof createStaticRoute>} A WebRoute for the host `webServer` service.
 */
export function createDecoderRoute() {
  return createStaticRoute({
    route: DECODER_ROUTE,
    files: DECODER_FILES,
    typeOf: (file) => DECODER_FILES.get(file),
    read: readDecoderFile,
    kind: 'decoder',
    missing: 'Unknown decoder file',
    unreadable: 'The packaged decoder could not be read',
  });
}

/**
 * Register the asset routes once the composition provides a web server.
 *
 * The service is acquired through `ctx.inject`, not `ctx.get`: a Host plugin
 * applies before sibling rows finish loading, so a direct probe can run while
 * `webServer` is still absent. `inject` keeps the callback dormant until the
 * service exists and disposes the route with the plugin. A non-web runtime has
 * no `webServer`, and this half never registers anything there.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx Owning Host context.
 */
export function apply(ctx) {
  ctx.inject(['webServer'], (hostCtx) => {
    hostCtx.effect(
      () => hostCtx.webServer.register(createHdriRoute()),
      'dsh-3d-viewer: HDRI route',
    );
    hostCtx.effect(
      () => hostCtx.webServer.register(createDecoderRoute()),
      'dsh-3d-viewer: glTF decoder route',
    );
  });
}
