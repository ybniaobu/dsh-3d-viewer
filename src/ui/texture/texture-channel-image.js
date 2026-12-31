/**
 * Build an opaque grayscale preview of one RGBA channel from a 2D image
 * source. The WebGL preview selects channels in its shader; this path covers
 * raster formats, CPU fallback images, and cached previews.
 */

const MAX_CHANNEL_EDGE = 4096;
const CHANNEL_INDEX = Object.freeze({ r: 0, g: 1, b: 2, a: 3 });

/**
 * @param {number} width Canvas width.
 * @param {number} height Canvas height.
 * @returns {HTMLCanvasElement | OffscreenCanvas} Off-screen canvas.
 */
function createCanvas(width, height) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas === 'function') {
    return new OffscreenCanvas(width, height);
  }
  throw new Error('A canvas is unavailable for texture channel previews.');
}

/**
 * @param {unknown} image Browser image source or image data.
 * @returns {{ width: number, height: number }} Image dimensions.
 */
function imageSize(image) {
  return {
    width: Number(image?.width ?? image?.naturalWidth ?? 0),
    height: Number(image?.height ?? image?.naturalHeight ?? 0),
  };
}

/**
 * @param {unknown} image Source image.
 * @param {number} width Source width.
 * @param {number} height Source height.
 * @param {number} targetWidth Render width.
 * @param {number} targetHeight Render height.
 * @returns {{ data: ArrayLike<number>, channels: number }} Source pixels.
 */
function readPixels(image, width, height, targetWidth, targetHeight) {
  const data = image?.data;
  if (data !== undefined && data !== null) {
    const channels = Math.max(1, Math.min(4, Math.round(
      data.length / (width * height),
    )));
    if (targetWidth === width && targetHeight === height) {
      return { data, channels };
    }
    const sourceCanvas = createCanvas(width, height);
    const sourceContext = sourceCanvas.getContext('2d');
    if (sourceContext === null) {
      throw new Error('The texture channel source canvas is unavailable.');
    }
    sourceContext.putImageData(image, 0, 0);
    image = sourceCanvas;
  }

  const targetCanvas = createCanvas(targetWidth, targetHeight);
  const context = targetCanvas.getContext('2d', { willReadFrequently: true });
  if (context === null) {
    throw new Error('The texture channel canvas is unavailable.');
  }
  context.drawImage(image, 0, 0, targetWidth, targetHeight);
  return {
    data: context.getImageData(0, 0, targetWidth, targetHeight).data,
    channels: 4,
  };
}

/**
 * Extract one channel as an opaque grayscale ImageData.
 *
 * @param {ImageData | ImageBitmap | HTMLCanvasElement} image Source image.
 * @param {'r' | 'g' | 'b' | 'a'} channel Channel to show.
 * @param {number} [maxEdge] Largest channel preview edge; zero disables scaling.
 * @returns {ImageData} Opaque grayscale channel image.
 */
export function extractChannelImage(image, channel, maxEdge = MAX_CHANNEL_EDGE) {
  const index = CHANNEL_INDEX[channel];
  if (index === undefined) throw new Error('Unsupported texture channel.');
  const { width, height } = imageSize(image);
  if (!(width > 0) || !(height > 0)) {
    throw new Error('The texture channel image has no dimensions.');
  }
  const edge = Number(maxEdge);
  const scale = Number.isFinite(edge) && edge > 0
    ? Math.min(1, edge / Math.max(width, height))
    : 1;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const { data, channels } = readPixels(
    image,
    width,
    height,
    targetWidth,
    targetHeight,
  );
  const pixels = targetWidth * targetHeight;
  const out = new Uint8ClampedArray(pixels * 4);
  const fallback = index === 3 ? 255 : 0;
  for (let pixel = 0, source = 0, target = 0; pixel < pixels; pixel += 1, source += channels, target += 4) {
    const value = index < channels ? data[source + index] : fallback;
    out[target] = value;
    out[target + 1] = value;
    out[target + 2] = value;
    out[target + 3] = 255;
  }
  return new ImageData(out, targetWidth, targetHeight);
}
