import * as React from 'react';
import { toBytes } from '../../core/bytes.js';
import { isGlbAddress, normalizeFormat } from '../../core/formats.js';
import {
  MODEL_LOAD_TIMEOUT_MS,
  formatBytesLimit,
  resolveMemoryBudgetProfile,
} from '../../core/limits.js';
import { ViewerError } from '../../scene/viewer-error.js';
import { fallbackTranslate } from '../primitives.js';
import { ViewerSurface } from './viewer-surface.js';
import { loadViewerRuntime } from '../lazy.js';
import { initialViewerSettings, persistViewerPreferences } from '../viewer-preferences.js';
import {
  modelViewCreationKey,
  normalizePluginSettings,
  resolveRenderEffects,
} from '../../plugin-settings.js';
import { usePluginSettings, useViewerLocale } from '../hooks.js';
import {
  disposeRetainedModelView,
  modelViewCacheKey,
  peekRetainedModelView,
  retainModelView,
  resumeModelViewRetention,
  takeRetainedModelView,
} from './model-view-cache.js';

const h = React.createElement;

function loadingState() {
  return { status: 'loading', failure: null, stats: null, clips: [] };
}

const VIEWER_ERROR_CODES = new Set(['webgl', 'context', 'scene', 'parse', 'timeout']);
const MAX_CONTEXT_LOSS_RETRIES = 2;
const directContentIds = new WeakMap();
let nextDirectContentId = 0;

/**
 * Give direct bytes/text content an identity that survives remounts while
 * changing whenever the caller supplies a different data object or text.
 *
 * @param {unknown} data Direct document content.
 * @returns {string} Stable content identity.
 */
function directContentCacheKey(data) {
  if (typeof data === 'string') return `text:${data}`;
  if (data !== null && (typeof data === 'object' || typeof data === 'function')) {
    let id = directContentIds.get(data);
    if (id === undefined) {
      nextDirectContentId += 1;
      id = nextDirectContentId;
      directContentIds.set(data, id);
    }
    return `object:${id}`;
  }
  return data === undefined ? '' : `${typeof data}:${String(data)}`;
}

/**
 * Scene and UI are separate bundles, so each has its own ViewerError class.
 * Match the stable name/code instead of relying on constructor identity.
 */
function viewerErrorCode(error) {
  if (error instanceof ViewerError) return error.code;
  if (error !== null
    && typeof error === 'object'
    && error.name === 'ViewerError'
    && VIEWER_ERROR_CODES.has(error.code)) {
    return error.code;
  }
  return 'scene';
}

function errorState(error) {
  return {
    status: 'error',
    failure: {
      code: viewerErrorCode(error),
      message: error instanceof Error ? error.message : String(error),
      detail: error instanceof Error ? (error.stack ?? error.message) : String(error),
      params: error !== null && typeof error === 'object' ? error.params : undefined,
    },
    stats: null,
    clips: [],
  };
}

function byteLengthOf(data) {
  try {
    return toBytes(data).byteLength;
  } catch {
    return typeof data === 'string' ? data.length : null;
  }
}

/**
 * @param {ReturnType<import('../../core/model.js').collectModelStats>} stats Model bounds.
 * @returns {boolean} Whether the bounds can safely position the camera and lighting.
 */
function hasFiniteBounds(stats) {
  if (stats === null || stats === undefined || stats.box?.isEmpty?.() === true) return false;
  const { center, size, maxDimension } = stats;
  if (!Number.isFinite(maxDimension)) return false;
  return Number.isFinite(center?.x) && Number.isFinite(center?.y) && Number.isFinite(center?.z)
    && Number.isFinite(size?.x) && Number.isFinite(size?.y) && Number.isFinite(size?.z);
}

/**
 * Push one settings snapshot into a live view.
 *
 * @param {ReturnType<typeof createSceneView>} view Live scene view.
 * @param {{ grid: boolean, autoRotate: boolean, wireframe: boolean, material: string, environment: string }} settings Desired settings.
 */
function applyViewSettings(view, settings) {
  view.setGrid(settings.grid);
  view.setMaterialPreset(settings.material);
  view.setEnvironment(settings.environment);
  view.setWireframe(settings.wireframe);
  view.setAutoRotate(settings.autoRotate);
}

/**
 * Right-Sidebar document body for one 3D model.
 *
 * Owns loading, lifecycle, and settings; rendering is delegated to the pure
 * `ViewerSurface`, which can be server-rendered without a WebGL context.
 *
 * @param {{
 *   format: 'fbx' | 'gltf' | 'obj' | 'stl' | 'dae',
 *   content?: { kind?: string, data?: Uint8Array | ArrayBuffer | string },
 *   renderer?: { revision?: number, loaded?: (version?: unknown) => void, failed?: () => void },
 *   loadBytes?: (address: string, signal: AbortSignal) => Promise<object>,
 *   resourceAddress?: string,
 *   readWorkspaceFile?: Function,
 *   getPluginSettings?: () => object,
 *   subscribePluginSettings?: (listener: () => void) => () => void,
 *   getLocale?: () => string | undefined,
 *   subscribeLocale?: (listener: () => void) => () => void,
 *   useTabInfo?: () => { tab?: { id?: string, signal?: AbortSignal } } | null,
 *   t?: (key: string, params?: Record<string, unknown>) => string,
 *   fallbackT?: (key: string, params?: Record<string, unknown>) => string,
 * }} props Model format, document content, workspace reader, and translator.
 */
function ModelViewer(props) {
  const format = normalizeFormat(props.format);
  const glb = format === 'gltf' && isGlbAddress(props.resourceAddress);
  const content = props.content;
  const pluginSettingsSource = typeof props.getPluginSettings === 'function'
    ? props.getPluginSettings
    : null;
  const renderer = content !== undefined && content !== null && content.kind === 'renderer'
    ? content
    : null;
  const t = props.t ?? props.fallbackT ?? fallbackTranslate;
  useViewerLocale(props.getLocale, props.subscribeLocale);
  const livePluginSettings = usePluginSettings(
    props.getPluginSettings,
    props.subscribePluginSettings,
  );
  const data = content !== undefined && content !== null
    && (content.kind === 'bytes' || content.kind === 'text')
    ? content.data
    : null;
  const directContentKey = data === null ? '' : directContentCacheKey(data);
  const tabInfo = typeof props.useTabInfo === 'function' ? props.useTabInfo() : null;
  const tab = tabInfo?.tab;
  const tabId = typeof tab?.id === 'string' ? tab.id : undefined;
  const tabSignal = tab?.signal;
  const contentRevision = content?.revision ?? null;
  const cacheKey = modelViewCacheKey({
    tabId,
    format,
    address: typeof props.resourceAddress === 'string' ? props.resourceAddress : null,
    revision: contentRevision,
    contentKey: directContentKey,
  });
  const creationKey = modelViewCreationKey(livePluginSettings);
  const [initialCached] = React.useState(() => {
    const cached = peekRetainedModelView(cacheKey, tabSignal);
    return cached?.creationKey === creationKey ? cached : null;
  });
  const initialReady = initialCached !== null
    && typeof initialCached.view?.attachHost === 'function'
    ? initialCached
    : null;

  const [runtime, setRuntime] = React.useState(() => initialReady === null
    ? loadingState()
    : {
      status: 'ready',
      failure: null,
      stats: initialReady.stats,
      clips: initialReady.view.animations,
      fileSize: initialReady.fileSize,
    });
  const [settings, setSettings] = React.useState(() => initialReady === null
    ? initialViewerSettings(livePluginSettings)
    : { ...initialReady.settings });
  const [attempt, setAttempt] = React.useState(0);
  const [environmentFailure, setEnvironmentFailure] = React.useState(null);
  const hostRef = React.useRef(null);
  const viewRef = React.useRef(null);
  const activeCacheKeyRef = React.useRef(cacheKey);
  const activeCreationKeyRef = React.useRef(creationKey);
  const skipSettingsEffectRef = React.useRef(false);
  const contextLossRetriesRef = React.useRef(0);
  const tRef = React.useRef(t);
  const settingsRef = React.useRef(settings);
  const readerRef = React.useRef(typeof props.readWorkspaceFile === 'function' ? props.readWorkspaceFile : null);
  const loadBytesRef = React.useRef(typeof props.loadBytes === 'function' ? props.loadBytes : null);
  const addressRef = React.useRef(typeof props.resourceAddress === 'string' ? props.resourceAddress : null);
  const pluginSettingsRef = React.useRef(pluginSettingsSource);

  tRef.current = t;
  settingsRef.current = settings;
  readerRef.current = typeof props.readWorkspaceFile === 'function' ? props.readWorkspaceFile : null;
  loadBytesRef.current = typeof props.loadBytes === 'function' ? props.loadBytes : null;
  addressRef.current = typeof props.resourceAddress === 'string' ? props.resourceAddress : null;
  pluginSettingsRef.current = typeof props.getPluginSettings === 'function'
    ? props.getPluginSettings
    : null;
  const rendererRef = React.useRef(renderer);
  rendererRef.current = renderer;
  activeCacheKeyRef.current = cacheKey;
  activeCreationKeyRef.current = creationKey;

  React.useEffect(() => {
    contextLossRetriesRef.current = 0;
    setEnvironmentFailure(null);
  }, [data, format, contentRevision]);

  React.useEffect(() => {
    const host = hostRef.current;
    if (host === null) return undefined;
    resumeModelViewRetention();

    const cached = cacheKey === null ? null : takeRetainedModelView(cacheKey, tabSignal);
    if (cached !== null) {
      if (cached.creationKey === creationKey && cached.view.attachHost(host)) {
        let retainable = true;
        const lifecycle = cached.lifecycle ?? { current: null };
        lifecycle.current = {
          onEnvironmentApplied: (id) => {
            if (settingsRef.current.environment === id) setEnvironmentFailure(null);
          },
          onEnvironmentError: (id) => {
            if (settingsRef.current.environment === id) setEnvironmentFailure(id);
          },
          onContextLost: () => {
            retainable = false;
            if (contextLossRetriesRef.current >= MAX_CONTEXT_LOSS_RETRIES) {
              setRuntime(errorState(new ViewerError('context', tRef.current('webglContextLost'))));
              return;
            }
            contextLossRetriesRef.current += 1;
            setEnvironmentFailure(null);
            setRuntime(loadingState());
            setAttempt((value) => value + 1);
          },
        };
        const cachedSettings = cached.settings ?? settingsRef.current;
        settingsRef.current = cachedSettings;
        skipSettingsEffectRef.current = true;
        setSettings(cachedSettings);
        applyViewSettings(cached.view, cachedSettings);
        cached.view.setRenderEffects?.(
          resolveRenderEffects(normalizePluginSettings(pluginSettingsRef.current?.())),
        );
        viewRef.current = cached.view;
        setRuntime({
          status: 'ready',
          failure: null,
          stats: cached.stats,
          clips: cached.view.animations,
          fileSize: cached.fileSize,
        });
        cached.view.paint();
        return () => {
          if (viewRef.current === cached.view) viewRef.current = null;
          lifecycle.current = null;
          cached.view.detachHost?.();
          if (retainable && activeCacheKeyRef.current === cacheKey) {
            retainModelView(cacheKey, {
              view: cached.view,
              assets: cached.assets,
              settings: settingsRef.current,
              stats: cached.stats,
              fileSize: cached.fileSize,
              creationKey,
              signal: tabSignal,
              lifecycle,
            });
          } else {
            disposeRetainedModelView({ view: cached.view, assets: cached.assets });
          }
        };
      }
      disposeRetainedModelView(cached);
    }

    let disposed = false;
    let model = null;
    let view = null;
    let assets = null;
    let runtime = null;
    const viewLifecycle = { current: null };
    let cacheable = false;
    let loadedStats = null;
    let loadedFileSize = null;
    let watchdog = 0;
    const startedAt = performance.now();
    const timeoutSeconds = Math.round(MODEL_LOAD_TIMEOUT_MS / 1000);
    const controller = new AbortController();
    const runtimePromise = loadViewerRuntime();
    const memory = resolveMemoryBudgetProfile(pluginSettingsRef.current?.());

    // Start the format chunk and the HDRI fetch as soon as the shared runtime
    // is available, while the root file is still being read.
    void runtimePromise.then((api) => {
      if (disposed) return;
      api.configureTextureWorkerCount?.(memory.textureWorkers);
      api.preloadModelFormat(format);
      api.prefetchEnvironment(settingsRef.current.environment);
    }).catch(() => {});

    // Release whatever the load produced, whichever stage it reached. A view
    // owns the model once it adopts the scene, so only one of them is disposed.
    const release = () => {
      if (view !== null) {
        view.dispose();
        view = null;
        viewRef.current = null;
      } else if (model !== null) {
        runtime?.disposeObject(model);
        model = null;
      }
      assets?.dispose();
      assets = null;
    };

    const stopWatchdog = () => {
      if (watchdog !== 0) {
        clearTimeout(watchdog);
        watchdog = 0;
      }
    };

    const settleFailure = (error) => {
      rendererRef.current?.failed?.(error);
      release();
      host.replaceChildren();
      viewRef.current = null;
      setRuntime(errorState(error));
    };

    const fail = (error) => {
      if (disposed) return;
      disposed = true;
      controller.abort();
      stopWatchdog();
      settleFailure(error);
    };

    const ensureActive = () => {
      if (!disposed) return true;
      release();
      return false;
    };

    const timeoutError = () => {
      const error = new ViewerError(
        'timeout',
        tRef.current('loadTimeout', { seconds: timeoutSeconds }),
      );
      error.params = { seconds: timeoutSeconds };
      return error;
    };

    const assertWithinDeadline = () => {
      if (performance.now() - startedAt > MODEL_LOAD_TIMEOUT_MS) {
        throw timeoutError();
      }
    };

    const failForTimeout = () => {
      if (disposed) return;
      fail(timeoutError());
    };

    watchdog = setTimeout(failForTimeout, MODEL_LOAD_TIMEOUT_MS);
    setRuntime((previous) => previous.status === 'loading' ? previous : loadingState());

    const run = async () => {
      if (disposed) return;

      try {
        let bytes = data;
        let bytesSize = null;
        let version;

        let loaded;
        try {
          if (bytes === null) {
            const loadBytes = loadBytesRef.current;
            const address = addressRef.current;
            if (typeof loadBytes !== 'function' || address === null) {
              throw new ViewerError('parse', 'The preview supplied no binary model content.');
            }

            const result = await loadBytes(address, controller.signal, {
              maxBytes: memory.modelFileBytes,
              cacheBytes: memory.documentCacheBytes,
            });
            if (disposed || controller.signal.aborted) return;
            if (result?.ok !== true) {
              throw new ViewerError('parse', result?.error?.message ?? 'The model file could not be read.');
            }

            bytes = result.value?.data ?? null;
            version = result.value?.version;
            if (bytes === null || bytes === undefined) {
              throw new ViewerError('parse', 'The workspace returned no model bytes.');
            }

            // Renderer-mode bodies own the read. End the Host's loading state
            // as soon as the bytes are here; the viewer's own overlay covers
            // parsing and building.
            rendererRef.current?.loaded?.(version);
          }

          bytesSize = byteLengthOf(bytes);
          if (bytesSize !== null && bytesSize > memory.modelFileBytes) {
            throw new ViewerError(
              'parse',
              `The model is ${formatBytesLimit(bytesSize)}; the preview limit is ${formatBytesLimit(memory.modelFileBytes)}.`,
            );
          }

          const api = await runtimePromise;
          if (disposed || controller.signal.aborted) return;
          runtime = api;

          loaded = await api.loadModelBytes(bytes, format, {
            resourceAddress: addressRef.current ?? undefined,
            readWorkspaceFile: readerRef.current ?? undefined,
            signal: controller.signal,
            textureMemoryBytes: memory.textureMemoryBytes,
            textureMaxDimension: memory.textureMaxDimension,
          });
        } catch (error) {
          if (disposed || controller.signal.aborted) return;
          throw new ViewerError(
            'parse',
            error instanceof Error ? error.message : String(error),
            error,
          );
        }

        if (disposed || controller.signal.aborted) {
          loaded.assets?.dispose();
          runtime?.disposeObject(loaded.object);
          return;
        }

        // Keep only the parsed graph from this point on. The source bytes are
        // no longer needed and may be hundreds of MiB; the read cache already
        // retains small files, while large files are intentionally not cached.
        bytes = null;
        model = loaded.object;
        assets = loaded.assets ?? null;
        assertWithinDeadline();

        // Count unique positions before the ready state is committed. A
        // deferred exact pass would make the HUD change after the first frame.
        const nextStats = runtime.collectModelStats(model);
        assertWithinDeadline();
        if (nextStats.renderables === 0 || nextStats.box?.isEmpty?.() === true) {
          stopWatchdog();
          release();
          if (!disposed) setRuntime({ status: 'empty', failure: null, stats: null, clips: [] });
          return;
        }
        if (!hasFiniteBounds(nextStats)) {
          throw new ViewerError('scene', tRef.current('renderFailed'));
        }

        const current = settingsRef.current;
        const pluginSettings = normalizePluginSettings(pluginSettingsRef.current?.());
        const renderEffects = resolveRenderEffects(pluginSettings);
        let textureDirty = false;
        assets?.onTextureLoad?.(() => {
          if (disposed) return;
          textureDirty = true;
          view?.invalidate();
        });
        viewLifecycle.current = {
          onEnvironmentApplied: (id) => {
            if (!disposed && settingsRef.current.environment === id) {
              setEnvironmentFailure(null);
            }
          },
          onEnvironmentError: (id) => {
            if (!disposed && settingsRef.current.environment === id) {
              setEnvironmentFailure(id);
            }
          },
          onContextLost: () => {
            if (disposed) return;
            cacheable = false;
            if (contextLossRetriesRef.current >= MAX_CONTEXT_LOSS_RETRIES) {
              fail(new ViewerError('context', tRef.current('webglContextLost')));
              return;
            }
            contextLossRetriesRef.current += 1;
            // A lost context is not repairable in place: its renderer,
            // post-processing targets, and PMREM cache all belong to that GPU
            // context. Re-run this effect to build a fresh view from the cached
            // model bytes instead of handing the stale renderer back to the pool.
            disposed = true;
            controller.abort();
            stopWatchdog();
            setRuntime(loadingState());
            setAttempt((value) => value + 1);
          },
        };
        view = runtime.createSceneView(host, model, nextStats, {
          ariaLabel: tRef.current('canvasLabel'),
          environment: current.environment,
          renderQuality: pluginSettings.renderQuality,
          msaaSamples: pluginSettings.msaaSamples,
          shadowMapSize: pluginSettings.shadowMapSize,
          toneMapping: renderEffects.toneMapping,
          exposure: renderEffects.exposure,
          ssao: renderEffects.ssao,
          textureMemoryBytes: memory.textureMemoryBytes,
          textureMaxDimension: memory.textureMaxDimension,
          onEnvironmentApplied: (id) => viewLifecycle.current?.onEnvironmentApplied?.(id),
          onEnvironmentError: (id) => viewLifecycle.current?.onEnvironmentError?.(id),
          onContextLost: () => viewLifecycle.current?.onContextLost?.(),
        });
        // The view owns the model from here on; disposing the view disposes it.
        model = null;
        assertWithinDeadline();
        if (textureDirty) view.invalidate();
        applyViewSettings(view, current);

        if (!ensureActive()) return;

        // Wait for the IBL before the first visible frame. The environment is
        // the dominant light source for PBR materials; painting before it
        // arrives makes the first frame look unlit. A failed fetch resolves
        // this promise through onError, so the key light is still available.
        await view.environmentReady;
        assertWithinDeadline();

        if (!ensureActive()) return;

        await view.warmup();
        assertWithinDeadline();
        if (!ensureActive()) return;

        // Settings may change while the environment or shaders are still
        // loading, when viewRef is not published yet. Apply the latest effects
        // before the first visible frame so those changes are not skipped.
        view.setRenderEffects?.(
          resolveRenderEffects(normalizePluginSettings(pluginSettingsRef.current?.())),
        );
        assertWithinDeadline();
        // Paint the first visible frame from warm programs, with IBL in place.
        view.paint();

        if (!ensureActive()) return;

        viewRef.current = view;
        loadedStats = nextStats;
        loadedFileSize = bytesSize;
        cacheable = true;
        stopWatchdog();
        setRuntime({
          status: 'ready',
          failure: null,
          stats: nextStats,
          clips: view.animations,
          fileSize: bytesSize,
        });
      } catch (error) {
        if (disposed || controller.signal.aborted) return;

        stopWatchdog();
        // createSceneView appends its canvas before it can fail; never leave a
        // half-initialized stage behind. A superseded effect must not clear the
        // replacement viewer's canvas (its cleanup already ran).
        settleFailure(error);
      }
    };

    // The initial loading surface is already committed and painted before this
    // effect runs; starting immediately saves a timer turn and still leaves the
    // overlay in the DOM for slow parses.
    void run();

    return () => {
      disposed = true;
      controller.abort();
      stopWatchdog();
      if (view !== null
        && cacheable
        && cacheKey !== null
        && activeCacheKeyRef.current === cacheKey
        && activeCreationKeyRef.current === creationKey) {
        const retainedView = view;
        const retainedAssets = assets;
        viewLifecycle.current = null;
        retainedView.detachHost?.();
        view = null;
        assets = null;
        if (viewRef.current === retainedView) viewRef.current = null;
        retainModelView(cacheKey, {
          view: retainedView,
          assets: retainedAssets,
          settings: settingsRef.current,
          stats: loadedStats,
          fileSize: loadedFileSize,
          creationKey,
          signal: tabSignal,
          lifecycle: viewLifecycle,
        });
        return;
      }
      viewLifecycle.current = null;
      release();
    };
  }, [data, attempt, format, contentRevision, cacheKey, tabSignal, creationKey]);

  React.useEffect(() => {
    const view = viewRef.current;
    if (view !== null) view.setRenderEffects?.(resolveRenderEffects(livePluginSettings));
  }, [livePluginSettings]);

  React.useEffect(() => {
    const view = viewRef.current;
    if (view !== null && !skipSettingsEffectRef.current) applyViewSettings(view, settings);
    skipSettingsEffectRef.current = false;
  }, [settings]);

  const updateSettings = (patch) => {
    if (patch.environment !== undefined) setEnvironmentFailure(null);
    setSettings((previous) => {
      const next = { ...previous, ...patch };
      persistViewerPreferences(pluginSettingsRef.current?.(), next);
      return next;
    });
  };

  const retry = () => {
    contextLossRetriesRef.current = 0;
    setEnvironmentFailure(null);
    setRuntime(loadingState());
    setAttempt((value) => value + 1);
  };

  return h(ViewerSurface, {
    format,
    glb,
    appearanceTheme: livePluginSettings.appearanceTheme,
    t,
    view: viewRef.current,
    settings,
    environmentFailure,
    runtime,
    hostRef,
    onSettingsChange: updateSettings,
    onRetry: retry,
  });
}

/**
 * Build a viewer component bound to one document format.
 *
 * @param {'fbx' | 'gltf' | 'obj' | 'stl' | 'dae'} format Registered format name.
 * @returns {(props: object) => unknown} Slot body component.
 */
function createViewer(format) {
  function Viewer(props) {
    return h(ModelViewer, { ...props, format });
  }
  return Viewer;
}

/** FBX document body. */
export const FbxViewer = createViewer('fbx');

/** OBJ document body. */
const ObjViewer = createViewer('obj');

/** glTF / GLB document body. */
const GltfViewer = createViewer('gltf');

/** STL document body. */
const StlViewer = createViewer('stl');

/** COLLADA document body. */
const DaeViewer = createViewer('dae');

/** Slot bodies keyed by the format registry id. */
export const VIEWER_COMPONENTS = Object.freeze({
  fbx: FbxViewer,
  obj: ObjViewer,
  gltf: GltfViewer,
  stl: StlViewer,
  dae: DaeViewer,
});
