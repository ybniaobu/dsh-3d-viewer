import { FORMAT_ENTRIES } from './core/formats.js';
import { TEXTURE_FORMAT_ENTRIES } from './core/texture-formats.js';
import { asyncChunk } from './core/chunk-require.js';
import { clearDocumentBytesCache, readDocumentBytes } from './client/document-bytes.js';
import { createLazyModelViewer } from './ui/model/lazy-model-viewer.js';
import { createLazyTextureViewer } from './ui/texture/lazy-texture-viewer.js';
import { createLazyPluginSettingsPage } from './ui/settings/lazy-settings-page.js';
import { en } from './ui/dictionaries/en.js';
import { zh } from './ui/dictionaries/zh.js';
import { setFormatLocale } from './ui/primitives.js';
import { loadViewerRuntime } from './ui/viewer-runtime.js';
import { SETTINGS_ENTRY_ID, normalizePluginSettings } from './plugin-settings.js';

const NS = 'dsh3dViewer';
const BODY_SLOT = 'sidebar.right.tab.document';
const CACHE_CLEANUP_KEY = '__DSH3D_VIEWER_CACHE_CLEANUPS__';
const STYLE_RETRY_LIMIT = 3;
const STYLE_RETRY_DELAY_MS = 1500;
const EXTRA_LOCALE_CHUNKS = Object.freeze({
  de: './client.locales.de.js',
  es: './client.locales.es.js',
  fr: './client.locales.fr.js',
  ja: './client.locales.ja.js',
  pt: './client.locales.pt.js',
  ru: './client.locales.ru.js',
});

export const inject = [
  'documentPreviews',
  'slots',
  'locale',
  'remote',
  'remote:workspaceFiles',
  'configForms',
];

function hasAsyncLoader() {
  const loader = globalThis.__DSH3DV_REQUIRE__;
  return loader !== undefined && typeof loader.async === 'function';
}

/**
 * Release module-level caches, including lazy chunks that registered a cleanup.
 *
 * @returns {void}
 */
function clearViewerCaches() {
  clearDocumentBytesCache();
  const cleanups = globalThis[CACHE_CLEANUP_KEY];
  if (cleanups instanceof Set) {
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        // A cache cleanup must not keep the plugin from deactivating.
      }
    }
  }
}

/**
 * Load and inject the shared viewer stylesheet once per activation.
 *
 * @param {{ active: boolean, stylePromise: Promise<HTMLStyleElement | null> | null, styleElement: HTMLStyleElement | null }} activation Activation state.
 * @returns {Promise<HTMLStyleElement | null>} Injected style element, if any.
 */
function loadStyleSheet(activation) {
  if (!hasAsyncLoader() || typeof document === 'undefined') return Promise.resolve(null);
  if (activation.styleElement !== null) return Promise.resolve(activation.styleElement);
  if (activation.stylePromise === null) {
    activation.styleAttempts += 1;
    const task = asyncChunk('./client.ui.styles.js')
      .then((module) => {
        if (!activation.active || typeof module.CSS !== 'string' || module.CSS.length === 0) {
          return null;
        }
        const style = document.createElement('style');
        style.dataset.dsh3dViewer = 'styles';
        style.textContent = module.CSS;
        document.head.append(style);
        activation.styleElement = style;
        if (activation.styleRetryTimer !== null) {
          clearTimeout(activation.styleRetryTimer);
          activation.styleRetryTimer = null;
        }
        return style;
      })
      .catch((error) => {
        console.warn('[dsh-3d-viewer] Could not load viewer styles.', error);
        if (activation.stylePromise === task) activation.stylePromise = null;
        if (activation.active
          && activation.styleAttempts < STYLE_RETRY_LIMIT
          && activation.styleRetryTimer === null) {
          activation.styleRetryTimer = setTimeout(() => {
            activation.styleRetryTimer = null;
            if (activation.active) void loadStyleSheet(activation);
          }, STYLE_RETRY_DELAY_MS);
        }
        return null;
      });
    activation.stylePromise = task;
  }
  return activation.stylePromise;
}

/**
 * Load one non-baseline locale dictionary on demand and register it.
 *
 * English and Chinese stay in the entry bundle: English is DSH's fallback and
 * both are cheap enough to keep available before the first render. Other
 * languages are loaded only when selected.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx Owning Client context.
 * @param {string} locale Active locale id.
 * @param {{ active: boolean, localeRegistrations: Map<string, () => void>, localeLoadPromises: Map<string, Promise<void>> }} activation Activation state.
 * @returns {Promise<void>} Resolves after the dictionary is registered.
 */
async function ensureLocaleDictionary(ctx, locale, activation) {
  const spec = EXTRA_LOCALE_CHUNKS[locale];
  if (!activation.active
    || spec === undefined
    || activation.localeRegistrations.has(locale)
    || !hasAsyncLoader()) return;
  const pending = activation.localeLoadPromises.get(locale);
  if (pending !== undefined) return pending;

  const task = (async () => {
    try {
      const module = await asyncChunk(spec);
      if (!activation.active) return;
      const dictionary = module[locale];
      if (dictionary === undefined || activation.localeRegistrations.has(locale)) return;
      activation.localeRegistrations.set(locale, ctx.locale.register(NS, locale, dictionary));
    } catch (error) {
      console.warn(`[dsh-3d-viewer] Could not load the "${locale}" locale.`, error);
    } finally {
      if (activation.localeLoadPromises.get(locale) === task) {
        activation.localeLoadPromises.delete(locale);
      }
    }
  })();
  activation.localeLoadPromises.set(locale, task);
  return task;
}

/**
 * Register one document format and its right-Sidebar view body.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx Owning Client context.
 * @param {(key: string) => string} t Namespace-bound translator.
 * @param {import('./core/formats.js').FormatDefinition | import('./core/texture-formats.js').TextureFormatDefinition} entry Format definition.
 * @param {(props: object) => unknown} component Slot body component.
 * @param {() => object} getPluginSettings Reads the current DSH plugin configuration.
 * @param {(listener: () => void) => () => void} subscribePluginSettings Subscribes to DSH plugin configuration changes.
 * @param {() => string | undefined} getLocale Reads the active DSH locale.
 * @param {((listener: () => void) => () => void) | undefined} subscribeLocale Subscribes to DSH locale changes.
 */
function registerPreview(
  ctx,
  t,
  entry,
  component,
  getPluginSettings,
  subscribePluginSettings,
  getLocale,
  subscribeLocale,
) {

  ctx.effect(() => ctx.documentPreviews.register({
    id: entry.id,
    extensions: [...entry.extensions],
    binaryExtensions: [...entry.extensions],
    priority: 'extension',
    title: () => t(entry.titleKey),
    loading: 'renderer',
    wrap: false,
  }), `dsh-3d-viewer: ${entry.label} document preview`);

  ctx.effect(() => ctx.slots.inject(BODY_SLOT, () => ctx.slots.register({
    name: BODY_SLOT,
    key: entry.id,
    locale: NS,
    inject: () => ({
      fallbackT: t,
      readWorkspaceFile: async (address, path, options) => {
        const runtime = await loadViewerRuntime();
        return runtime.readWorkspaceFile(ctx.remote, address, path, options);
      },
      loadBytes: (address, signal, options) => readDocumentBytes(ctx, address, signal, options),
      getPluginSettings,
      subscribePluginSettings,
      getLocale,
      subscribeLocale,
    }),
  }, component)), `dsh-3d-viewer: ${entry.label} viewer body`);
}

/**
 * Register the model and standalone texture document renderers and their view
 * bodies in the right Sidebar.
 *
 * Formats come from the shared registries, so registration, badges, and viewer
 * components cannot drift apart.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx Owning Client context.
 * @returns {Promise<void>} Resolves after the initial locale and styles load.
 */
export async function apply(ctx) {
  const t = ctx.locale.bind(NS);
  const pluginConfigForm = ctx.configForms.get(SETTINGS_ENTRY_ID);
  const getPluginSettings = () => normalizePluginSettings(pluginConfigForm.getSnapshot().value);
  const subscribePluginSettings = (listener) => pluginConfigForm.subscribe(listener);
  const getLocale = () => ctx.locale.getLocale?.().active;
  const subscribeLocale = typeof ctx.locale.subscribe === 'function'
    ? (listener) => ctx.locale.subscribe(listener)
    : undefined;
  const activation = {
    active: true,
    stylePromise: null,
    styleRetryTimer: null,
    styleAttempts: 0,
    styleElement: null,
    localeRegistrations: new Map(),
    localeLoadPromises: new Map(),
  };

  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-3d-viewer: dictionaries');
  ctx.effect(() => () => {
    activation.active = false;
    for (const dispose of activation.localeRegistrations.values()) dispose();
    activation.localeRegistrations.clear();
    activation.localeLoadPromises.clear();
    activation.styleElement?.remove();
    activation.styleElement = null;
    activation.stylePromise = null;
    if (activation.styleRetryTimer !== null) {
      clearTimeout(activation.styleRetryTimer);
      activation.styleRetryTimer = null;
    }
    activation.styleAttempts = 0;
    clearViewerCaches();
  }, 'dsh-3d-viewer: lazy assets');

  if (typeof ctx.locale.subscribe === 'function') {
    ctx.effect(() => ctx.locale.subscribe(() => {
      const active = ctx.locale.getLocale?.().active;
      if (typeof active === 'string') {
        setFormatLocale(active);
        void ensureLocaleDictionary(ctx, active, activation);
      }
    }), 'dsh-3d-viewer: locale changes');
  }

  const active = ctx.locale.getLocale?.().active;
  if (!activation.active) return;
  if (typeof active === 'string') {
    setFormatLocale(active);
    void ensureLocaleDictionary(ctx, active, activation);
  }

  for (const entry of FORMAT_ENTRIES) {
    registerPreview(
      ctx,
      t,
      entry,
      createLazyModelViewer(entry.format),
      getPluginSettings,
      subscribePluginSettings,
      getLocale,
      subscribeLocale,
    );
  }
  for (const entry of TEXTURE_FORMAT_ENTRIES) {
    registerPreview(
      ctx,
      t,
      entry,
      createLazyTextureViewer(entry.format),
      getPluginSettings,
      subscribePluginSettings,
      getLocale,
      subscribeLocale,
    );
  }
  ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
    name: 'plugins.bundle.config',
    key: SETTINGS_ENTRY_ID,
    locale: NS,
    inject: () => ({ pluginConfigForm }),
  }, createLazyPluginSettingsPage())), 'dsh-3d-viewer: plugin settings page');
  void loadStyleSheet(activation);
}
