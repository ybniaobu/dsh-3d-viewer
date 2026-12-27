/**
 * Host entry of the 3D viewer bundle.
 *
 * The viewer itself runs in the browser, but its four HDRI environments are
 * packaged as `.hdr` files instead of base64 inside the client bundle: a web
 * page has no URL for a file inside an installed plugin package. This half
 * registers one read-only route that serves those files from the package the
 * host already loaded, so the browser can fetch them like any other asset.
 *
 * The route is public by design. The HDRIs are CC0 images, the route answers
 * only GET/HEAD, and it maps a fixed whitelist of names to files — it never
 * accepts a caller-chosen path, so there is nothing to traverse and nothing
 * secret to leak. This mirrors how other Host plugins serve their own assets.
 */
import { readFile } from 'node:fs/promises';
import Schema from '@deepseek-ai/schemastery';
import {
  APPEARANCE_THEMES,
  CUSTOM_QUALITY_DEFAULTS,
  CUSTOM_MEMORY_DEFAULTS,
  DOCUMENT_CACHE_BUDGETS,
  EXPOSURE_RANGE,
  MEMORY_BUDGET_MODES,
  MODEL_FILE_LIMITS,
  MSAA_OPTIONS,
  POST_PROCESSING_MODES,
  PREVIEW_CACHE_BUDGETS,
  QUALITY_MODES,
  RENDER_EFFECT_DEFAULTS,
  RENDER_EFFECT_LEVELS,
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
  postProcessingMode: Schema.union([...POST_PROCESSING_MODES]).default('default')
    .description('Legacy post-processing mode retained for configuration compatibility. Custom rendering quality now controls tone mapping, exposure, SSAO, and Bloom.')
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
  ssao: Schema.union([...SSAO_LEVELS, true, false]).default(RENDER_EFFECT_DEFAULTS.ssao)
    .description('Screen-space ambient occlusion quality: auto, off, low, medium, or high. Auto follows the device profile. Legacy booleans map to off or medium.')
    .volatile(),
  bloom: Schema.union([...RENDER_EFFECT_LEVELS, true, false]).default(RENDER_EFFECT_DEFAULTS.bloom)
    .description('Bloom quality for bright areas: off, low, medium, or high. Legacy booleans map to off or medium.')
    .volatile(),
});

/**
 * Route prefix registered with the host web server.
 *
 * No trailing slash: `webServer.match` accepts a prefix only when the request
 * pathname equals it or starts with `${prefix}/`. A registered `/hdri/` would
 * therefore never match `/hdri/nature.hdr`.
 */
export const HDRI_ROUTE = '/dsh-3d-viewer/hdri';

/** Request prefix, with the slash the route matcher expects after the prefix. */
const HDRI_PREFIX = `${HDRI_ROUTE}/`;

/** Packaged environment files. Mirrors `ENVIRONMENT_IDS` client-side. */
const HDRI_FILES = new Set(['nature.hdr', 'city.hdr', 'indoor.hdr', 'studio.hdr']);

const HDRI_TYPE = 'image/vnd.radiance';
// The client appends `?v=<package version>`, so a long immutable lifetime is
// safe: an upgrade changes the URL instead of reusing a stale cached response.
const HDRI_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/**
 * Packaged HDRIs read once per host process.
 *
 * The files belong to an installed (immutable) package, so caching decoded
 * query results is safe; a rebuilt package restarts the host.
 *
 * @type {Map<string, Promise<Buffer>>}
 */
const fileCache = new Map();

/**
 * Read one packaged HDRI, reusing an earlier read.
 *
 * @param {string} file Packaged file name.
 * @returns {Promise<Buffer>} File contents.
 */
function readHdriFile(file) {
  const cached = fileCache.get(file);
  if (cached !== undefined) return cached;

  const task = readFile(new URL(`../assets/hdri/${file}`, import.meta.url));
  task.catch(() => fileCache.delete(file));
  fileCache.set(file, task);
  return task;
}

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
 * Create the read-only route that serves the packaged HDRIs.
 *
 * @returns {{
 *   kind: 'prefix',
 *   path: string,
 *   handler: (request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>,
 * }} A WebRoute for the host `webServer` service.
 */
export function createHdriRoute() {
  return {
    kind: 'prefix',
    path: HDRI_ROUTE,
    // The packaged HDRIs are CC0 and the whitelist above never reads a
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

      // Only the exact `<id>.hdr` names in the whitelist resolve. Percent
      // escapes are never decoded, so `..%2fpackage.json` stays a miss.
      const file = pathname.startsWith(HDRI_PREFIX) ? pathname.slice(HDRI_PREFIX.length) : '';
      if (!HDRI_FILES.has(file)) {
        sendText(response, 404, 'Unknown HDRI', {}, headOnly);
        return;
      }

      let body;
      try {
        body = await readHdriFile(file);
      } catch (error) {
        console.warn(`[dsh-3d-viewer] Could not read the packaged HDRI "${file}".`, error);
        sendText(response, 500, 'The packaged HDRI could not be read', {}, headOnly);
        return;
      }

      response.writeHead(200, {
        'content-type': HDRI_TYPE,
        'content-length': body.length,
        'cache-control': HDRI_CACHE_CONTROL,
      });
      if (headOnly) response.end();
      else response.end(body);
    },
  };
}

/**
 * Register the HDRI route once the composition provides a web server.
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
  });
}
