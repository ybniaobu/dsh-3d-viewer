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

/**
 * Build a minimal one-mip DDS test image.
 *
 * @param {{
 *   width?: number,
 *   height?: number,
 *   fourCC?: string | null,
 *   data?: Uint8Array,
 *   dx10Format?: number | null,
 *   pfFlags?: number | null,
 *   bitCount?: number,
 *   rMask?: number,
 *   gMask?: number,
 *   bMask?: number,
 *   aMask?: number,
 *   caps2?: number,
 * }} [options] Image shape and DDS pixel format.
 * @returns {Uint8Array} DDS bytes.
 */
export function makeDds({
  width = 4,
  height = 4,
  fourCC = 'DXT1',
  data = new Uint8Array(8),
  dx10Format = null,
  pfFlags = null,
  bitCount = 0,
  rMask = 0,
  gMask = 0,
  bMask = 0,
  aMask = 0,
  caps2 = 0,
} = {}) {
  const extended = fourCC === 'DX10';
  const headerBytes = 128 + (extended ? 20 : 0);
  const bytes = new Uint8Array(headerBytes + data.length);
  const view = new DataView(bytes.buffer);
  bytes.set([0x44, 0x44, 0x53, 0x20], 0);
  view.setUint32(4, 124, true);
  view.setUint32(8, 0x21007, true);
  view.setUint32(12, height, true);
  view.setUint32(16, width, true);
  view.setUint32(20, data.length, true);
  view.setUint32(28, 1, true);
  view.setUint32(76, 32, true);
  const hasFourCC = typeof fourCC === 'string' && fourCC.length > 0;
  view.setUint32(80, pfFlags ?? (hasFourCC ? 0x4 : 0x41), true);
  if (hasFourCC) {
    for (let index = 0; index < 4; index += 1) bytes[84 + index] = fourCC.charCodeAt(index);
  }
  view.setUint32(88, bitCount, true);
  view.setUint32(92, rMask, true);
  view.setUint32(96, gMask, true);
  view.setUint32(100, bMask, true);
  view.setUint32(104, aMask, true);
  view.setUint32(112, caps2, true);
  if (extended) {
    view.setUint32(128, dx10Format ?? 71, true);
    view.setUint32(132, 3, true);
    view.setUint32(140, 1, true);
  }
  bytes.set(data, headerBytes);
  return bytes;
}
