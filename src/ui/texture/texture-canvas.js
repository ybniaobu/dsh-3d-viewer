/**
 * @param {number} value IEEE 754 half-float bits.
 * @returns {number} Decoded float.
 */
function halfToFloat(value) {
  const sign = (value & 0x8000) !== 0 ? -1 : 1;
  const exponent = (value >> 10) & 0x1f;
  const fraction = value & 0x3ff;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 31) return fraction === 0 ? sign * Infinity : Number.NaN;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

/**
 * @param {number} value Linear HDR value.
 * @returns {number} SDR value in sRGB.
 */
function toneMap(value) {
  if (!Number.isFinite(value)) return value > 0 ? 1 : 0;
  const mapped = Math.max(0, value) / (1 + Math.max(0, value));
  return mapped <= 0.0031308 ? mapped * 12.92 : 1.055 * mapped ** (1 / 2.4) - 0.055;
}

/**
 * @param {unknown} value Channel value.
 * @returns {number} Value in 0..1.
 */
function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/**
 * Precompute byte values for every IEEE half-float bit pattern. Large EXR and
 * HDR previews are half-float; doing the half decode and Reinhard/sRGB curve
 * once per bit pattern avoids millions of pow() calls in the pixel loop.
 *
 * @param {boolean} toneMapped Whether to apply the HDR tone map.
 * @returns {Uint8Array} 65,536-entry byte lookup table.
 */
function buildHalfLut(toneMapped) {
  const lut = new Uint8Array(65536);
  for (let bits = 0; bits < 65536; bits += 1) {
    const value = halfToFloat(bits);
    lut[bits] = Math.round(clamp01(toneMapped ? toneMap(value) : value) * 255);
  }
  return lut;
}

let HALF_SRGB_LUT = null;
let HALF_LINEAR_LUT = null;

/**
 * Turn a decoded texture into canvas-ready RGBA pixels.
 *
 * @param {import('three').Texture} texture Decoded TGA/EXR/HDR texture.
 * @returns {ImageData} RGBA image.
 */
function imageDataFor(texture) {
  const image = texture.image;
  const width = image?.width;
  const height = image?.height;
  const data = image?.data;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0
    || data === undefined || data === null) {
    throw new Error('The decoder returned no pixel data.');
  }

  const pixels = width * height;
  const channels = Math.max(1, Math.min(4, Math.round(data.length / pixels)));
  const hdr = texture.userData?.dsh3dHdr === true;
  const sourceBottomUp = texture.userData?.dsh3dSourceBottomUp === true;
  const byteData = data instanceof Uint8Array || data instanceof Uint8ClampedArray;

  if (byteData && !hdr && !sourceBottomUp && channels === 4) {
    return new ImageData(
      new Uint8ClampedArray(data.buffer, data.byteOffset, pixels * 4),
      width,
      height,
    );
  }

  if (hdr && data instanceof Uint16Array) {
    const srgbLut = HALF_SRGB_LUT ??= buildHalfLut(true);
    const linearLut = channels === 4 ? (HALF_LINEAR_LUT ??= buildHalfLut(false)) : null;
    const out = new Uint8ClampedArray(pixels * 4);
    for (let sourceRow = 0; sourceRow < height; sourceRow += 1) {
      const targetRow = sourceBottomUp ? height - 1 - sourceRow : sourceRow;
      let source = sourceRow * width * channels;
      const sourceEnd = source + width * channels;
      let target = targetRow * width * 4;
      for (; source < sourceEnd; source += channels, target += 4) {
        const red = srgbLut[data[source]];
        if (channels === 1) {
          out[target] = red;
          out[target + 1] = red;
          out[target + 2] = red;
          out[target + 3] = 255;
        } else {
          const green = srgbLut[data[source + 1]];
          out[target] = red;
          out[target + 1] = green;
          out[target + 2] = channels >= 3 ? srgbLut[data[source + 2]] : green;
          out[target + 3] = channels === 4 ? linearLut[data[source + 3]] : 255;
        }
      }
    }
    return new ImageData(out, width, height);
  }

  const out = new Uint8ClampedArray(pixels * 4);
  const read = byteData
    ? (index) => data[index] / 255
    : data instanceof Uint16Array
      ? (index) => halfToFloat(data[index])
      : (index) => Number(data[index]);

  for (let sourceRow = 0; sourceRow < height; sourceRow += 1) {
    const targetRow = sourceBottomUp ? height - 1 - sourceRow : sourceRow;
    let source = sourceRow * width * channels;
    const sourceEnd = source + width * channels;
    let target = targetRow * width * 4;
    for (; source < sourceEnd; source += channels, target += 4) {
      let red;
      let green;
      let blue;
      let alpha = 1;

      if (channels === 1) {
        red = read(source);
        green = red;
        blue = red;
      } else {
        red = read(source);
        green = read(source + 1);
        blue = channels >= 3 ? read(source + 2) : green;
        if (channels === 4) alpha = read(source + 3);
      }

      if (hdr) {
        red = toneMap(red);
        green = toneMap(green);
        blue = toneMap(blue);
      }

      out[target] = clamp01(red) * 255;
      out[target + 1] = clamp01(green) * 255;
      out[target + 2] = clamp01(blue) * 255;
      out[target + 3] = clamp01(alpha) * 255;
    }
  }

  return new ImageData(out, width, height);
}

/**
 * Convert a decoded texture into RGBA pixels. Exported for the texture-preview
 * unit test, which supplies a minimal ImageData implementation.
 *
 * @param {import('three').Texture} texture Decoded texture.
 * @returns {ImageData} RGBA image.
 */
export function textureImageData(texture) {
  return imageDataFor(texture);
}

/**
 * Change the zoom while keeping the browsing area center anchored.
 *
 * @param {{ scale: number, x: number, y: number }} view Current view transform.
 * @param {number} requestedScale Requested zoom scale.
 * @param {number} [maxScale] Maximum zoom.
 * @returns {{ scale: number, x: number, y: number }} Updated view.
 */
export function zoomAtCenter(view, requestedScale, maxScale = 16) {
  const next = Number.isFinite(requestedScale)
    ? Math.min(maxScale, Math.max(1, requestedScale))
    : view.scale;

  if (next <= 1.0001) {
    view.scale = 1;
    view.x = 0;
    view.y = 0;
    return view;
  }

  const ratio = next / view.scale;
  view.scale = next;
  view.x *= ratio;
  view.y *= ratio;
  return view;
}

/**
 * @param {import('three').Texture} texture Decoded texture.
 * @returns {number} Bits per channel in the decoded data.
 */
function bitDepthFor(texture) {
  const data = texture.image?.data;
  if (data instanceof Uint16Array) return 16;
  if (data instanceof Float32Array || data instanceof Float64Array) return 32;
  return 8;
}

/** Cached 2D contexts; a canvas keeps the same context for its lifetime. */
const CONTEXTS = new WeakMap();

/**
 * @param {HTMLCanvasElement} canvas Target canvas.
 * @returns {CanvasRenderingContext2D} Cached 2D context.
 */
export function contextFor(canvas) {
  let context = CONTEXTS.get(canvas);
  if (context === undefined) {
    context = canvas.getContext('2d');
    if (context === null) throw new Error('The 2D canvas context is unavailable.');
    CONTEXTS.set(canvas, context);
  }
  return context;
}

function prepareCanvas(canvas, width, height) {
  if (canvas === null) throw new Error('The texture preview canvas is unavailable.');
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = contextFor(canvas);
  context.setTransform(1, 0, 0, 1, 0, 0);
  return context;
}

function drawFlipped(context, source, height) {
  context.save();
  context.translate(0, height);
  context.scale(1, -1);
  context.drawImage(source, 0, 0);
  context.restore();
}

/**
 * Prepare an off-screen canvas with the raw image so vertical flipping can use
 * a canvas transform instead of copying the whole RGBA buffer.
 *
 * @param {ImageData} image Source pixels.
 * @param {{ current: HTMLCanvasElement | null }} sourceCanvasRef Off-screen canvas ref.
 * @param {{ current: ImageData | null }} sourceImageRef Last uploaded image ref.
 * @returns {HTMLCanvasElement} Off-screen canvas.
 */
function ensureSourceCanvas(image, sourceCanvasRef, sourceImageRef) {
  let source = sourceCanvasRef.current;
  if (source === null || source === undefined) {
    source = document.createElement('canvas');
    sourceCanvasRef.current = source;
    sourceImageRef.current = null;
  }
  if (source.width !== image.width || source.height !== image.height) {
    source.width = image.width;
    source.height = image.height;
    sourceImageRef.current = null;
  }
  if (sourceImageRef.current !== image) {
    contextFor(source).putImageData(image, 0, 0);
    sourceImageRef.current = image;
  }
  return source;
}

/**
 * @param {HTMLCanvasElement | null} canvas Target canvas.
 * @param {ImageData} image Pixels to draw.
 * @param {boolean} [flipY] Draw with a vertical canvas transform.
 * @param {{ current: HTMLCanvasElement | null }} [sourceCanvasRef] Off-screen canvas ref.
 * @param {{ current: ImageData | null }} [sourceImageRef] Last uploaded image ref.
 * @returns {void}
 */
function drawImageData(canvas, image, flipY = false, sourceCanvasRef, sourceImageRef) {
  const context = prepareCanvas(canvas, image.width, image.height);

  if (!flipY) {
    context.putImageData(image, 0, 0);
    return;
  }
  if (sourceCanvasRef === undefined || sourceImageRef === undefined) {
    throw new Error('The texture preview flip canvas is unavailable.');
  }

  const source = ensureSourceCanvas(image, sourceCanvasRef, sourceImageRef);
  context.clearRect(0, 0, canvas.width, canvas.height);
  drawFlipped(context, source, image.height);
}

/**
 * Draw either raw RGBA pixels or an ImageBitmap/HTMLImageElement.
 *
 * @param {HTMLCanvasElement | null} canvas Target canvas.
 * @param {ImageData | ImageBitmap} image Preview image.
 * @param {boolean} [flipY] Draw with a vertical canvas transform.
 * @param {{ current: HTMLCanvasElement | null }} [sourceCanvasRef] Off-screen canvas ref.
 * @param {{ current: ImageData | null }} [sourceImageRef] Last uploaded image ref.
 * @returns {void}
 */
export function drawPreviewImage(canvas, image, flipY = false, sourceCanvasRef, sourceImageRef) {
  if (image?.data !== undefined) {
    drawImageData(canvas, image, flipY, sourceCanvasRef, sourceImageRef);
    return;
  }
  const context = prepareCanvas(canvas, image.width, image.height);
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!flipY) {
    context.drawImage(image, 0, 0);
    return;
  }
  drawFlipped(context, image, image.height);
}

/**
 * @param {HTMLCanvasElement | null} canvas Target canvas.
 * @param {import('three').Texture} texture Decoded texture.
 * @returns {{
 *   width: number,
 *   height: number,
 *   bits: number,
 *   image?: ImageData | ImageBitmap,
 *   glPreview?: { render: (flipY: boolean) => void, dispose: () => void },
 * }} Preview metadata.
 */
export function drawTexture(canvas, texture, runtime) {
  const image = texture.image;
  const width = image?.width;
  const height = image?.height;
  const bits = bitDepthFor(texture);
  if (texture.userData?.dsh3dHdr === true || image?.data !== undefined) {
    try {
      const glPreview = runtime.createWebGlPreview(canvas, texture);
      return { width, height, bits, glPreview };
    } catch {
      // Fall through to the CPU path when WebGL2 or the upload is unavailable;
      // the visible canvas has not been switched to WebGL.
    }
  }

  const pixels = imageDataFor(texture);
  drawImageData(canvas, pixels);
  return {
    width: pixels.width,
    height: pixels.height,
    bits,
    image: pixels,
  };
}
