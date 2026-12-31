/**
 * Detect which source channels a texture actually contains.
 *
 * Decoders expand many formats into a full RGBA buffer for rendering, but an
 * RGB or grayscale source should not expose selectable A, G, or B views. The
 * result is used by the channel selector and is kept per source format rather
 * than inferred from the expanded pixel buffer.
 *
 * @typedef {{ r: boolean, g: boolean, b: boolean, a: boolean }} TextureChannelAvailability
 */
import { toBytes } from './bytes.js';
import { readTiffTags } from './tiff-info.js';

/** All channels are usable; also the fallback for unrecognized headers. */
export const ALL_TEXTURE_CHANNELS = Object.freeze({
  r: true,
  g: true,
  b: true,
  a: true,
});

const RGB = Object.freeze({ r: true, g: true, b: true, a: false });
const RED = Object.freeze({ r: true, g: false, b: false, a: false });
const GRAY_ALPHA = Object.freeze({ r: true, g: false, b: false, a: true });
const RG = Object.freeze({ r: true, g: true, b: false, a: false });

/**
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @param {number} length Character count.
 * @returns {string} ASCII tag.
 */
function ascii(bytes, offset, length) {
  let value = '';
  for (let index = 0; index < length && offset + index < bytes.length; index += 1) {
    value += String.fromCharCode(bytes[offset + index]);
  }
  return value;
}

/**
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Little-endian uint16.
 */
function u16le(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

/**
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Little-endian uint32.
 */
function u32le(bytes, offset) {
  return (
    bytes[offset]
    | (bytes[offset + 1] << 8)
    | (bytes[offset + 2] << 16)
    | (bytes[offset + 3] << 24)
  ) >>> 0;
}

/**
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Big-endian uint32.
 */
function u32be(bytes, offset) {
  return (
    (bytes[offset] << 24)
    | (bytes[offset + 1] << 16)
    | (bytes[offset + 2] << 8)
    | bytes[offset + 3]
  ) >>> 0;
}

/**
 * @param {Uint8Array} bytes TGA bytes.
 * @returns {TextureChannelAvailability} Channel availability.
 */
function tgaChannels(bytes) {
  if (bytes.length < 18) return ALL_TEXTURE_CHANNELS;
  const imageType = bytes[2];
  const colorMapDepth = bytes[7];
  const depth = bytes[16];
  const alphaBits = bytes[17] & 0x0f;

  if (imageType === 1 || imageType === 9) {
    return colorMapDepth === 32 ? ALL_TEXTURE_CHANNELS : RGB;
  }
  if (imageType === 2 || imageType === 10) {
    const alpha = depth === 32 || (depth === 16 && alphaBits > 0);
    return alpha ? ALL_TEXTURE_CHANNELS : RGB;
  }
  if (imageType === 3 || imageType === 11) {
    return depth === 16 ? GRAY_ALPHA : RED;
  }
  return ALL_TEXTURE_CHANNELS;
}

const DDS_DXGI_FORMATS = new Map([
  [71, 'bc1'],
  [72, 'bc1'],
  [74, 'bc2'],
  [75, 'bc2'],
  [77, 'bc3'],
  [78, 'bc3'],
  [80, 'bc4'],
  [83, 'bc5'],
  [95, 'bc6h'],
  [96, 'bc6h'],
  [98, 'bc7'],
  [99, 'bc7'],
]);

const DDS_LEGACY_FORMATS = new Map([
  ['DXT1', 'bc1'],
  ['DXT3', 'bc2'],
  ['DXT5', 'bc3'],
  ['ATI1', 'bc4'],
  ['BC4U', 'bc4'],
  ['ATI2', 'bc5'],
  ['BC5U', 'bc5'],
]);

const DDS_BLOCK_CHANNELS = new Map([
  ['bc1', ALL_TEXTURE_CHANNELS],
  ['bc2', ALL_TEXTURE_CHANNELS],
  ['bc3', ALL_TEXTURE_CHANNELS],
  // BC4 expands to grayscale and BC5 reconstructs blue for preview only.
  ['bc4', RED],
  ['bc5', RG],
  ['bc6h', RGB],
  ['bc7', ALL_TEXTURE_CHANNELS],
]);

/**
 * @param {Uint8Array} bytes DDS bytes.
 * @returns {TextureChannelAvailability} Channel availability.
 */
function ddsChannels(bytes) {
  if (bytes.length < 128 || ascii(bytes, 0, 4) !== 'DDS ' || u32le(bytes, 4) < 124) {
    return ALL_TEXTURE_CHANNELS;
  }
  const formatTag = ascii(bytes, 84, 4);
  let format = null;
  if (formatTag === 'DX10') {
    const dataOffset = 4 + u32le(bytes, 4);
    if (bytes.length < dataOffset + 20) return ALL_TEXTURE_CHANNELS;
    format = DDS_DXGI_FORMATS.get(u32le(bytes, dataOffset)) ?? null;
  } else {
    format = DDS_LEGACY_FORMATS.get(formatTag) ?? null;
  }
  if (format !== null) {
    return DDS_BLOCK_CHANNELS.get(format) ?? ALL_TEXTURE_CHANNELS;
  }
  if ((u32le(bytes, 80) & 0x40) !== 0) {
    return {
      r: u32le(bytes, 92) !== 0,
      g: u32le(bytes, 96) !== 0,
      b: u32le(bytes, 100) !== 0,
      a: u32le(bytes, 104) !== 0,
    };
  }
  return ALL_TEXTURE_CHANNELS;
}

/**
 * @param {Uint8Array} bytes PNG bytes.
 * @returns {TextureChannelAvailability} Channel availability.
 */
function pngChannels(bytes) {
  if (bytes.length < 26 || bytes[0] !== 0x89 || bytes[1] !== 0x50
    || bytes[2] !== 0x4e || bytes[3] !== 0x47
    || ascii(bytes, 12, 4) !== 'IHDR') {
    return ALL_TEXTURE_CHANNELS;
  }
  const colorType = bytes[25];
  let transparency = false;
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const type = ascii(bytes, offset + 4, 4);
    if (type === 'tRNS') {
      transparency = true;
      break;
    }
    if (type === 'IDAT' || type === 'IEND') break;
    const length = u32be(bytes, offset);
    const next = offset + 12 + length;
    if (next <= offset || next > bytes.length) break;
    offset = next;
  }
  if (colorType === 0) return transparency ? GRAY_ALPHA : RED;
  if (colorType === 2 || colorType === 3) return transparency ? ALL_TEXTURE_CHANNELS : RGB;
  if (colorType === 4) return GRAY_ALPHA;
  if (colorType === 6) return ALL_TEXTURE_CHANNELS;
  return ALL_TEXTURE_CHANNELS;
}

/**
 * @param {Uint8Array} bytes WebP bytes.
 * @returns {TextureChannelAvailability} Channel availability.
 */
function webpChannels(bytes) {
  if (bytes.length < 20 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') {
    return ALL_TEXTURE_CHANNELS;
  }
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunk = ascii(bytes, offset, 4);
    const size = u32le(bytes, offset + 4);
    const data = offset + 8;
    if (chunk === 'VP8X') {
      if (size < 10 || data + size > bytes.length) return ALL_TEXTURE_CHANNELS;
      return (bytes[data] & 0x10) !== 0 ? ALL_TEXTURE_CHANNELS : RGB;
    }
    if (chunk === 'VP8L') {
      if (size < 5 || data + size > bytes.length || bytes[data] !== 0x2f) {
        return ALL_TEXTURE_CHANNELS;
      }
      const bits = u32le(bytes, data + 1);
      return ((bits >>> 28) & 1) !== 0 ? ALL_TEXTURE_CHANNELS : RGB;
    }
    if (chunk === 'VP8 ') return RGB;
    if (data + size > bytes.length) return ALL_TEXTURE_CHANNELS;
    offset = data + size + (size & 1);
  }
  return ALL_TEXTURE_CHANNELS;
}

/**
 * @param {Uint8Array} bytes BMP bytes.
 * @returns {TextureChannelAvailability} Channel availability.
 */
function bmpChannels(bytes) {
  if (bytes.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) {
    return ALL_TEXTURE_CHANNELS;
  }
  const headerSize = u32le(bytes, 14);
  let bitCount;
  let compression = 0;
  if (headerSize === 12) {
    bitCount = u16le(bytes, 24);
  } else {
    if (headerSize < 40 || bytes.length < 14 + headerSize) return ALL_TEXTURE_CHANNELS;
    bitCount = u16le(bytes, 28);
    compression = u32le(bytes, 30);
  }
  if (bitCount === 32) return ALL_TEXTURE_CHANNELS;
  if (bitCount === 24) return RGB;
  if (bitCount === 16) {
    let alpha = compression === 6;
    if (compression === 3 || compression === 6) {
      const pixelOffset = u32le(bytes, 10);
      const hasAlphaMask = (headerSize >= 56 && bytes.length >= 70)
        || (headerSize === 40 && pixelOffset >= 70 && bytes.length >= 70);
      if (hasAlphaMask && u32le(bytes, 66) !== 0) alpha = true;
    }
    return alpha ? ALL_TEXTURE_CHANNELS : RGB;
  }
  if (bitCount === 1 || bitCount === 4 || bitCount === 8) return RGB;
  return ALL_TEXTURE_CHANNELS;
}

/**
 * Read the channel-name list from an OpenEXR header.
 *
 * @param {Uint8Array} bytes EXR bytes.
 * @returns {TextureChannelAvailability} Channel availability.
 */
function exrChannels(bytes) {
  if (bytes.length < 9 || u32le(bytes, 0) !== 20000630) return ALL_TEXTURE_CHANNELS;
  let offset = 8;
  while (offset < bytes.length) {
    const nameEnd = bytes.indexOf(0, offset);
    if (nameEnd < 0) break;
    const name = ascii(bytes, offset, nameEnd - offset);
    offset = nameEnd + 1;
    if (name === '') break;
    const typeEnd = bytes.indexOf(0, offset);
    if (typeEnd < 0) break;
    offset = typeEnd + 1;
    if (offset + 4 > bytes.length) break;
    const size = u32le(bytes, offset);
    offset += 4;
    if (size > bytes.length - offset) break;
    if (name === 'channels') {
      const names = [];
      const end = offset + size;
      let cursor = offset;
      while (cursor < end) {
        const channelEnd = bytes.indexOf(0, cursor);
        if (channelEnd < 0 || channelEnd >= end) break;
        const channel = ascii(bytes, cursor, channelEnd - cursor);
        if (channel === '') break;
        names.push(channel);
        // name\0 + pixelType(4) + pLinear/reserved(4) + x/y sampling(8)
        cursor = channelEnd + 17;
      }
      const available = new Set(names);
      if (available.has('R') && available.has('G') && available.has('B')) {
        return available.has('A') ? ALL_TEXTURE_CHANNELS : RGB;
      }
      if (available.has('Y') && available.has('RY') && available.has('BY')) return RGB;
      if (available.has('Y')) return RED;
      return ALL_TEXTURE_CHANNELS;
    }
    offset += size;
  }
  return ALL_TEXTURE_CHANNELS;
}

/**
 * @param {Uint8Array} bytes TIFF bytes.
 * @returns {TextureChannelAvailability} Channel availability.
 */
function tiffChannels(bytes) {
  let tags;
  try {
    ({ tags } = readTiffTags(bytes));
  } catch {
    return ALL_TEXTURE_CHANNELS;
  }
  const rawPhotometric = tags.get(262)?.[0];
  const bitsLength = tags.get(258)?.length ?? 1;
  const samples = tags.get(277)?.[0]
    ?? (rawPhotometric === 2 ? 3 : rawPhotometric === 5 ? 4
      : bitsLength > 1 ? bitsLength : 1);
  const photometric = rawPhotometric ?? (samples >= 3 ? 2 : 1);
  if (photometric === 0 || photometric === 1 || photometric === 4) {
    return samples >= 2 ? GRAY_ALPHA : RED;
  }
  if (photometric === 2 || photometric === 5) {
    const alpha = photometric === 2 ? 4 : 5;
    return samples >= alpha ? ALL_TEXTURE_CHANNELS : RGB;
  }
  if (photometric === 3) return samples >= 2 ? ALL_TEXTURE_CHANNELS : RGB;
  return ALL_TEXTURE_CHANNELS;
}

/**
 * Return the source channels available for a texture format.
 *
 * @param {string} format Texture format id.
 * @param {Uint8Array | ArrayBuffer | string} data Complete source bytes.
 * @returns {TextureChannelAvailability} Channel availability.
 */
export function textureChannels(format, data) {
  let bytes;
  try {
    bytes = toBytes(data);
  } catch {
    return ALL_TEXTURE_CHANNELS;
  }
  switch (String(format).toLowerCase()) {
    case 'tga': return tgaChannels(bytes);
    case 'dds': return ddsChannels(bytes);
    case 'png': return pngChannels(bytes);
    case 'jpeg': return RGB;
    case 'webp': return webpChannels(bytes);
    case 'bmp': return bmpChannels(bytes);
    case 'exr': return exrChannels(bytes);
    case 'hdr': return RGB;
    case 'tiff': return tiffChannels(bytes);
    default: return ALL_TEXTURE_CHANNELS;
  }
}
