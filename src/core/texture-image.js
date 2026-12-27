/**
 * Limit decoded texture dimensions before they are uploaded or cached.
 *
 * Raw pixel buffers keep their original typed-array and channel layout and use
 * nearest-neighbour sampling. Browser image sources are drawn to a smaller
 * canvas with high-quality smoothing. Both paths preserve image orientation.
 */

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
    return {
      image: { ...image, data: new data.constructor(buffer), width: targetWidth, height: targetHeight },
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
