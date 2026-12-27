const TGA_PIXELS = Object.freeze([
  Object.freeze([0, 0, 255]),
  Object.freeze([0, 255, 0]),
  Object.freeze([255, 0, 0]),
  Object.freeze([255, 255, 255]),
]);

/**
 * Build an uncompressed 24-bit TGA test image.
 *
 * @param {{ width?: number, height?: number, pixels?: readonly (readonly number[])[] }} [options] Image shape and BGR pixel rows.
 * @returns {Uint8Array} TGA bytes.
 */
export function makeTga({ width = 2, height = 2, pixels = TGA_PIXELS } = {}) {
  const bytes = new Uint8Array(18 + width * height * 3);
  bytes[2] = 2;
  bytes[12] = width & 0xff;
  bytes[13] = width >> 8;
  bytes[14] = height & 0xff;
  bytes[15] = height >> 8;
  bytes[16] = 24;
  for (let index = 0; index < width * height; index += 1) {
    const [blue, green, red] = pixels[index % pixels.length];
    const offset = 18 + index * 3;
    bytes[offset] = blue;
    bytes[offset + 1] = green;
    bytes[offset + 2] = red;
  }
  return bytes;
}

/**
 * Build a minimal flat Radiance RGBE header.
 *
 * @param {number} [width] Image width.
 * @param {number} [height] Image height.
 * @returns {Uint8Array} Encoded HDR header.
 */
export function makeHdrHeader(width = 1, height = 1) {
  return new TextEncoder().encode(
    `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`,
  );
}
