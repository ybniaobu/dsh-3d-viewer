/**
 * Limit decoded texture dimensions before they are uploaded or cached.
 *
 * Raw pixel buffers keep their original typed-array and channel layout and use
 * bilinear sampling. Browser image sources are drawn to a smaller canvas with
 * high-quality smoothing. Both paths preserve image orientation.
 */

const FLOAT_BITS = new Float32Array(1);
const FLOAT_WORDS = new Uint32Array(FLOAT_BITS.buffer);

/** @param {number} value Half-precision float bits. @returns {number} Value. */
function halfToFloat(value) {
  const sign = (value & 0x8000) !== 0 ? -1 : 1;
  const exponent = (value >> 10) & 0x1f;
  const fraction = value & 0x3ff;
  if (exponent === 0) return sign * (fraction / 1024) * 2 ** -14;
  if (exponent === 31) return fraction === 0 ? sign * Infinity : Number.NaN;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

/** @param {number} value Value. @returns {number} Half-precision float bits. */
function floatToHalf(value) {
  if (Number.isNaN(value)) return 0x7e00;
  FLOAT_BITS[0] = value;
  const bits = FLOAT_WORDS[0];
  const sign = (bits >>> 16) & 0x8000;
  const exponent = (bits >>> 23) & 0xff;
  let mantissa = bits & 0x7fffff;
  if (exponent === 0xff) return sign | (mantissa !== 0 ? 0x7e00 : 0x7c00);
  let halfExponent = exponent - 127 + 15;
  if (halfExponent >= 31) return sign | 0x7c00;
  if (halfExponent <= 0) {
    if (halfExponent < -10) return sign;
    mantissa |= 0x800000;
    const shift = 14 - halfExponent;
    let rounded = mantissa >> shift;
    const remainder = mantissa & ((1 << shift) - 1);
    const halfway = 1 << (shift - 1);
    if (remainder > halfway || (remainder === halfway && (rounded & 1) === 1)) rounded += 1;
    return sign | rounded;
  }
  let rounded = mantissa >> 13;
  const remainder = mantissa & 0x1fff;
  if (remainder > 0x1000 || (remainder === 0x1000 && (rounded & 1) === 1)) {
    rounded += 1;
    if (rounded === 0x400) {
      rounded = 0;
      halfExponent += 1;
      if (halfExponent >= 31) return sign | 0x7c00;
    }
  }
  return sign | (halfExponent << 10) | rounded;
}

/**
 * Copy nearest pixels for typed arrays that are not supported by the smoother path.
 *
 * @param {ArrayBufferLike} buffer Target buffer.
 * @param {ArrayBufferView} data Source data.
 * @param {number} width Source width.
 * @param {number} height Source height.
 * @param {number} targetWidth Target width.
 * @param {number} targetHeight Target height.
 * @param {number} bytesPerPixel Source pixel stride in bytes.
 */
function copyNearest(buffer, data, width, height, targetWidth, targetHeight, bytesPerPixel) {
  const sourceBytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const targetBytes = new Uint8Array(buffer);
  for (let y = 0; y < targetHeight; y += 1) {
    const sourceY = Math.min(height - 1, Math.floor(((y + 0.5) * height) / targetHeight));
    for (let x = 0; x < targetWidth; x += 1) {
      const sourceX = Math.min(width - 1, Math.floor(((x + 0.5) * width) / targetWidth));
      const sourceOffset = (sourceY * width + sourceX) * bytesPerPixel;
      const targetOffset = (y * targetWidth + x) * bytesPerPixel;
      for (let byte = 0; byte < bytesPerPixel; byte += 1) {
        targetBytes[targetOffset + byte] = sourceBytes[sourceOffset + byte];
      }
    }
  }
}

/**
 * @param {unknown} image Browser image source or a DataTexture image object.
 * @returns {{ width: number, height: number }} Source dimensions.
 */
export function textureImageSize(image) {
  return {
    width: Number(image?.width ?? image?.naturalWidth ?? 0),
    height: Number(image?.height ?? image?.naturalHeight ?? 0),
  };
}

/**
 * @param {unknown} image Source image.
 * @param {number} maxEdge Maximum allowed edge in pixels. Zero or a non-finite value disables resizing.
 * @returns {{ image: unknown, width: number, height: number, resized: boolean }} Resized image and dimensions.
 */
export function resizeTextureImage(image, maxEdge) {
  const { width, height } = textureImageSize(image);
  if (!(maxEdge > 0) || !Number.isFinite(maxEdge) || width <= 0 || height <= 0
    || (width <= maxEdge && height <= maxEdge)) {
    return { image, width, height, resized: false };
  }

  const scale = maxEdge / Math.max(width, height);
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const data = image?.data;

  if (data?.buffer !== undefined && data?.constructor !== undefined) {
    const bytesPerPixel = data.byteLength / (width * height);
    if (!Number.isInteger(bytesPerPixel) || bytesPerPixel <= 0) {
      return { image, width, height, resized: false };
    }
    const buffer = new ArrayBuffer(targetWidth * targetHeight * bytesPerPixel);
    const elementBytes = data.BYTES_PER_ELEMENT ?? 1;
    const channels = bytesPerPixel / elementBytes;
    const kind = data instanceof Uint16Array ? 'half'
      : data instanceof Float32Array ? 'float'
        : data instanceof Uint8Array || data instanceof Uint8ClampedArray ? 'byte' : null;
    let dataTarget = null;
    if (kind === null || !Number.isInteger(channels) || channels <= 0) {
      copyNearest(buffer, data, width, height, targetWidth, targetHeight, bytesPerPixel);
    } else {
      const read = kind === 'half'
        ? (index) => halfToFloat(data[index])
        : (index) => data[index];
      const write = kind === 'half'
        ? (index, value) => { dataTarget[index] = floatToHalf(value); }
        : kind === 'byte'
          ? (index, value) => { dataTarget[index] = Math.max(0, Math.min(255, Math.round(value))); }
          : (index, value) => { dataTarget[index] = value; };
      dataTarget = new data.constructor(buffer);
      for (let y = 0; y < targetHeight; y += 1) {
        const sourceY = Math.max(0, Math.min(height - 1, ((y + 0.5) * height) / targetHeight - 0.5));
        const y0 = Math.floor(sourceY);
        const y1 = Math.min(height - 1, y0 + 1);
        const ty = sourceY - y0;
        for (let x = 0; x < targetWidth; x += 1) {
          const sourceX = Math.max(0, Math.min(width - 1, ((x + 0.5) * width) / targetWidth - 0.5));
          const x0 = Math.floor(sourceX);
          const x1 = Math.min(width - 1, x0 + 1);
          const tx = sourceX - x0;
          const row0 = y0 * width;
          const row1 = y1 * width;
          const base00 = (row0 + x0) * channels;
          const base10 = (row0 + x1) * channels;
          const base01 = (row1 + x0) * channels;
          const base11 = (row1 + x1) * channels;
          const baseTarget = (y * targetWidth + x) * channels;
          for (let channel = 0; channel < channels; channel += 1) {
            const top = read(base00 + channel) * (1 - tx) + read(base10 + channel) * tx;
            const bottom = read(base01 + channel) * (1 - tx) + read(base11 + channel) * tx;
            write(baseTarget + channel, top * (1 - ty) + bottom * ty);
          }
        }
      }
    }
    return {
      image: {
        ...image,
        data: dataTarget ?? new data.constructor(buffer),
        width: targetWidth,
        height: targetHeight,
      },
      width: targetWidth,
      height: targetHeight,
      resized: true,
    };
  }

  const canvas = typeof document !== 'undefined' && typeof document.createElement === 'function'
    ? document.createElement('canvas')
    : typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(targetWidth, targetHeight) : null;
  if (canvas === null) return { image, width, height, resized: false };
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d');
  if (context === null) return { image, width, height, resized: false };
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, targetWidth, targetHeight);
  return { image: canvas, width: targetWidth, height: targetHeight, resized: true };
}
