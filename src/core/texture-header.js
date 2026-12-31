import { toBytes } from './bytes.js';
import { assertTextureDimensions } from './limits.js';
import { readTiffTags } from './tiff-info.js';

// Radiance headers are typically tens to a few hundred bytes. A bounded scan
// leaves room for unusually large metadata while preventing a header from
// bypassing the pre-decode allocation check.
const MAX_HDR_HEADER_BYTES = 64 * 1024;
const PNG_SIGNATURE = Object.freeze([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Read a little-endian uint16.
 *
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Value.
 */
function u16le(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

/**
 * Read a little-endian uint32.
 *
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Value.
 */
function u32le(bytes, offset) {
  return (bytes[offset]
    | (bytes[offset + 1] << 8)
    | (bytes[offset + 2] << 16)
    | (bytes[offset + 3] << 24)) >>> 0;
}

/**
 * Read a signed little-endian int32.
 *
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Value.
 */
function i32le(bytes, offset) {
  const value = u32le(bytes, offset);
  return value > 0x7fffffff ? value - 0x100000000 : value;
}

/**
 * Read a big-endian uint16.
 *
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Value.
 */
function u16be(bytes, offset) {
  return ((bytes[offset] << 8) | bytes[offset + 1]) >>> 0;
}

/**
 * Read a big-endian uint32.
 *
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Value.
 */
function u32be(bytes, offset) {
  return ((bytes[offset] << 24)
    | (bytes[offset + 1] << 16)
    | (bytes[offset + 2] << 8)
    | bytes[offset + 3]) >>> 0;
}

/**
 * Check an ASCII tag at an offset.
 *
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @param {string} text Expected ASCII text.
 * @returns {boolean} Whether the bytes match.
 */
function matchesAscii(bytes, offset, text) {
  if (offset + text.length > bytes.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

/**
 * Read a null-terminated ASCII string with bounds.
 *
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Start offset.
 * @param {number} limit End offset.
 * @returns {{ value: string, next: number } | null} String and next offset.
 */
function readCString(bytes, offset, limit) {
  let end = offset;
  while (end < limit && bytes[end] !== 0) end += 1;
  if (end >= limit) return null;
  let value = '';
  for (let index = offset; index < end; index += 1) {
    value += String.fromCharCode(bytes[index]);
  }
  return { value, next: end + 1 };
}

/**
 * Read TGA dimensions from its 18-byte header.
 *
 * @param {Uint8Array} bytes TGA bytes.
 * @returns {{ width: number, height: number } | null} Dimensions.
 */
function tgaDimensions(bytes) {
  if (bytes.length < 18) return null;
  const width = u16le(bytes, 12);
  const height = u16le(bytes, 14);
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * Read PNG dimensions from IHDR.
 *
 * @param {Uint8Array} bytes PNG bytes.
 * @returns {{ width: number, height: number } | null} Dimensions.
 */
function pngDimensions(bytes) {
  if (bytes.length < 24) return null;
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (bytes[index] !== PNG_SIGNATURE[index]) return null;
  }
  if (u32be(bytes, 12) !== 0x49484452) return null;
  const width = u32be(bytes, 16);
  const height = u32be(bytes, 20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * Read JPEG dimensions from the first SOF marker.
 *
 * @param {Uint8Array} bytes JPEG bytes.
 * @returns {{ width: number, height: number } | null} Dimensions.
 */
function jpegDimensions(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    let marker = bytes[offset + 1];
    offset += 2;
    while (marker === 0xff && offset < bytes.length) {
      marker = bytes[offset];
      offset += 1;
    }
    if (marker === 0xd8 || marker === 0xd9) continue;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xda) break;
    if (offset + 2 > bytes.length) return null;
    const length = u16be(bytes, offset);
    if (length < 2 || offset + length > bytes.length) return null;
    const isSof = (marker >= 0xc0 && marker <= 0xc3)
      || (marker >= 0xc5 && marker <= 0xc7)
      || (marker >= 0xc9 && marker <= 0xcb)
      || (marker >= 0xcd && marker <= 0xcf);
    if (isSof && length >= 7) {
      const height = u16be(bytes, offset + 3);
      const width = u16be(bytes, offset + 5);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    offset += length;
  }
  return null;
}

/**
 * Read WebP dimensions from its RIFF container.
 *
 * @param {Uint8Array} bytes WebP bytes.
 * @returns {{ width: number, height: number } | null} Dimensions.
 */
function webpDimensions(bytes) {
  if (bytes.length < 20 || !matchesAscii(bytes, 0, 'RIFF') || !matchesAscii(bytes, 8, 'WEBP')) {
    return null;
  }
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const size = u32le(bytes, offset + 4);
    const data = offset + 8;
    if (matchesAscii(bytes, offset, 'VP8X')) {
      if (size < 10 || data + size > bytes.length) return null;
      const width = 1 + (bytes[data + 4] | (bytes[data + 5] << 8) | (bytes[data + 6] << 16));
      const height = 1 + (bytes[data + 7] | (bytes[data + 8] << 8) | (bytes[data + 9] << 16));
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (matchesAscii(bytes, offset, 'VP8L')) {
      if (size < 5 || data + size > bytes.length || bytes[data] !== 0x2f) return null;
      const bits = u32le(bytes, data + 1);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >>> 14) & 0x3fff) + 1;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (matchesAscii(bytes, offset, 'VP8 ')) {
      if (size < 10 || data + size > bytes.length) return null;
      if (bytes[data + 3] !== 0x9d || bytes[data + 4] !== 0x01 || bytes[data + 5] !== 0x2a) {
        return null;
      }
      const width = u16le(bytes, data + 6) & 0x3fff;
      const height = u16le(bytes, data + 8) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (data + size > bytes.length) return null;
    offset = data + size + (size & 1);
  }
  return null;
}

/**
 * Read BMP dimensions from the DIB header.
 *
 * @param {Uint8Array} bytes BMP bytes.
 * @returns {{ width: number, height: number } | null} Dimensions.
 */
function bmpDimensions(bytes) {
  if (bytes.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return null;
  const headerSize = u32le(bytes, 14);
  if (headerSize === 12) {
    const width = u16le(bytes, 18);
    const height = u16le(bytes, 20);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (headerSize < 40 || bytes.length < 14 + headerSize) return null;
  const width = i32le(bytes, 18);
  const height = i32le(bytes, 22);
  if (width <= 0 || height === 0) return null;
  return { width, height: Math.abs(height) };
}

/**
 * Read DDS dimensions from its fixed header.
 *
 * @param {Uint8Array} bytes DDS bytes.
 * @returns {{ width: number, height: number } | null} Dimensions.
 */
function ddsDimensions(bytes) {
  if (bytes.length < 128 || !matchesAscii(bytes, 0, 'DDS ') || u32le(bytes, 4) < 124) {
    return null;
  }
  const width = u32le(bytes, 16);
  const height = u32le(bytes, 12);
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * Read TIFF dimensions from the first IFD.
 *
 * @param {Uint8Array} bytes TIFF bytes.
 * @returns {{ width: number, height: number } | null} Dimensions.
 */
function tiffDimensions(bytes) {
  try {
    const { width, height } = readTiffTags(bytes);
    return width > 0 && height > 0 ? { width, height } : null;
  } catch {
    return null;
  }
}

/**
 * Read Radiance HDR dimensions from its resolution line.
 *
 * @param {Uint8Array} bytes HDR bytes.
 * @returns {{ width: number, height: number } | null} Dimensions.
 */
function hdrDimensions(bytes) {
  const preview = new TextDecoder('latin1').decode(
    bytes.subarray(0, Math.min(bytes.length, MAX_HDR_HEADER_BYTES)),
  );
  const lines = preview.split(/\r?\n/u);
  const separator = lines.findIndex((line, index) => index > 0 && line.trim() === '');
  if (separator < 0) return null;

  let resolutionIndex = separator + 1;
  while (resolutionIndex < lines.length && lines[resolutionIndex].trim() === '') {
    resolutionIndex += 1;
  }
  const resolution = lines[resolutionIndex]?.trim() ?? '';

  const yFirst = /^[-+]Y\s+(\d+)\s+[-+]X\s+(\d+)$/u.exec(resolution);
  if (yFirst !== null) {
    const width = Number(yFirst[2]);
    const height = Number(yFirst[1]);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  const xFirst = /^[-+]X\s+(\d+)\s+[-+]Y\s+(\d+)$/u.exec(resolution);
  if (xFirst !== null) {
    const width = Number(xFirst[1]);
    const height = Number(xFirst[2]);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

/**
 * Read OpenEXR dimensions from the dataWindow/displayWindow attributes.
 *
 * @param {Uint8Array} bytes EXR bytes.
 * @returns {{ width: number, height: number } | null} Dimensions.
 */
function exrDimensions(bytes) {
  if (bytes.length < 16 || u32le(bytes, 0) !== 20000630) return null;
  let offset = 8;
  let display = null;
  while (offset < bytes.length) {
    const name = readCString(bytes, offset, bytes.length);
    if (name === null) return null;
    offset = name.next;
    if (name.value === '') break;
    const type = readCString(bytes, offset, bytes.length);
    if (type === null || offset + 4 > bytes.length) return null;
    offset = type.next;
    const size = u32le(bytes, offset);
    offset += 4;
    if (offset + size > bytes.length) return null;
    if (size === 16 && (name.value === 'dataWindow' || name.value === 'displayWindow')) {
      const xMin = i32le(bytes, offset);
      const yMin = i32le(bytes, offset + 4);
      const xMax = i32le(bytes, offset + 8);
      const yMax = i32le(bytes, offset + 12);
      if (xMax >= xMin && yMax >= yMin) {
        const dimensions = {
          width: xMax - xMin + 1,
          height: yMax - yMin + 1,
        };
        if (name.value === 'dataWindow') return dimensions;
        display = dimensions;
      }
    }
    offset += size;
  }
  return display;
}

/**
 * Read dimensions from a known texture header when possible.
 *
 * @param {'tga' | 'dds' | 'png' | 'jpeg' | 'webp' | 'bmp' | 'exr' | 'hdr' | 'tiff'} format Texture format.
 * @param {Uint8Array | ArrayBuffer} data Complete image bytes.
 * @returns {{ width: number, height: number } | null} Parsed dimensions.
 */
export function readTextureHeaderDimensions(format, data) {
  const bytes = toBytes(data);
  switch (format) {
    case 'tga': return tgaDimensions(bytes);
    case 'dds': return ddsDimensions(bytes);
    case 'png': return pngDimensions(bytes);
    case 'jpeg': return jpegDimensions(bytes);
    case 'webp': return webpDimensions(bytes);
    case 'bmp': return bmpDimensions(bytes);
    case 'exr': return exrDimensions(bytes);
    case 'hdr': return hdrDimensions(bytes);
    case 'tiff': return tiffDimensions(bytes);
    default: return null;
  }
}

/**
 * Reject an obviously oversized texture before invoking its decoder.
 *
 * @param {'tga' | 'dds' | 'png' | 'jpeg' | 'webp' | 'bmp' | 'exr' | 'hdr' | 'tiff'} format Texture format.
 * @param {Uint8Array | ArrayBuffer} data Complete image bytes.
 * @returns {{ width: number, height: number } | null} Parsed dimensions.
 */
export function assertTextureHeaderDimensions(format, data) {
  const dimensions = readTextureHeaderDimensions(format, data);
  if (dimensions !== null) {
    assertTextureDimensions(dimensions.width, dimensions.height);
    return dimensions;
  }
  if (format === 'hdr') {
    throw new Error(
      `The HDR header has no resolution line within the ${MAX_HDR_HEADER_BYTES} byte header limit.`,
    );
  }
  return null;
}
