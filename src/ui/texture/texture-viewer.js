import * as React from 'react';
import { TEXTURE_FORMATS } from '../../core/texture-formats.js';
import { StatusOverlay } from '../chrome.js';
import { fallbackTranslate } from '../primitives.js';
import { resolveMemoryBudgetProfile } from '../../core/limits.js';
import { resizeTextureImage } from '../../core/texture-image.js';
import { ALL_TEXTURE_CHANNELS, textureChannels } from '../../core/texture-channels.js';
import {
  acquireCachedPreview,
  getCachedPreview,
  previewCacheKey,
  releaseCachedPreview,
  setCachedPreview,
  trimTexturePreviewCache,
} from './texture-preview-cache.js';
import {
  contextFor,
  drawPreviewImage,
  drawTexture,
  zoomAtCenter,
} from './texture-canvas.js';
import {
  decodeTexturePreview,
  readTextureSource,
  readTextureVersion,
} from './texture-preview-loader.js';
import { extractChannelImage } from './texture-channel-image.js';
import { usePluginSettings, useViewerLocale } from '../hooks.js';
const h = React.createElement;
const MAX_TEXTURE_ZOOM = 16;
const KEY_ZOOM_FACTOR = 1.25;
const KEY_PAN_STEP = 40;
// Capturing a WebGL preview reads the canvas back into a full CPU ImageData.
// Keep that one-time cost and cached copy bounded for large TGA/EXR/HDR files.
const MAX_GL_PREVIEW_CACHE_BYTES = 16 * 1024 * 1024;
const CHANNEL_OPTIONS = Object.freeze([
  ['rgba', 'RGBA'],
  ['r', 'R'],
  ['g', 'G'],
  ['b', 'B'],
  ['a', 'A'],
]);
const CANVAS_STYLE = Object.freeze({
  visible: Object.freeze({ visibility: 'visible' }),
  hidden: Object.freeze({ visibility: 'hidden' }),
});

/**
 * Run work while the browser is idle, with a timer fallback.
 *
 * @param {() => void | Promise<void>} callback Work to schedule.
 * @returns {void}
 */
function scheduleIdle(callback) {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(callback, { timeout: 2000 });
  } else {
    setTimeout(callback, 0);
  }
}

function loadingState() {
  return {
    status: 'loading',
    failure: null,
    width: 0,
    height: 0,
    bits: 0,
    channels: ALL_TEXTURE_CHANNELS,
  };
}

/**
 * Standalone TGA/EXR/HDR preview body.
 *
 * @param {{
 *   format: 'tga' | 'dds' | 'exr' | 'hdr' | 'tiff' | 'png' | 'jpeg' | 'webp' | 'bmp',
 *   content?: { kind?: string, data?: Uint8Array | ArrayBuffer | string },
 *   renderer?: { revision?: number, loaded?: (version?: unknown) => void, failed?: () => void },
 *   loadBytes?: (address: string, signal: AbortSignal) => Promise<object>,
 *   resourceAddress?: string,
 *   getPluginSettings?: () => object,
 *   subscribePluginSettings?: (listener: () => void) => () => void,
 *   getLocale?: () => string | undefined,
 *   subscribeLocale?: (listener: () => void) => () => void,
 *   t?: (key: string, params?: Record<string, unknown>) => string,
 *   fallbackT?: (key: string, params?: Record<string, unknown>) => string,
 * }} props Texture format, document content, and translator.
 */
function TextureViewer(props) {
  const format = props.format;
  useViewerLocale(props.getLocale, props.subscribeLocale);
  const pluginSettings = usePluginSettings(
    props.getPluginSettings,
    props.subscribePluginSettings,
  );
  const content = props.content;
  const renderer = content !== undefined && content !== null && content.kind === 'renderer'
    ? content
    : null;
  const directData = content !== undefined && content !== null
    && (content.kind === 'bytes' || content.kind === 'text')
    ? content.data
    : null;
  const t = props.t ?? props.fallbackT ?? fallbackTranslate;
  const [state, setState] = React.useState(loadingState);
  const [attempt, setAttempt] = React.useState(0);
  const [zoomed, setZoomed] = React.useState(false);
  const [flipY, setFlipY] = React.useState(false);
  const [channel, setChannel] = React.useState('rgba');
  const [dragging, setDragging] = React.useState(false);
  const canvasRef = React.useRef(null);
  const stageRef = React.useRef(null);
  const dragRef = React.useRef(null);
  const imageRef = React.useRef(null);
  const bitmapOwnedRef = React.useRef(false);
  const cachedLeaseRef = React.useRef(null);
  const glPreviewRef = React.useRef(null);
  const sourceCanvasRef = React.useRef(null);
  const sourceImageRef = React.useRef(null);
  const flipYRef = React.useRef(false);
  const channelRef = React.useRef('rgba');
  const channelImageRef = React.useRef(null);
  const cacheTokenRef = React.useRef(0);
  const viewRafRef = React.useRef(0);
  const pendingViewRef = React.useRef(null);
  if (pendingViewRef.current === null) {
    pendingViewRef.current = { kind: '', x: 0, y: 0, delta: 0 };
  }
  const viewRef = React.useRef(null);
  if (viewRef.current === null) {
    viewRef.current = { scale: 1, x: 0, y: 0 };
  }
  const lastTransformRef = React.useRef({ x: Number.NaN, y: Number.NaN, scale: Number.NaN });
  const lastZoomPercentRef = React.useRef(-1);
  const zoomedRef = React.useRef(false);
  const zoomLabelRef = React.useRef(null);
  const loadBytesRef = React.useRef(typeof props.loadBytes === 'function' ? props.loadBytes : null);
  const addressRef = React.useRef(typeof props.resourceAddress === 'string' ? props.resourceAddress : null);
  const rendererRef = React.useRef(renderer);
  const {
    previewCacheBytes: previewBudget,
    documentCacheBytes,
    textureMaxDimension,
    textureWorkers,
  } = resolveMemoryBudgetProfile(pluginSettings);

  loadBytesRef.current = typeof props.loadBytes === 'function' ? props.loadBytes : null;
  addressRef.current = typeof props.resourceAddress === 'string' ? props.resourceAddress : null;
  rendererRef.current = renderer;

  // High-frequency pan/zoom stays outside React state. Writing the transform
  // and zoom label directly avoids a new state object on every animation frame;
  // React only re-renders when the zoomed flag crosses 1x.
  const applyView = () => {
    const current = viewRef.current;
    const canvas = canvasRef.current;
    if (canvas !== null) {
      const previous = lastTransformRef.current;
      if (previous.x !== current.x || previous.y !== current.y || previous.scale !== current.scale) {
        canvas.style.transform = `translate3d(${current.x}px, ${current.y}px, 0) scale(${current.scale})`;
        previous.x = current.x;
        previous.y = current.y;
        previous.scale = current.scale;
      }
    }
    const zoomPercent = Math.round(current.scale * 100);
    if (zoomLabelRef.current !== null && zoomPercent !== lastZoomPercentRef.current) {
      lastZoomPercentRef.current = zoomPercent;
      zoomLabelRef.current.textContent = `${zoomPercent}%`;
    }
    const nextZoomed = current.scale > 1.001;
    if (nextZoomed !== zoomedRef.current) {
      zoomedRef.current = nextZoomed;
      setZoomed(nextZoomed);
    }
  };

  const resetView = () => {
    const current = viewRef.current;
    current.scale = 1;
    current.x = 0;
    current.y = 0;
    applyView();
  };

  React.useEffect(() => {
    flipYRef.current = flipY;
  }, [flipY]);

  React.useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    const loadOptions = { cacheBytes: documentCacheBytes };
    trimTexturePreviewCache(previewBudget);

    const run = async () => {
      const cacheToken = (cacheTokenRef.current += 1);
      flipYRef.current = false;
      setState((previous) => (previous.status === 'loading' ? previous : loadingState()));
      resetView();
      setFlipY(false);
      setChannel('rgba');
      channelRef.current = 'rgba';
      channelImageRef.current = null;
      glPreviewRef.current?.dispose();
      glPreviewRef.current = null;
      if (bitmapOwnedRef.current) {
        imageRef.current?.close?.();
        bitmapOwnedRef.current = false;
      }
      if (cachedLeaseRef.current !== null) {
        releaseCachedPreview(cachedLeaseRef.current);
        cachedLeaseRef.current = null;
      }
      imageRef.current = null;
      sourceImageRef.current = null;
      try {
        const activeRenderer = rendererRef.current;
        const showReady = (width, height, bits, channels) => {
          resetView();
          setFlipY(false);
          setChannel('rgba');
          channelRef.current = 'rgba';
          channelImageRef.current = null;
          setState({ status: 'ready', failure: null, width, height, bits, channels });
        };
        const displayCached = (cached, cachedVersion) => {
          if (disposed || controller.signal.aborted) {
            releaseCachedPreview(cached);
            return;
          }
          imageRef.current = cached.image;
          bitmapOwnedRef.current = false;
          cachedLeaseRef.current = cached;
          try {
            drawPreviewImage(canvasRef.current, cached.image);
            glPreviewRef.current = null;
            sourceImageRef.current = null;
            activeRenderer?.loaded?.(cachedVersion);
            showReady(
              cached.width,
              cached.height,
              cached.bits,
              cached.channels ?? ALL_TEXTURE_CHANNELS,
            );
          } catch (error) {
            releaseCachedPreview(cached);
            cachedLeaseRef.current = null;
            imageRef.current = null;
            bitmapOwnedRef.current = false;
            throw error;
          }
        };

        let version;
        let cacheKey = null;
        const cachedForVersion = () => {
          if (version === undefined || activeRenderer === null || addressRef.current === null) {
            return null;
          }
          cacheKey = previewCacheKey(
            addressRef.current,
            version,
            format,
            textureMaxDimension,
          );
          return acquireCachedPreview(cacheKey, previewBudget);
        };
        if (activeRenderer !== null && addressRef.current !== null) {
          version = await readTextureVersion({
            renderer: activeRenderer,
            loadBytes: loadBytesRef.current,
            address: addressRef.current,
            signal: controller.signal,
            loadOptions,
          });
          if (disposed || controller.signal.aborted) return;
          const cached = cachedForVersion();
          if (cached !== null) {
            displayCached(cached, version);
            return;
          }
        }

        const {
          bytes,
          version: preparedVersion,
          transferable,
        } = await readTextureSource({
          directData,
          renderer: activeRenderer,
          loadBytes: loadBytesRef.current,
          address: addressRef.current,
          signal: controller.signal,
          loadOptions,
        });
        let cached = null;
        if (preparedVersion !== undefined && preparedVersion !== version) {
          version = preparedVersion;
          cached = cachedForVersion();
        } else if (version === undefined) {
          version = preparedVersion;
          if (version !== undefined) cached = cachedForVersion();
        }
        if (cached !== null) {
          displayCached(cached, version);
          return;
        }

        // Channel availability comes from the source header. Compute it before
        // decoding because the worker path may transfer and detach the buffer.
        const channels = textureChannels(format, bytes);
        const decoded = await decodeTexturePreview(
          format,
          bytes,
          controller.signal,
          { transfer: transferable, workers: textureWorkers },
        );
        if (disposed || controller.signal.aborted) {
          if (decoded.kind === 'raster') decoded.preview.image.close?.();
          else decoded.texture.dispose();
          return;
        }

        if (decoded.kind === 'raster') {
          const preview = decoded.preview;
          try {
            const limited = resizeTextureImage(preview.image, textureMaxDimension);
            if (limited.resized) {
              preview.image.close?.();
              preview.image = limited.image;
              preview.width = limited.width;
              preview.height = limited.height;
            }
            bitmapOwnedRef.current = true;
            imageRef.current = preview.image;
            glPreviewRef.current = null;
            sourceImageRef.current = null;
            drawPreviewImage(canvasRef.current, preview.image);
            activeRenderer?.loaded?.(version);
            showReady(preview.width, preview.height, 8, channels);

            if (cacheKey !== null
              && preview.width * preview.height * 4 <= previewBudget) {
              scheduleIdle(async () => {
                if (disposed || controller.signal.aborted || cacheTokenRef.current !== cacheToken) {
                  return;
                }
                if (getCachedPreview(cacheKey) !== null) return;
                let copy;
                try {
                  copy = await createImageBitmap(preview.image);
                } catch {
                  return;
                }
                if (disposed || controller.signal.aborted || cacheTokenRef.current !== cacheToken) {
                  copy.close?.();
                  return;
                }
                if (getCachedPreview(cacheKey) !== null) {
                  copy.close?.();
                  return;
                }
                const retained = setCachedPreview(cacheKey, {
                  image: copy,
                  width: preview.width,
                  height: preview.height,
                  bits: 8,
                  channels,
                  bytes: preview.width * preview.height * 4,
                  dispose: () => copy.close?.(),
                }, previewBudget);
                if (!retained) copy.close?.();
              });
            }
            return;
          } catch (error) {
            preview.image.close?.();
            bitmapOwnedRef.current = false;
            throw error;
          }
        }

        const { texture, runtime } = decoded;
        let info;
        try {
          const limited = resizeTextureImage(texture.image, textureMaxDimension);
          if (limited.resized) {
            texture.image = limited.image;
            texture.needsUpdate = true;
          }
          info = drawTexture(canvasRef.current, texture, runtime);
        } finally {
          texture.dispose();
        }
        imageRef.current = info.image ?? null;
        glPreviewRef.current = info.glPreview ?? null;
        sourceImageRef.current = null;
        activeRenderer?.loaded?.(version);
        showReady(info.width, info.height, info.bits, channels);

        if (cacheKey !== null && info.image !== null && info.image !== undefined) {
          setCachedPreview(cacheKey, {
            image: info.image,
            width: info.width,
            height: info.height,
            bits: info.bits,
            channels,
          }, previewBudget);
        } else if (cacheKey !== null
          && info.image === undefined
          && info.width * info.height * 4 <= Math.min(
            previewBudget,
            MAX_GL_PREVIEW_CACHE_BYTES,
          )) {
          const capture = () => {
            if (disposed || controller.signal.aborted || cacheTokenRef.current !== cacheToken) return;
            if (flipYRef.current || channelRef.current !== 'rgba'
              || glPreviewRef.current !== info.glPreview) return;
            if (getCachedPreview(cacheKey) !== null) return;
            try {
              const canvas = canvasRef.current;
              if (canvas === null) return;
              const image = contextFor(canvas).getImageData(0, 0, info.width, info.height);
              setCachedPreview(cacheKey, {
                image,
                width: info.width,
                height: info.height,
                bits: info.bits,
                channels,
              }, previewBudget);
            } catch {
              // Cache capture is best-effort; the preview is already visible.
            }
          };
          scheduleIdle(capture);
        }
      } catch (error) {
        if (disposed || controller.signal.aborted) return;
        rendererRef.current?.failed?.(error);
        setState({
          status: 'error',
          failure: {
            code: 'texture',
            message: error instanceof Error ? error.message : String(error),
            detail: error instanceof Error ? (error.stack ?? error.message) : String(error),
          },
          width: 0,
          height: 0,
          bits: 0,
          channels: ALL_TEXTURE_CHANNELS,
        });
      }
    };

    void run();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [
    attempt,
    directData,
    format,
    renderer?.revision,
    previewBudget,
    documentCacheBytes,
    textureMaxDimension,
    textureWorkers,
  ]);

  React.useEffect(() => {
    channelRef.current = channel;
    if (state.status !== 'ready') return;
    if (glPreviewRef.current !== null) {
      glPreviewRef.current.render(flipY, channel);
      return;
    }
    const base = imageRef.current;
    if (base === null) return;
    if (channel === 'rgba') {
      channelImageRef.current = null;
      drawPreviewImage(canvasRef.current, base, flipY, sourceCanvasRef, sourceImageRef);
      return;
    }
    const cached = channelImageRef.current;
    let image;
    if (cached !== null && cached.source === base && cached.channel === channel) {
      image = cached.image;
    } else {
      try {
        image = extractChannelImage(base, channel);
        channelImageRef.current = { source: base, channel, image };
      } catch {
        image = base;
      }
    }
    drawPreviewImage(canvasRef.current, image, flipY, sourceCanvasRef, sourceImageRef);
  }, [channel, flipY, state.status]);

  React.useEffect(() => () => {
    glPreviewRef.current?.dispose();
    glPreviewRef.current = null;
    if (cachedLeaseRef.current !== null) {
      releaseCachedPreview(cachedLeaseRef.current);
      cachedLeaseRef.current = null;
    }
    if (bitmapOwnedRef.current) {
      imageRef.current?.close?.();
      bitmapOwnedRef.current = false;
    }
    channelImageRef.current = null;
    if (viewRafRef.current !== 0) {
      cancelAnimationFrame(viewRafRef.current);
      viewRafRef.current = 0;
    }
  }, []);

  const flushPendingView = () => {
    viewRafRef.current = 0;
    const pending = pendingViewRef.current;
    const current = viewRef.current;
    if (pending.kind === 'drag') {
      pending.kind = '';
      current.x = pending.x;
      current.y = pending.y;
      applyView();
    } else if (pending.kind === 'wheel') {
      const delta = pending.delta;
      pending.kind = '';
      pending.delta = 0;
      const next = Math.min(
        MAX_TEXTURE_ZOOM,
        Math.max(1, current.scale * Math.exp(-delta * 0.0015)),
      );
      zoomAtCenter(current, next, MAX_TEXTURE_ZOOM);
      applyView();
    }
  };

  const scheduleViewFrame = () => {
    if (viewRafRef.current !== 0) return;
    viewRafRef.current = requestAnimationFrame(flushPendingView);
  };

  React.useEffect(() => {
    if (state.status !== 'ready') return undefined;
    const stage = stageRef.current;
    if (stage === null) return undefined;

    const onWheel = (event) => {
      event.preventDefault();
      event.currentTarget.focus?.({ preventScroll: true });
      const pending = pendingViewRef.current;
      pending.kind = 'wheel';
      pending.delta += event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      scheduleViewFrame();
    };

    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [state.status]);

  const ready = state.status === 'ready';
  const channels = state.channels ?? ALL_TEXTURE_CHANNELS;

  const endDrag = (event) => {
    if (dragRef.current === null) return;
    if (event?.pointerId !== undefined
      && event.currentTarget?.hasPointerCapture?.(event.pointerId) === true) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
  };

  const handlePointerDown = (event) => {
    if (viewRef.current.scale <= 1.001 || event.button !== 0) return;
    event.currentTarget.focus?.({ preventScroll: true });
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const current = viewRef.current;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: current.x,
      y: current.y,
    };
    setDragging(true);
  };

  const handlePointerMove = (event) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    const pending = pendingViewRef.current;
    pending.kind = 'drag';
    pending.x = drag.x + event.clientX - drag.startX;
    pending.y = drag.y + event.clientY - drag.startY;
    scheduleViewFrame();
  };

  const zoomBy = (factor) => {
    const current = viewRef.current;
    zoomAtCenter(current, current.scale * factor, MAX_TEXTURE_ZOOM);
    applyView();
  };

  const handleStageKeyDown = (event) => {
    if (!ready) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const isZoomed = viewRef.current.scale > 1.001;
    let handled = true;
    switch (event.key) {
      case '+':
      case '=':
        zoomBy(KEY_ZOOM_FACTOR);
        break;
      case '-':
      case '_':
        zoomBy(1 / KEY_ZOOM_FACTOR);
        break;
      case '0':
      case 'Home':
        resetView();
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
        if (!isZoomed) {
          handled = false;
          break;
        }
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          viewRef.current.x += event.key === 'ArrowLeft' ? KEY_PAN_STEP : -KEY_PAN_STEP;
        } else {
          viewRef.current.y += event.key === 'ArrowUp' ? KEY_PAN_STEP : -KEY_PAN_STEP;
        }
        applyView();
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  };

  return h('div', {
    className: 'dsh3dv-root',
    'data-dsh3d-texture': '',
    'data-dsh3d-format': format,
    'data-dsh3d-appearance': pluginSettings.appearanceTheme,
  },
  h('div', {
    ref: stageRef,
    className: 'dsh3dv-texture-stage',
    role: 'region',
    tabIndex: 0,
    'aria-label': t('textureKeyboardHelp'),
    'data-zoomed': zoomed ? 'true' : undefined,
    'data-dragging': dragging ? 'true' : undefined,
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
    onDoubleClick: resetView,
    onKeyDown: handleStageKeyDown,
  },
  h('canvas', {
    ref: canvasRef,
    className: 'dsh3dv-texture-image',
    role: 'img',
    'aria-label': t('textureCanvasLabel', { format: format.toUpperCase() }),
    style: ready ? CANVAS_STYLE.visible : CANVAS_STYLE.hidden,
  })),
  h('div', { className: 'dsh3dv-top' },
    h('div', { className: 'dsh3dv-texture-identity' },
      h('span', { className: 'dsh3dv-badge' }, t(TEXTURE_FORMATS[format].badgeKey)),
      ready
        ? h('span', { className: 'dsh3dv-badge' },
          `${state.width} × ${state.height} · ${t('textureBits', { bits: state.bits })} · `,
          h('span', { ref: zoomLabelRef }, '100%'))
        : null),
    h('div', { className: 'dsh3dv-texture-actions' },
      ready
        ? h('div', { className: 'dsh3dv-texture-controls' },
          h('button', {
            type: 'button',
            className: 'dsh3dv-texture-fit',
            onClick: resetView,
            title: t('textureFit'),
            'aria-label': t('textureFit'),
          }, t('textureFit')),
          h('button', {
            type: 'button',
            className: 'dsh3dv-texture-fit',
            'aria-pressed': flipY ? 'true' : 'false',
            onClick: () => setFlipY((value) => {
              const next = !value;
              flipYRef.current = next;
              return next;
            }),
            title: t('textureFlipY'),
            'aria-label': t('textureFlipY'),
          }, t('textureFlipY')))
        : null,
      ready
        ? h('div', {
          className: 'dsh3dv-texture-channels',
          role: 'group',
          'aria-label': t('textureChannel'),
        },
        ...CHANNEL_OPTIONS.map(([value, label]) => h('button', {
          key: value,
          type: 'button',
          className: 'dsh3dv-texture-channel',
          'aria-pressed': channel === value ? 'true' : 'false',
          'aria-label': label,
          disabled: value !== 'rgba' && !channels[value],
          onClick: () => {
            if (value !== 'rgba' && !channels[value]) return;
            channelRef.current = value;
            setChannel(value);
          },
        }, label)))
        : null)),
  h(StatusOverlay, {
    status: state.status,
    failure: state.failure,
    onRetry: () => setAttempt((value) => value + 1),
    t,
    loadingKey: 'textureLoading',
    errorTitleKey: 'textureErrorTitle',
  }));
}

/**
 * Build a texture preview bound to one format.
 *
 * @param {'tga' | 'dds' | 'exr' | 'hdr' | 'tiff' | 'png' | 'jpeg' | 'webp' | 'bmp'} format Texture format.
 * @returns {(props: object) => unknown} Slot body component.
 */
function createTextureViewer(format) {
  function Viewer(props) {
    return h(TextureViewer, { ...props, format });
  }
  return Viewer;
}

/** TGA document body. */
const TgaViewer = createTextureViewer('tga');

/** DDS document body. */
const DdsViewer = createTextureViewer('dds');

/** EXR document body. */
const ExrViewer = createTextureViewer('exr');

/** HDR document body. */
const HdrViewer = createTextureViewer('hdr');

/** TIFF document body. */
const TiffViewer = createTextureViewer('tiff');

/** PNG document body. */
const PngViewer = createTextureViewer('png');

/** JPEG document body. */
const JpegViewer = createTextureViewer('jpeg');

/** WebP document body. */
const WebpViewer = createTextureViewer('webp');

/** BMP document body. */
const BmpViewer = createTextureViewer('bmp');

/** Texture slot bodies keyed by the texture format registry id. */
export const TEXTURE_VIEWER_COMPONENTS = Object.freeze({
  tga: TgaViewer,
  dds: DdsViewer,
  exr: ExrViewer,
  hdr: HdrViewer,
  tiff: TiffViewer,
  png: PngViewer,
  jpeg: JpegViewer,
  webp: WebpViewer,
  bmp: BmpViewer,
});
