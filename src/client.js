import { FORMAT_ENTRIES } from './core/formats.js';
import { TEXTURE_FORMAT_ENTRIES } from './core/texture-formats.js';
import { asyncChunk } from './core/chunk-require.js';
import { readDocumentBytes } from './client/document-bytes.js';
import { VIEWER_COMPONENTS } from './ui/model/model-viewer.js';
import { createLazyTextureViewer } from './ui/texture/lazy-texture-viewer.js';
import { en } from './ui/dictionaries/en.js';
import { zh } from './ui/dictionaries/zh.js';
import { loadViewerRuntime } from './ui/viewer-runtime.js';

const NS = 'dsh3dViewer';
const BODY_SLOT = 'sidebar.right.tab.document';
const EXTRA_LOCALE_CHUNKS = Object.freeze({
  de: './client.locales.de.js',
  es: './client.locales.es.js',
  fr: './client.locales.fr.js',
  ja: './client.locales.ja.js',
  pt: './client.locales.pt.js',
  ru: './client.locales.ru.js',
});

export const inject = ['documentPreviews', 'slots', 'locale', 'remote', 'remote.workspaceFiles'];

function hasAsyncLoader() {
  const loader = globalThis.__DSH3DV_REQUIRE__;
  return loader !== undefined && typeof loader.async === 'function';
}

/**
 * Load and inject the shared viewer stylesheet once per activation.
 *
 * @param {{ active: boolean, stylePromise: Promise<HTMLStyleElement | null> | null, styleElement: HTMLStyleElement | null }} activation Activation state.
 * @returns {Promise<HTMLStyleElement | null>} Injected style element, if any.
 */
function loadStyleSheet(activation) {
  if (!hasAsyncLoader() || typeof document === 'undefined') return Promise.resolve(null);
  if (activation.stylePromise === null) {
    activation.stylePromise = asyncChunk('./client.ui.styles.js')
      .then((module) => {
        if (!activation.active || typeof module.CSS !== 'string' || module.CSS.length === 0) {
          return null;
        }
        const style = document.createElement('style');
        style.dataset.dsh3dViewer = 'styles';
        style.textContent = module.CSS;
        document.head.append(style);
        activation.styleElement = style;
        return style;
      })
      .catch((error) => {
        console.warn('[dsh-3d-viewer] Could not load viewer styles.', error);
        return null;
      });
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
 */
function registerPreview(ctx, t, entry, component) {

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
      loadBytes: (address, signal) => readDocumentBytes(ctx, address, signal),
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
  const activation = {
    active: true,
    stylePromise: null,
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
  }, 'dsh-3d-viewer: lazy assets');

  if (typeof ctx.locale.subscribe === 'function') {
    ctx.effect(() => ctx.locale.subscribe(() => {
      const active = ctx.locale.getLocale?.().active;
      if (typeof active === 'string') void ensureLocaleDictionary(ctx, active, activation);
    }), 'dsh-3d-viewer: locale changes');
  }

  const active = ctx.locale.getLocale?.().active;
  await Promise.all([
    typeof active === 'string'
      ? ensureLocaleDictionary(ctx, active, activation)
      : Promise.resolve(),
    loadStyleSheet(activation),
  ]);
  if (!activation.active) return;

  for (const entry of FORMAT_ENTRIES) {
    registerPreview(ctx, t, entry, VIEWER_COMPONENTS[entry.format]);
  }
  for (const entry of TEXTURE_FORMAT_ENTRIES) {
    registerPreview(ctx, t, entry, createLazyTextureViewer(entry.format));
  }
}