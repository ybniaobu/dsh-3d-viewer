import {
  DataTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import { decodeBc7Block } from './bc7.js';
import { decodeBc6hBlock } from './bc6h.js';

const DDS_MAGIC = 0x20534444;
const DDS_HEADER_BYTES = 124;
const DDS_PIXELFORMAT_OFFSET = 76;
const DX10_HEADER_BYTES = 20;
const DDSD_PITCH = 0x8;
const DDPF_RGB = 0x40;
const DDSCAPS2_CUBEMAP = 0x200;
const DDSCAPS2_VOLUME = 0x200000;

const DX10_FORMATS = new Map([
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
 * @returns {string} Four-byte ASCII tag.
 */
function fourCC(bytes, offset) {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

/**
 * @param {Uint8Array} bytes DDS bytes.
 * @returns {object} Parsed DDS header.
 */
function parseHeader(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 128 || view.getUint32(0, true) !== DDS_MAGIC) {
    throw new Error('Invalid DDS header.');
  }
  const headerSize = view.getUint32(4, true);
  if (headerSize < DDS_HEADER_BYTES || bytes.byteLength < 4 + headerSize) {
    throw new Error('Invalid DDS header size.');
  }
  const width = view.getUint32(16, true);
  const height = view.getUint32(12, true);
  if (width === 0 || height === 0) throw new Error('The DDS texture has no dimensions.');

  const flags = view.getUint32(8, true);
  const pixelFormatFlags = view.getUint32(DDS_PIXELFORMAT_OFFSET + 4, true);
  const formatTag = fourCC(bytes, DDS_PIXELFORMAT_OFFSET + 8);
  const caps2 = view.getUint32(112, true);
  if ((caps2 & (DDSCAPS2_CUBEMAP | DDSCAPS2_VOLUME)) !== 0) {
    throw new Error('DDS cubemap and volume textures are not supported.');
  }
  let dataOffset = 4 + headerSize;

  if (formatTag === 'DX10') {
    if (bytes.byteLength < dataOffset + DX10_HEADER_BYTES) {
      throw new Error('The DDS DX10 header is truncated.');
    }
    const dxgiFormat = view.getUint32(dataOffset, true);
    const dimension = view.getUint32(dataOffset + 4, true);
    const arraySize = view.getUint32(dataOffset + 12, true);
    if (dimension !== 3 || arraySize !== 1) {
      throw new Error('Only single 2D DDS textures are supported.');
    }
    const format = DX10_FORMATS.get(dxgiFormat);
    if (format === undefined) {
      throw new Error(`Unsupported DDS DXGI format: ${dxgiFormat}.`);
    }
    return {
      kind: 'block',
      format,
      width,
      height,
      dataOffset: dataOffset + DX10_HEADER_BYTES,
      signed: format === 'bc6h' && dxgiFormat === 96,
    };
  }
  if (formatTag === 'DXT1') return { kind: 'block', format: 'bc1', width, height, dataOffset };
  if (formatTag === 'DXT3') return { kind: 'block', format: 'bc2', width, height, dataOffset };
  if (formatTag === 'DXT5') return { kind: 'block', format: 'bc3', width, height, dataOffset };
  if (formatTag === 'ATI1' || formatTag === 'BC4U') {
    return { kind: 'block', format: 'bc4', width, height, dataOffset };
  }
  if (formatTag === 'ATI2' || formatTag === 'BC5U') {
    return { kind: 'block', format: 'bc5', width, height, dataOffset };
  }

  if ((pixelFormatFlags & DDPF_RGB) !== 0) {
    const bitCount = view.getUint32(88, true);
    if (bitCount !== 8 && bitCount !== 16 && bitCount !== 24 && bitCount !== 32) {
      throw new Error(`Unsupported DDS pixel depth: ${bitCount}.`);
    }
    const minimumPitch = Math.ceil((width * bitCount) / 8);
    const candidatePitch = (flags & DDSD_PITCH) !== 0 ? view.getUint32(20, true) : 0;
    const pitch = candidatePitch >= minimumPitch
      ? candidatePitch
      : Math.ceil(minimumPitch / 4) * 4;
    return {
      kind: 'rgb',
      width,
      height,
      dataOffset,
      bitCount,
      pitch,
      masks: {
        red: view.getUint32(92, true),
        green: view.getUint32(96, true),
        blue: view.getUint32(100, true),
        alpha: view.getUint32(104, true),
      },
    };
  }
  throw new Error(`Unsupported DDS format: ${formatTag.trim() || 'unknown'}.`);
}

/**
 * Extract one channel from an uncompressed pixel using its DDS bit mask.
 *
 * @param {number} value Packed pixel value.
 * @param {number} mask Channel mask.
 * @param {number} fallback Value when the mask is absent.
 * @returns {number} Byte value.
 */
function maskedChannel(value, mask, fallback) {
  if (mask === 0) return fallback;
  let shift = 0;
  while (shift < 32 && ((mask >>> shift) & 1) === 0) shift += 1;
  const max = mask >>> shift;
  if (max === 0) return fallback;
  return Math.round((((value & mask) >>> shift) * 255) / max);
}

/**
 * @param {Uint8Array} bytes DDS bytes.
 * @param {object} header Parsed header.
 * @param {Uint8Array} out RGBA output.
 * @returns {void}
 */
function decodeUncompressed(bytes, header, out) {
  const { width, height, dataOffset, pitch, bitCount, masks } = header;
  if (bytes.byteLength < dataOffset + pitch * height) {
    throw new Error('The DDS texture is truncated.');
  }
  const bytesPerPixel = bitCount >> 3;
  for (let y = 0; y < height; y += 1) {
    const row = dataOffset + y * pitch;
    for (let x = 0; x < width; x += 1) {
      const pixel = row + x * bytesPerPixel;
      let value = 0;
      for (let index = 0; index < bytesPerPixel; index += 1) {
        value |= bytes[pixel + index] << (index * 8);
      }
      value >>>= 0;
      const target = (y * width + x) * 4;
      out[target] = maskedChannel(value, masks.red, 0);
      out[target + 1] = maskedChannel(value, masks.green, 0);
      out[target + 2] = maskedChannel(value, masks.blue, 0);
      out[target + 3] = maskedChannel(value, masks.alpha, 255);
    }
  }
}

/**
 * Write one pixel when it remains inside the image edge.
 *
 * @param {Uint8Array} out RGBA output.
 * @param {number} width Output width.
 * @param {number} height Output height.
 * @param {number} x Pixel x.
 * @param {number} y Pixel y.
 * @param {number} red Red channel.
 * @param {number} green Green channel.
 * @param {number} blue Blue channel.
 * @param {number} alpha Alpha channel.
 * @returns {void}
 */
function writePixel(out, width, height, x, y, red, green, blue, alpha) {
  if (x >= width || y >= height) return;
  const target = (y * width + x) * 4;
  out[target] = red;
  out[target + 1] = green;
  out[target + 2] = blue;
  out[target + 3] = alpha;
}

/**
 * Decode one BC1/BC2/BC3 colour block into the output.
 *
 * @param {Uint8Array} bytes DDS bytes.
 * @param {number} offset Block offset.
 * @param {Uint8Array} out RGBA output.
 * @param {number} width Output width.
 * @param {number} height Output height.
 * @param {number} blockX Block column.
 * @param {number} blockY Block row.
 * @param {boolean} forceFourColour Whether DXT3/DXT5 always use four colours.
 * @returns {void}
 */
function decodeColourBlock(bytes, offset, out, width, height, blockX, blockY, forceFourColour) {
  const color0 = u16le(bytes, offset);
  const color1 = u16le(bytes, offset + 2);
  const indices = (
    bytes[offset + 4]
    | (bytes[offset + 5] << 8)
    | (bytes[offset + 6] << 16)
    | (bytes[offset + 7] << 24)
  ) >>> 0;
  const palette = new Uint8Array(16);
  const set565 = (target, value) => {
    const red = (value >> 11) & 0x1f;
    const green = (value >> 5) & 0x3f;
    const blue = value & 0x1f;
    palette[target] = (red << 3) | (red >> 2);
    palette[target + 1] = (green << 2) | (green >> 4);
    palette[target + 2] = (blue << 3) | (blue >> 2);
    palette[target + 3] = 255;
  };
  set565(0, color0);
  set565(4, color1);
  const fourColour = forceFourColour || color0 > color1;
  if (fourColour) {
    for (let channel = 0; channel < 3; channel += 1) {
      palette[8 + channel] = Math.round((2 * palette[channel] + palette[4 + channel]) / 3);
      palette[12 + channel] = Math.round((palette[channel] + 2 * palette[4 + channel]) / 3);
    }
    palette[11] = 255;
    palette[15] = 255;
  } else {
    for (let channel = 0; channel < 3; channel += 1) {
      palette[8 + channel] = Math.round((palette[channel] + palette[4 + channel]) / 2);
    }
    palette[11] = 255;
    palette[15] = 0;
  }
  const baseX = blockX * 4;
  const baseY = blockY * 4;
  for (let py = 0; py < 4; py += 1) {
    for (let px = 0; px < 4; px += 1) {
      const index = (indices >>> (2 * (py * 4 + px))) & 3;
      const source = index * 4;
      writePixel(
        out,
        width,
        height,
        baseX + px,
        baseY + py,
        palette[source],
        palette[source + 1],
        palette[source + 2],
        palette[source + 3],
      );
    }
  }
}

/**
 * Decode a BC3/BC4-style alpha block into 16 alpha values.
 *
 * @param {Uint8Array} bytes DDS bytes.
 * @param {number} offset Block offset.
 * @returns {Uint8Array} Sixteen decoded alpha values.
 */
function decodeAlphaBlock(bytes, offset) {
  const alpha0 = bytes[offset];
  const alpha1 = bytes[offset + 1];
  const palette = new Uint8Array(8);
  palette[0] = alpha0;
  palette[1] = alpha1;
  if (alpha0 > alpha1) {
    for (let index = 2; index < 8; index += 1) {
      palette[index] = Math.round(((8 - index) * alpha0 + (index - 1) * alpha1) / 7);
    }
  } else {
    for (let index = 2; index < 6; index += 1) {
      palette[index] = Math.round(((6 - index) * alpha0 + (index - 1) * alpha1) / 5);
    }
    palette[6] = 0;
    palette[7] = 255;
  }
  const result = new Uint8Array(16);
  for (let index = 0; index < 16; index += 1) {
    const bit = index * 3;
    const byteIndex = offset + 2 + (bit >> 3);
    const shift = bit & 7;
    const value = (
      (bytes[byteIndex] ?? 0)
      | ((bytes[byteIndex + 1] ?? 0) << 8)
      | ((bytes[byteIndex + 2] ?? 0) << 16)
    ) >>> shift & 7;
    result[index] = palette[value];
  }
  return result;
}

/**
 * Decode one BC4 block into grayscale RGBA.
 *
 * @param {Uint8Array} bytes DDS bytes.
 * @param {number} offset Block offset.
 * @param {Uint8Array} out RGBA output.
 * @param {number} width Output width.
 * @param {number} height Output height.
 * @param {number} blockX Block column.
 * @param {number} blockY Block row.
 * @returns {void}
 */
function decodeBc4Block(bytes, offset, out, width, height, blockX, blockY) {
  const values = decodeAlphaBlock(bytes, offset);
  for (let index = 0; index < 16; index += 1) {
    const x = blockX * 4 + (index & 3);
    const y = blockY * 4 + (index >> 2);
    const value = values[index];
    writePixel(out, width, height, x, y, value, value, value, 255);
  }
}

/**
 * Decode one BC5 block as a tangent-space normal map.
 *
 * @param {Uint8Array} bytes DDS bytes.
 * @param {number} offset Block offset.
 * @param {Uint8Array} out RGBA output.
 * @param {number} width Output width.
 * @param {number} height Output height.
 * @param {number} blockX Block column.
 * @param {number} blockY Block row.
 * @returns {void}
 */
function decodeBc5Block(bytes, offset, out, width, height, blockX, blockY) {
  const red = decodeAlphaBlock(bytes, offset);
  const green = decodeAlphaBlock(bytes, offset + 8);
  for (let index = 0; index < 16; index += 1) {
    const x = blockX * 4 + (index & 3);
    const y = blockY * 4 + (index >> 2);
    const nx = (red[index] / 255) * 2 - 1;
    const ny = (green[index] / 255) * 2 - 1;
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const blue = Math.round((nz * 0.5 + 0.5) * 255);
    writePixel(out, width, height, x, y, red[index], green[index], blue, 255);
  }
}

/**
 * Decode one DXT/BC texture into a top-down RGBA DataTexture.
 *
 * Supported formats: BC1/BC2/BC3 (DXT1/DXT3/DXT5), BC4/BC5, BC6H HDR
 * (DX10 UF16/SF16), BC7, and uncompressed 8/16/24/32-bit RGB/RGBA DDS files
 * with bit masks. BC4 is expanded to grayscale; BC5 is expanded to a
 * tangent-space normal map with a reconstructed blue channel. BC6H returns a
 * half-float HDR texture without alpha. Only the first mip level is used;
 * mipmaps are generated from the decoded pixels.
 *
 * @param {ArrayBuffer | Uint8Array} buffer Complete DDS bytes.
 * @returns {import('three').DataTexture} Decoded texture.
 */
export function decodeDds(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const header = parseHeader(bytes);
  if (header.format === 'bc6h') {
    const out = new Uint16Array(header.width * header.height * 4);
    const blocksX = Math.ceil(header.width / 4);
    const blocksY = Math.ceil(header.height / 4);
    if (bytes.byteLength < header.dataOffset + blocksX * blocksY * 16) {
      throw new Error('The DDS texture is truncated.');
    }
    let offset = header.dataOffset;
    for (let blockY = 0; blockY < blocksY; blockY += 1) {
      for (let blockX = 0; blockX < blocksX; blockX += 1) {
        decodeBc6hBlock(
          bytes,
          offset,
          out,
          header.width,
          header.height,
          blockX,
          blockY,
          header.signed === true,
        );
        offset += 16;
      }
    }
    const texture = new DataTexture(out, header.width, header.height, RGBAFormat, HalfFloatType);
    texture.colorSpace = NoColorSpace;
    // DDS stores rows top-down. Three's flipY=true matches the TGA/HDR
    // convention: it flips the rows on GPU upload, and the texture preview
    // uses the same flag to keep the standalone WebGL view upright.
    texture.flipY = true;
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.unpackAlignment = 1;
    texture.userData.dsh3dHdr = true;
    texture.needsUpdate = true;
    return texture;
  }
  const out = new Uint8Array(header.width * header.height * 4);
  if (header.kind === 'rgb') {
    decodeUncompressed(bytes, header, out);
  } else {
    const blockBytes = header.format === 'bc1' || header.format === 'bc4' ? 8 : 16;
    const blocksX = Math.ceil(header.width / 4);
    const blocksY = Math.ceil(header.height / 4);
    if (bytes.byteLength < header.dataOffset + blocksX * blocksY * blockBytes) {
      throw new Error('The DDS texture is truncated.');
    }
    let offset = header.dataOffset;
    for (let blockY = 0; blockY < blocksY; blockY += 1) {
      for (let blockX = 0; blockX < blocksX; blockX += 1) {
        if (header.format === 'bc1') {
          decodeColourBlock(bytes, offset, out, header.width, header.height, blockX, blockY, false);
        } else if (header.format === 'bc2') {
          decodeColourBlock(bytes, offset + 8, out, header.width, header.height, blockX, blockY, true);
          for (let index = 0; index < 16; index += 1) {
            const nibble = (bytes[offset + (index >> 1)] >> ((index & 1) * 4)) & 0x0f;
            const x = blockX * 4 + (index & 3);
            const y = blockY * 4 + (index >> 2);
            if (x < header.width && y < header.height) {
              out[(y * header.width + x) * 4 + 3] = nibble * 17;
            }
          }
        } else if (header.format === 'bc3') {
          const alpha = decodeAlphaBlock(bytes, offset);
          decodeColourBlock(bytes, offset + 8, out, header.width, header.height, blockX, blockY, true);
          for (let index = 0; index < 16; index += 1) {
            const x = blockX * 4 + (index & 3);
            const y = blockY * 4 + (index >> 2);
            if (x < header.width && y < header.height) {
              out[(y * header.width + x) * 4 + 3] = alpha[index];
            }
          }
        } else if (header.format === 'bc4') {
          decodeBc4Block(bytes, offset, out, header.width, header.height, blockX, blockY);
        } else if (header.format === 'bc5') {
          decodeBc5Block(bytes, offset, out, header.width, header.height, blockX, blockY);
        } else {
          decodeBc7Block(bytes, offset, out, header.width, header.height, blockX, blockY);
        }
        offset += blockBytes;
      }
    }
  }
  const texture = new DataTexture(out, header.width, header.height, RGBAFormat, UnsignedByteType);
  texture.colorSpace = NoColorSpace;
  texture.flipY = true;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
