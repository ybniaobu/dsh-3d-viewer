import { BC6H_ANCHOR_2, BC6H_MODES, BC6H_PARTITION_2 } from './bc6h-tables.js';

const ALPHA_ONE = 0x3C00;
const WEIGHTS_3 = [0, 9, 18, 27, 37, 46, 55, 64];
const WEIGHTS_4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];

/**
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Little-endian uint32.
 */
function readU32(bytes, offset) {
  return (
    bytes[offset]
    | (bytes[offset + 1] << 8)
    | (bytes[offset + 2] << 16)
    | (bytes[offset + 3] << 24)
  ) >>> 0;
}

/**
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Block offset.
 * @returns {{ read: (count: number) => number }} Bit reader.
 */
function createBitReader(bytes, offset) {
  const words = [
    readU32(bytes, offset),
    readU32(bytes, offset + 4),
    readU32(bytes, offset + 8),
    readU32(bytes, offset + 12),
  ];
  let position = 0;
  return {
    read(count) {
      if (count === 0) return 0;
      const wordIndex = position >>> 5;
      const bitIndex = position & 31;
      let value = words[wordIndex] >>> bitIndex;
      if (bitIndex + count > 32) {
        value |= words[wordIndex + 1] << (32 - bitIndex);
      }
      position += count;
      return value & ((1 << count) - 1);
    },
  };
}

/**
 * Read one descriptor bit field and place it at its endpoint bit offset.
 *
 * @param {{ read: (count: number) => number }} reader Bit reader.
 * @param {number} msb Most significant endpoint bit.
 * @param {number} lsb Least significant endpoint bit.
 * @returns {number} Positioned field value.
 */
function consumeField(reader, msb, lsb) {
  const reversed = msb < lsb;
  const high = reversed ? lsb : msb;
  const low = reversed ? msb : lsb;
  const count = high - low + 1;
  let bits = reader.read(count);
  if (reversed) {
    let value = 0;
    for (let index = 0; index < count; index += 1) {
      value = (value << 1) | (bits & 1);
      bits >>= 1;
    }
    bits = value;
  }
  return bits << low;
}

/**
 * @param {number} value Signed value.
 * @param {number} bits Bit width.
 * @returns {number} Sign-extended value.
 */
function signExtend(value, bits) {
  const mask = 1 << (bits - 1);
  return (value ^ mask) - mask;
}

/**
 * Map a raw BC6H mode bit pattern to its block descriptor.
 *
 * @param {number} mode Raw mode bits.
 * @returns {number} Descriptor index, or -1 for a reserved mode.
 */
function modeToIndex(mode) {
  if (mode <= 3) return mode;
  if ((mode & 2) !== 0) {
    if (mode <= 18) return (mode >> 1) + 1 + (mode & 1);
    if (mode === 22 || mode === 26 || mode === 30) return (mode >> 2) + 6;
  }
  return -1;
}

/**
 * @param {number} value Quantized endpoint component.
 * @param {number} bits Component precision.
 * @param {boolean} signed Signed BC6H format.
 * @returns {number} Unquantized value.
 */
function unquantize(value, bits, signed) {
  if (!signed) {
    if (bits >= 15) return value;
    if (value === 0) return 0;
    if (value === (1 << bits) - 1) return 0xFFFF;
    return Math.floor(((value * 65536) + 0x8000) / (1 << bits));
  }
  if (bits >= 16) return value;
  let sign = 0;
  let magnitude = value;
  if (magnitude < 0) {
    sign = 1;
    magnitude = -magnitude;
  }
  let result;
  if (magnitude === 0) result = 0;
  else if (magnitude >= ((1 << (bits - 1)) - 1)) result = 0x7FFF;
  else result = Math.floor(((magnitude * 32768) + 0x4000) / (1 << (bits - 1)));
  return sign === 1 ? -result : result;
}

/**
 * @param {number} value Interpolated unquantized component.
 * @param {boolean} signed Signed BC6H format.
 * @returns {number} Half-float bit pattern.
 */
function finishUnquantize(value, signed) {
  if (!signed) return ((value * 31) >> 6) & 0xFFFF;
  const negative = value < 0;
  const magnitude = negative ? -value : value;
  let result = (magnitude * 31) >> 5;
  if (result === 0x8000) result = 0;
  if (negative) result |= 0x8000;
  if (result === 0x8000) result = 0;
  return result & 0xFFFF;
}

/**
 * Decode one 16-byte BC6H block into RGBA half-float bits.
 *
 * @param {Uint8Array} bytes DDS bytes.
 * @param {number} offset Block offset.
 * @param {Uint16Array} out RGBA half-float output.
 * @param {number} width Output width.
 * @param {number} height Output height.
 * @param {number} blockX Block column.
 * @param {number} blockY Block row.
 * @param {boolean} signed Signed BC6H format.
 * @returns {void}
 */
export function decodeBc6hBlock(bytes, offset, out, width, height, blockX, blockY, signed) {
  const writePixel = (localX, localY, red, green, blue) => {
    const x = blockX * 4 + localX;
    const y = blockY * 4 + localY;
    if (x >= width || y >= height) return;
    const target = (y * width + x) * 4;
    out[target] = red;
    out[target + 1] = green;
    out[target + 2] = blue;
    out[target + 3] = ALPHA_ONE;
  };

  const reader = createBitReader(bytes, offset);
  const firstByte = bytes[offset];
  const modeValue = (firstByte & 0x02) === 0 ? reader.read(2) : reader.read(5);
  const blockIndex = modeToIndex(modeValue);
  if (blockIndex === -1) {
    for (let pixel = 0; pixel < 16; pixel += 1) {
      writePixel(pixel & 3, pixel >> 2, 0, 0, 0);
    }
    return;
  }

  const mode = BC6H_MODES[blockIndex];
  const endpointCount = mode.partitionCount * 2;
  const endpoints = Array.from({ length: 4 }, () => [0, 0, 0]);
  const sizes = Array.from({ length: 4 }, () => [mode.endpointBits, mode.endpointBits, mode.endpointBits]);
  if (mode.hasDelta) {
    for (let endpoint = 1; endpoint < endpointCount; endpoint += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        sizes[endpoint][channel] = mode.deltaBits[channel];
      }
    }
  }

  let partition = 0;
  for (const [endpointIndex, channel, msb, lsb] of mode.fields) {
    const bits = consumeField(reader, msb, lsb);
    if (endpointIndex === -1) partition |= bits;
    else endpoints[endpointIndex][channel] |= bits;
  }

  if (signed) {
    for (let endpoint = 0; endpoint < endpointCount; endpoint += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        endpoints[endpoint][channel] = signExtend(
          endpoints[endpoint][channel],
          sizes[endpoint][channel],
        );
      }
    }
  } else if (mode.hasDelta) {
    for (let endpoint = 1; endpoint < endpointCount; endpoint += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        endpoints[endpoint][channel] = signExtend(
          endpoints[endpoint][channel],
          sizes[endpoint][channel],
        );
      }
    }
  }

  if (mode.hasDelta) {
    for (let endpoint = 1; endpoint < endpointCount; endpoint += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        const bits = sizes[0][channel];
        let value = (endpoints[0][channel] + endpoints[endpoint][channel]) & ((1 << bits) - 1);
        if (signed) value = signExtend(value, bits);
        endpoints[endpoint][channel] = value;
        sizes[endpoint][channel] = bits;
      }
    }
  }

  for (let endpoint = 0; endpoint < endpointCount; endpoint += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      endpoints[endpoint][channel] = unquantize(
        endpoints[endpoint][channel],
        sizes[endpoint][channel],
        signed,
      );
    }
  }

  const indexBits = mode.partitionCount === 1 ? 4 : 3;
  const weights = mode.partitionCount === 1 ? WEIGHTS_4 : WEIGHTS_3;
  for (let pixel = 0; pixel < 16; pixel += 1) {
    const anchor = mode.partitionCount === 1
      ? pixel === 0
      : pixel === 0 || pixel === BC6H_ANCHOR_2[partition];
    const index = reader.read(indexBits - (anchor ? 1 : 0));
    const firstEndpoint = mode.partitionCount === 1
      ? 0
      : (BC6H_PARTITION_2[partition].charCodeAt(pixel) - 48) * 2;
    const first = endpoints[firstEndpoint];
    const second = endpoints[firstEndpoint + 1];
    const weight = weights[index];
    const red = finishUnquantize(
      (first[0] * (64 - weight) + second[0] * weight + 32) >> 6,
      signed,
    );
    const green = finishUnquantize(
      (first[1] * (64 - weight) + second[1] * weight + 32) >> 6,
      signed,
    );
    const blue = finishUnquantize(
      (first[2] * (64 - weight) + second[2] * weight + 32) >> 6,
      signed,
    );
    writePixel(pixel & 3, pixel >> 2, red, green, blue);
  }
}
