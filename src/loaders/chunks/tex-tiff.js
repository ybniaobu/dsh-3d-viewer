import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import { readTiffTags } from '../../core/tiff-info.js';

const REVERSE_BITS = new Uint8Array(256);
const HOST_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
for (let value = 0; value < 256; value += 1) {
  let source = value;
  let reversed = 0;
  for (let bit = 0; bit < 8; bit += 1) {
    reversed = (reversed << 1) | (source & 1);
    source >>= 1;
  }
  REVERSE_BITS[value] = reversed;
}

/**
 * @param {Uint8Array} data Segment bytes.
 * @returns {void}
 */
function reverseBits(data) {
  for (let index = 0; index < data.length; index += 1) {
    data[index] = REVERSE_BITS[data[index]];
  }
}

/**
 * @param {number} value Raw sample.
 * @param {number} bits Bits per sample.
 * @returns {number} Eight-bit value.
 */
function toByte(value, bits) {
  if (bits === 8) return value;
  if (bits === 16) return value >>> 8;
  if (bits === 32) return value >>> 24;
  return Math.round((value * 255) / ((1 << bits) - 1));
}

const LINEAR_TO_SRGB = new Uint8Array(65536);
for (let index = 0; index < LINEAR_TO_SRGB.length; index += 1) {
  const value = index / (LINEAR_TO_SRGB.length - 1);
  const encoded = value <= 0.0031308
    ? value * 12.92
    : 1.055 * (value ** (1 / 2.4)) - 0.055;
  LINEAR_TO_SRGB[index] = Math.round(Math.min(1, Math.max(0, encoded)) * 255);
}

/**
 * @param {number} value Linear sample.
 * @returns {number} Linear sample clamped to the displayable range.
 */
function clampUnit(value) {
  if (!(value > 0)) return 0;
  return value >= 1 ? 1 : value;
}

/**
 * @param {number} value Linear RGB sample.
 * @returns {number} Eight-bit sRGB value.
 */
function linearToSrgbByte(value) {
  return LINEAR_TO_SRGB[Math.round(clampUnit(value) * 65535)];
}

/**
 * Apply Reinhard tone mapping to a linear HDR color and encode it as sRGB.
 *
 * @param {number} value Linear HDR sample.
 * @returns {number} Eight-bit sRGB value.
 */
function toneMappedToSrgbByte(value) {
  if (!Number.isFinite(value)) return value > 0 ? 255 : 0;
  if (!(value > 0)) return 0;
  return LINEAR_TO_SRGB[Math.round((value / (1 + value)) * 65535)];
}

/**
 * @param {number} value Linear sample such as alpha.
 * @returns {number} Eight-bit linear value.
 */
function unitToByte(value) {
  return Math.round(clampUnit(value) * 255);
}

/**
 * @param {number} value Raw IEEE half-float bits.
 * @returns {number} JavaScript number.
 */
function halfToFloat(value) {
  const sign = (value & 0x8000) === 0 ? 1 : -1;
  const exponent = (value >> 10) & 0x1f;
  const fraction = value & 0x3ff;
  if (exponent === 0) return sign * (2 ** -14) * (fraction / 1024);
  if (exponent === 31) return fraction === 0 ? sign * Infinity : NaN;
  return sign * (2 ** (exponent - 15)) * (1 + fraction / 1024);
}

/**
 * @param {Uint8Array} data Segment bytes.
 * @param {DataView} view DataView over the segment.
 * @param {number} rowOffset Start of the row.
 * @param {number} sampleIndex Sample position in the row.
 * @param {number} bits Bits per sample.
 * @param {boolean} littleEndian Byte order.
 * @returns {number} Floating-point sample.
 */
function readFloatSample(data, view, rowOffset, sampleIndex, bits, littleEndian) {
  const offset = rowOffset + sampleIndex * (bits >> 3);
  return bits === 32
    ? view.getFloat32(offset, littleEndian)
    : halfToFloat(view.getUint16(offset, littleEndian));
}

/**
 * @param {Uint8Array} data Segment bytes.
 * @param {DataView} view DataView over the segment.
 * @param {number} rowOffset Start of the row.
 * @param {number} sampleIndex Sample position in the row.
 * @param {number} bits Bits per sample.
 * @param {boolean} littleEndian Byte order.
 * @returns {number} Raw sample.
 */
function readSample(data, view, rowOffset, sampleIndex, bits, littleEndian) {
  if (bits === 8) return data[rowOffset + sampleIndex];
  if (bits === 16) return view.getUint16(rowOffset + sampleIndex * 2, littleEndian);
  if (bits === 32) return view.getUint32(rowOffset + sampleIndex * 4, littleEndian);
  const bitPosition = sampleIndex * bits;
  const byte = data[rowOffset + (bitPosition >> 3)];
  const shift = 8 - bits - (bitPosition & 7);
  return (byte >> shift) & ((1 << bits) - 1);
}

/**
 * Undo the floating-point predictor by accumulating byte planes and then
 * restoring the declared byte order of each sample.
 *
 * @param {Uint8Array} data Segment bytes.
 * @param {number} rows Rows in the segment.
 * @param {number} bytesPerRow Bytes per segment row.
 * @param {number} samplesPerUnit Samples per pixel in the segment.
 * @param {number} bits Bits per sample.
 * @param {boolean} littleEndian Byte order.
 * @returns {Uint8Array} Interleaved segment bytes in the declared byte order.
 */
function undoFloatPredictor(data, rows, bytesPerRow, samplesPerUnit, bits, littleEndian) {
  const bytesPerSample = bits >> 3;
  const samplesPerRow = bytesPerRow / bytesPerSample;
  if (!Number.isInteger(samplesPerRow)) {
    throw new Error('The TIFF floating-point row size is invalid.');
  }
  const output = new Uint8Array(data.length);
  const words = bytesPerSample === 4
    ? new Uint32Array(output.buffer)
    : new Uint16Array(output.buffer);
  for (let y = 0; y < rows; y += 1) {
    const start = y * bytesPerRow;
    let index = samplesPerUnit;
    for (; index + 3 < bytesPerRow; index += 4) {
      data[start + index] = (data[start + index] + data[start + index - samplesPerUnit]) & 255;
      data[start + index + 1] = (
        data[start + index + 1] + data[start + index + 1 - samplesPerUnit]
      ) & 255;
      data[start + index + 2] = (
        data[start + index + 2] + data[start + index + 2 - samplesPerUnit]
      ) & 255;
      data[start + index + 3] = (
        data[start + index + 3] + data[start + index + 3 - samplesPerUnit]
      ) & 255;
    }
    for (; index < bytesPerRow; index += 1) {
      data[start + index] = (data[start + index] + data[start + index - samplesPerUnit]) & 255;
    }
    const rowStart = y * samplesPerRow;
    const plane1 = start + samplesPerRow;
    const plane2 = plane1 + samplesPerRow;
    const plane3 = plane2 + samplesPerRow;
    for (let sample = 0; sample < samplesPerRow; sample += 1) {
      if (bytesPerSample === 4) {
        words[rowStart + sample] = littleEndian
          ? data[plane3 + sample]
            | (data[plane2 + sample] << 8)
            | (data[plane1 + sample] << 16)
            | (data[start + sample] << 24)
          : data[start + sample]
            | (data[plane1 + sample] << 8)
            | (data[plane2 + sample] << 16)
            | (data[plane3 + sample] << 24);
      } else {
        words[rowStart + sample] = littleEndian
          ? data[plane1 + sample] | (data[start + sample] << 8)
          : data[start + sample] | (data[plane1 + sample] << 8);
      }
    }
  }
  return output;
}

/**
 * Undo horizontal differencing after decompression.
 *
 * @param {Uint8Array} data Segment bytes.
 * @param {number} rows Rows in the segment.
 * @param {number} bytesPerRow Bytes per segment row.
 * @param {number} samplesPerUnit Samples per pixel in the segment.
 * @param {number} bits Bits per sample.
 * @param {boolean} littleEndian Byte order.
 * @param {number} predictor TIFF predictor tag.
 * @param {boolean} floatingPoint Whether samples use IEEE floating point.
 * @returns {Uint8Array} Segment bytes ready for sample extraction.
 */
function applyPredictor(
  data,
  rows,
  bytesPerRow,
  samplesPerUnit,
  bits,
  littleEndian,
  predictor,
  floatingPoint,
) {
  if (predictor === 1) return data;
  if (predictor === 3) {
    if (!floatingPoint) throw new Error('TIFF Predictor 3 requires floating-point samples.');
    if (bits !== 16 && bits !== 32) {
      throw new Error(`Unsupported floating-point TIFF predictor depth: ${bits}.`);
    }
    return undoFloatPredictor(data, rows, bytesPerRow, samplesPerUnit, bits, littleEndian);
  }
  if (predictor !== 2) throw new Error(`Unsupported TIFF predictor: ${predictor}.`);
  if (floatingPoint) {
    throw new Error('TIFF Predictor 2 is not supported for floating-point samples.');
  }
  if (bits !== 8 && bits !== 16 && bits !== 32) {
    throw new Error(`Unsupported TIFF predictor depth: ${bits}.`);
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const step = samplesPerUnit * (bits >> 3);
  for (let row = 0; row < rows; row += 1) {
    const start = row * bytesPerRow;
    if (bits === 8) {
      for (let index = step; index < bytesPerRow; index += 1) {
        data[start + index] = (data[start + index] + data[start + index - step]) & 0xff;
      }
    } else if (bits === 16) {
      for (let index = step; index < bytesPerRow; index += 2) {
        const value = view.getUint16(start + index, littleEndian);
        const previous = view.getUint16(start + index - step, littleEndian);
        view.setUint16(start + index, (value + previous) & 0xffff, littleEndian);
      }
    } else {
      for (let index = step; index < bytesPerRow; index += 4) {
        const value = view.getUint32(start + index, littleEndian);
        const previous = view.getUint32(start + index - step, littleEndian);
        view.setUint32(start + index, (value + previous) >>> 0, littleEndian);
      }
    }
  }
  return data;
}

/**
 * @param {Uint8Array} input PackBits stream.
 * @param {number} expected Expected decoded bytes.
 * @returns {Uint8Array} Decoded bytes.
 */
function decodePackBits(input, expected) {
  const output = new Uint8Array(expected);
  let source = 0;
  let target = 0;
  while (source < input.length && target < expected) {
    const header = input[source];
    source += 1;
    if (header <= 127) {
      const count = Math.min(header + 1, input.length - source, expected - target);
      output.set(input.subarray(source, source + count), target);
      source += count;
      target += count;
    } else if (header >= 129) {
      const count = Math.min(257 - header, expected - target);
      if (source >= input.length) break;
      output.fill(input[source], target, target + count);
      source += 1;
      target += count;
    }
  }
  if (target < expected) throw new Error('The TIFF PackBits data is truncated.');
  return output;
}

/**
 * Append one dictionary string when a code would exceed the output.
 *
 * @param {Uint8Array} output Output buffer.
 * @param {number} target Current output offset.
 * @param {number} expected Output length.
 * @param {number} code Dictionary code.
 * @param {Int16Array} prefix Dictionary prefixes.
 * @param {Uint8Array} suffix Dictionary suffixes.
 * @param {Uint8Array} stack Expansion scratch buffer.
 * @returns {number} Updated output offset.
 */
function appendLzwString(output, target, expected, code, prefix, suffix, stack) {
  let length = 0;
  let current = code;
  while (current >= 0) {
    stack[length] = suffix[current];
    length += 1;
    current = prefix[current];
  }
  for (let index = length - 1; index >= 0 && target < expected; index -= 1) {
    output[target] = stack[index];
    target += 1;
  }
  return target;
}

/**
 * Decode a TIFF LZW stream.
 *
 * @param {Uint8Array} input LZW stream.
 * @param {number} expected Expected decoded bytes.
 * @returns {Uint8Array} Decoded bytes.
 */
function decodeLzw(input, expected) {
  const output = new Uint8Array(expected);
  const prefix = new Int16Array(4096).fill(-1);
  const suffix = new Uint8Array(4096);
  const first = new Uint8Array(4096);
  const lengths = new Uint16Array(4096);
  for (let code = 0; code < 256; code += 1) {
    suffix[code] = code;
    first[code] = code;
    lengths[code] = 1;
  }
  const stack = new Uint8Array(4096);
  let codeSize = 9;
  let nextCode = 258;
  let previous = -1;
  let bitBuffer = 0;
  let bitCount = 0;
  let position = 0;
  let target = 0;

  while (target < expected) {
    while (bitCount < codeSize) {
      if (position >= input.length) break;
      bitBuffer = (bitBuffer << 8) | input[position];
      position += 1;
      bitCount += 8;
    }
    if (bitCount < codeSize) break;
    bitCount -= codeSize;
    const code = (bitBuffer >>> bitCount) & ((1 << codeSize) - 1);
    bitBuffer = bitCount === 0 ? 0 : bitBuffer & ((1 << bitCount) - 1);
    if (code === 256) {
      codeSize = 9;
      nextCode = 258;
      previous = -1;
      continue;
    }
    if (code === 257) break;
    if (previous === -1) {
      if (code >= 256) throw new Error('Invalid TIFF LZW data.');
      output[target] = code;
      target += 1;
      previous = code;
      continue;
    }
    let currentFirst;
    if (code < nextCode) {
      const length = lengths[code];
      if (target + length <= expected) {
        let current = code;
        let write = target + length - 1;
        while (current >= 0) {
          output[write] = suffix[current];
          write -= 1;
          current = prefix[current];
        }
        target += length;
      } else {
        target = appendLzwString(output, target, expected, code, prefix, suffix, stack);
      }
      currentFirst = first[code];
    } else if (code === nextCode) {
      const length = lengths[previous];
      if (target + length + 1 <= expected) {
        let current = previous;
        let write = target + length - 1;
        while (current >= 0) {
          output[write] = suffix[current];
          write -= 1;
          current = prefix[current];
        }
        output[target + length] = first[previous];
        target += length + 1;
      } else {
        target = appendLzwString(
          output,
          target,
          expected,
          previous,
          prefix,
          suffix,
          stack,
        );
        if (target < expected) {
          output[target] = first[previous];
          target += 1;
        }
      }
      currentFirst = first[previous];
    } else {
      throw new Error('Invalid TIFF LZW code table.');
    }
    if (nextCode < 4096) {
      prefix[nextCode] = previous;
      suffix[nextCode] = currentFirst;
      first[nextCode] = first[previous];
      lengths[nextCode] = lengths[previous] + 1;
      nextCode += 1;
      // TIFF LZW switches code width one code early.
      if (nextCode === (1 << codeSize) - 1 && codeSize < 12) codeSize += 1;
    }
    previous = code;
  }
  if (target < expected) throw new Error('The TIFF LZW data is truncated.');
  return output;
}

/**
 * @param {Uint8Array} input Deflate stream.
 * @param {number} expected Expected decoded bytes.
 * @returns {Promise<Uint8Array>} Decoded bytes.
 */
async function inflateDeflate(input, expected) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('This browser cannot decode Deflate-compressed TIFF files.');
  }
  let lastError = null;
  for (const format of ['deflate', 'deflate-raw']) {
    try {
      const stream = new Blob([input.slice()]).stream()
        .pipeThrough(new DecompressionStream(format));
      const output = new Uint8Array(await new Response(stream).arrayBuffer());
      if (output.length >= expected) return output.subarray(0, expected);
      lastError = new Error('The TIFF Deflate data is truncated.');
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Could not decode the TIFF Deflate data.');
}

/**
 * @param {Uint8Array} bytes Complete TIFF bytes.
 * @param {number} offset Segment offset.
 * @param {number} count Segment byte count.
 * @param {number} compression TIFF compression tag.
 * @param {number} expected Expected decoded bytes.
 * @returns {Promise<Uint8Array>} Decompressed segment.
 */
async function decompressSegment(bytes, offset, count, compression, expected) {
  if (offset < 0 || count < 0 || offset > bytes.length || count > bytes.length - offset) {
    throw new Error('The TIFF image data is truncated.');
  }
  const input = bytes.subarray(offset, offset + count);
  if (compression === 1) {
    if (input.length < expected) throw new Error('The TIFF image data is truncated.');
    return input.slice(0, expected);
  }
  if (compression === 5) return decodeLzw(input, expected);
  if (compression === 8 || compression === 32946) {
    return inflateDeflate(input, expected);
  }
  if (compression === 32773) return decodePackBits(input, expected);
  throw new Error(`Unsupported TIFF compression: ${compression}.`);
}

/**
 * @param {Map<number, number[]>} tags TIFF tags.
 * @param {number} bits Bits per palette index.
 * @returns {{ count: number, red: Uint8Array, green: Uint8Array, blue: Uint8Array } | null} Palette.
 */
function buildPalette(tags, bits) {
  if (bits > 8) throw new Error(`Unsupported TIFF palette depth: ${bits}.`);
  const entries = 1 << bits;
  const colorMap = tags.get(320);
  if (colorMap === undefined || colorMap.length < entries * 3) {
    throw new Error('The TIFF palette is missing or truncated.');
  }
  const palette = {
    count: entries,
    red: new Uint8Array(entries),
    green: new Uint8Array(entries),
    blue: new Uint8Array(entries),
  };
  for (let index = 0; index < entries; index += 1) {
    palette.red[index] = colorMap[index] >> 8;
    palette.green[index] = colorMap[index + entries] >> 8;
    palette.blue[index] = colorMap[index + entries * 2] >> 8;
  }
  return palette;
}

/**
 * @param {Uint8Array} output RGBA output.
 * @param {number} target Output offset.
 * @param {Uint8Array} values Normalized samples.
 * @param {number} samples Total samples per pixel.
 * @param {number} photometric Photometric interpretation.
 * @param {{ count: number, red: Uint8Array, green: Uint8Array, blue: Uint8Array } | null} palette Palette.
 * @param {boolean} associatedAlpha Whether the alpha sample is associated.
 * @returns {void}
 */
function writePixel(output, target, values, samples, photometric, palette, associatedAlpha) {
  let red;
  let green;
  let blue;
  let alpha = 255;
  if (photometric === 0 || photometric === 1 || photometric === 4) {
    let gray = values[0];
    if (photometric === 0) gray = 255 - gray;
    red = gray;
    green = gray;
    blue = gray;
    if (samples >= 2) alpha = values[1];
  } else if (photometric === 2) {
    red = values[0];
    green = values[1];
    blue = values[2];
    if (samples >= 4) alpha = values[3];
  } else if (photometric === 3 && palette !== null) {
    const index = values[0];
    if (index < palette.count) {
      red = palette.red[index];
      green = palette.green[index];
      blue = palette.blue[index];
    } else {
      red = 0;
      green = 0;
      blue = 0;
    }
    if (samples >= 2) alpha = values[1];
  } else if (photometric === 5) {
    const cyan = values[0];
    const magenta = values[1];
    const yellow = values[2];
    const black = values[3];
    red = Math.round(((255 - cyan) * (255 - black)) / 255);
    green = Math.round(((255 - magenta) * (255 - black)) / 255);
    blue = Math.round(((255 - yellow) * (255 - black)) / 255);
    if (samples >= 5) alpha = values[4];
  } else {
    red = values[0] ?? 0;
    green = values[1] ?? 0;
    blue = values[2] ?? 0;
  }
  if (associatedAlpha && alpha < 255) {
    if (alpha === 0) {
      red = 0;
      green = 0;
      blue = 0;
    } else {
      red = Math.min(255, Math.round((red * 255) / alpha));
      green = Math.min(255, Math.round((green * 255) / alpha));
      blue = Math.min(255, Math.round((blue * 255) / alpha));
    }
  }
  output[target] = red;
  output[target + 1] = green;
  output[target + 2] = blue;
  output[target + 3] = alpha;
}

/**
 * Write one linear floating-point pixel as display-ready RGBA.
 *
 * @param {Uint8Array} output RGBA output.
 * @param {number} target Output offset.
 * @param {Float32Array} values Linear samples.
 * @param {number} samples Total samples per pixel.
 * @param {number} photometric Photometric interpretation.
 * @param {boolean} associatedAlpha Whether the alpha sample is associated.
 * @param {boolean} toneMapped Whether color uses HDR tone mapping.
 * @returns {number} Largest linear color sample before mapping.
 */
function writeFloatPixel(
  output,
  target,
  values,
  samples,
  photometric,
  associatedAlpha,
  toneMapped,
) {
  let red;
  let green;
  let blue;
  let alpha = 1;
  if (photometric === 0 || photometric === 1 || photometric === 4) {
    let gray = values[0];
    if (photometric === 0) gray = 1 - gray;
    red = gray;
    green = gray;
    blue = gray;
    if (samples >= 2) alpha = clampUnit(values[1]);
  } else if (photometric === 2) {
    red = values[0];
    green = values[1];
    blue = values[2];
    if (samples >= 4) alpha = clampUnit(values[3]);
  } else if (photometric === 5) {
    const cyan = values[0];
    const magenta = values[1];
    const yellow = values[2];
    const black = values[3];
    red = (1 - cyan) * (1 - black);
    green = (1 - magenta) * (1 - black);
    blue = (1 - yellow) * (1 - black);
    if (samples >= 5) alpha = clampUnit(values[4]);
  } else {
    red = values[0] ?? 0;
    green = values[1] ?? 0;
    blue = values[2] ?? 0;
  }
  if (associatedAlpha && alpha < 1) {
    if (alpha === 0) {
      red = 0;
      green = 0;
      blue = 0;
    } else {
      red /= alpha;
      green /= alpha;
      blue /= alpha;
    }
  }
  let maxColor = 0;
  if (red > maxColor) maxColor = red;
  if (green > maxColor) maxColor = green;
  if (blue > maxColor) maxColor = blue;
  const encode = toneMapped ? toneMappedToSrgbByte : linearToSrgbByte;
  output[target] = encode(red);
  output[target + 1] = encode(green);
  output[target + 2] = encode(blue);
  output[target + 3] = unitToByte(alpha);
  return maxColor;
}

/**
 * Apply the TIFF orientation tag to RGBA pixels.
 *
 * @param {Uint8Array} data RGBA pixels.
 * @param {number} width Source width.
 * @param {number} height Source height.
 * @param {number} orientation TIFF orientation tag.
 * @returns {{ data: Uint8Array, width: number, height: number }} Oriented pixels.
 */
function orientPixels(data, width, height, orientation) {
  if (orientation <= 1 || orientation > 8) return { data, width, height };
  const swap = orientation >= 5;
  const outputWidth = swap ? height : width;
  const outputHeight = swap ? width : height;
  const output = new Uint8Array(outputWidth * outputHeight * 4);
  for (let y = 0; y < outputHeight; y += 1) {
    for (let x = 0; x < outputWidth; x += 1) {
      let sourceX;
      let sourceY;
      switch (orientation) {
        case 2: sourceX = width - 1 - x; sourceY = y; break;
        case 3: sourceX = width - 1 - x; sourceY = height - 1 - y; break;
        case 4: sourceX = x; sourceY = height - 1 - y; break;
        case 5: sourceX = y; sourceY = x; break;
        case 6: sourceX = y; sourceY = height - 1 - x; break;
        case 7: sourceX = width - 1 - y; sourceY = height - 1 - x; break;
        case 8: sourceX = width - 1 - y; sourceY = x; break;
        default: sourceX = x; sourceY = y; break;
      }
      const source = (sourceY * width + sourceX) * 4;
      const target = (y * outputWidth + x) * 4;
      output[target] = data[source];
      output[target + 1] = data[source + 1];
      output[target + 2] = data[source + 2];
      output[target + 3] = data[source + 3];
    }
  }
  return { data: output, width: outputWidth, height: outputHeight };
}

/**
 * Decode a baseline TIFF image with the selected floating-point color mapping.
 *
 * @param {ArrayBuffer | Uint8Array} buffer Complete TIFF bytes.
 * @param {boolean} toneMapped Whether floating-point colors use HDR tone mapping.
 * @returns {Promise<{ texture: DataTexture, maxColor: number }>} Decoded texture and peak linear color.
 */
async function decodeTiffImage(buffer, toneMapped) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const metadata = readTiffTags(bytes);
  const { tags, littleEndian } = metadata;
  const width = metadata.width;
  const height = metadata.height;
  if (!(width > 0) || !(height > 0)) {
    throw new Error('The TIFF image has no dimensions.');
  }

  const compression = tags.get(259)?.[0] ?? 1;
  const bitsValues = tags.get(258) ?? [1];
  const bits = bitsValues[0];
  if (![1, 2, 4, 8, 16, 32].includes(bits)) {
    throw new Error(`Unsupported TIFF bits per sample: ${bits}.`);
  }
  for (const value of bitsValues) {
    if (value !== bits) throw new Error('Unsupported TIFF with varying bits per sample.');
  }
  const sampleFormats = tags.get(339);
  const sampleFormat = sampleFormats?.[0] ?? 1;
  if (sampleFormats?.some((value) => value !== sampleFormat)) {
    throw new Error('Unsupported TIFF with varying sample formats.');
  }
  if (sampleFormat !== 1 && sampleFormat !== 3) {
    throw new Error('Only unsigned integer and IEEE floating-point TIFF samples are supported.');
  }
  const floatingPoint = sampleFormat === 3;
  if (floatingPoint && bits !== 16 && bits !== 32) {
    throw new Error(`Unsupported floating-point TIFF sample depth: ${bits}.`);
  }

  const rawPhotometric = tags.get(262)?.[0];
  const samples = tags.get(277)?.[0]
    ?? (rawPhotometric === 2 ? 3 : rawPhotometric === 5 ? 4
      : bitsValues.length > 1 ? bitsValues.length : 1);
  const photometric = rawPhotometric ?? (samples >= 3 ? 2 : 1);
  const extraSamples = tags.get(338) ?? [];
  const baseSamples = photometric === 2 ? 3 : photometric === 5 ? 4 : 1;
  if (samples < baseSamples) throw new Error('The TIFF image has too few samples.');
  if (![0, 1, 2, 3, 4, 5].includes(photometric)) {
    throw new Error(`Unsupported TIFF photometric interpretation: ${photometric}.`);
  }
  if (floatingPoint && photometric === 3) {
    throw new Error('Palette TIFF images require unsigned integer samples.');
  }
  const palette = photometric === 3 ? buildPalette(tags, bits) : null;
  const neededSamples = Math.min(samples, baseSamples + 1);
  const associatedAlpha = samples > baseSamples && extraSamples[0] === 1;
  const predictor = tags.get(317)?.[0] ?? 1;
  const planar = tags.get(284)?.[0] ?? 1;
  const fillOrder = tags.get(266)?.[0] ?? 1;
  const orientation = tags.get(274)?.[0] ?? 1;
  if (planar !== 1 && planar !== 2) {
    throw new Error(`Unsupported TIFF planar configuration: ${planar}.`);
  }
  if (fillOrder !== 1 && fillOrder !== 2) {
    throw new Error(`Unsupported TIFF fill order: ${fillOrder}.`);
  }

  const tiled = tags.has(324);
  let segmentsPerImage;
  let across = 0;
  let tileWidth = 0;
  let tileLength = 0;
  let offsets;
  let byteCounts;
  if (tiled) {
    tileWidth = tags.get(322)?.[0] ?? 0;
    tileLength = tags.get(323)?.[0] ?? 0;
    if (!(tileWidth > 0) || !(tileLength > 0)) {
      throw new Error('The TIFF tile dimensions are invalid.');
    }
    across = Math.ceil(width / tileWidth);
    segmentsPerImage = across * Math.ceil(height / tileLength);
    offsets = tags.get(324);
    byteCounts = tags.get(325);
  } else {
    const rowsPerStrip = Math.max(1, tags.get(278)?.[0] ?? height);
    segmentsPerImage = Math.ceil(height / rowsPerStrip);
    offsets = tags.get(273);
    byteCounts = tags.get(279);
    if (offsets === undefined) throw new Error('The TIFF strip offsets are missing.');
    if (byteCounts === undefined && compression === 1) {
      byteCounts = [];
      const planes = planar === 2 ? neededSamples : 1;
      for (let plane = 0; plane < planes; plane += 1) {
        for (let segment = 0; segment < segmentsPerImage; segment += 1) {
          const rows = Math.min(rowsPerStrip, height - segment * rowsPerStrip);
          const segmentSamples = planar === 2 ? 1 : samples;
          byteCounts.push(Math.ceil((width * segmentSamples * bits) / 8) * rows);
        }
      }
    }
  }
  const planesToDecode = planar === 2 ? neededSamples : 1;
  const requiredSegments = segmentsPerImage * planesToDecode;
  if (tiled && byteCounts === undefined && compression === 1) {
    byteCounts = [];
    for (let plane = 0; plane < planesToDecode; plane += 1) {
      for (let segment = 0; segment < segmentsPerImage; segment += 1) {
        const segmentSamples = planar === 2 ? 1 : samples;
        byteCounts.push(Math.ceil((tileWidth * segmentSamples * bits) / 8) * tileLength);
      }
    }
  }
  if (offsets === undefined) throw new Error('The TIFF tile offsets are missing.');
  if (byteCounts === undefined) throw new Error('The TIFF segment byte counts are missing.');
  if (offsets.length < requiredSegments || byteCounts.length < requiredSegments) {
    throw new Error('The TIFF segment tables are incomplete.');
  }

  const rowsPerStrip = Math.max(1, tags.get(278)?.[0] ?? height);
  const segmentGeometry = (segment) => {
    if (tiled) {
      return {
        x: (segment % across) * tileWidth,
        y: Math.floor(segment / across) * tileLength,
        width: tileWidth,
        height: tileLength,
      };
    }
    const y = segment * rowsPerStrip;
    return {
      x: 0,
      y,
      width,
      height: Math.min(rowsPerStrip, height - y),
    };
  };

  const preparedSegment = async (offset, count, expected, segmentSamples, rows) => {
    const data = await decompressSegment(bytes, offset, count, compression, expected);
    if (fillOrder === 2) reverseBits(data);
    return applyPredictor(
      data,
      rows,
      expected / rows,
      segmentSamples,
      bits,
      littleEndian,
      predictor,
      floatingPoint,
    );
  };

  let maxColor = 0;
  const encodeFloat = toneMapped ? toneMappedToSrgbByte : linearToSrgbByte;
  let pixels;
  if (planar === 1) {
    pixels = new Uint8Array(width * height * 4);
    const values = floatingPoint
      ? new Float32Array(neededSamples)
      : new Uint8Array(neededSamples);
    for (let segment = 0; segment < segmentsPerImage; segment += 1) {
      const geometry = segmentGeometry(segment);
      const bytesPerRow = Math.ceil((geometry.width * samples * bits) / 8);
      const data = await preparedSegment(
        offsets[segment],
        byteCounts[segment],
        bytesPerRow * geometry.height,
        samples,
        geometry.height,
      );
      if (
        floatingPoint
        && bits === 32
        && littleEndian
        && HOST_LITTLE_ENDIAN
        && photometric === 2
        && samples >= 3
        && data.byteOffset % 4 === 0
      ) {
        const floats = new Float32Array(data.buffer, data.byteOffset, data.byteLength >> 2);
        for (let row = 0; row < geometry.height; row += 1) {
          const y = geometry.y + row;
          if (y >= height) break;
          const rowBase = row * (bytesPerRow >> 2);
          const limit = Math.min(geometry.width, width - geometry.x);
          for (let column = 0; column < limit; column += 1) {
            const source = rowBase + column * samples;
            let red = floats[source];
            let green = floats[source + 1];
            let blue = floats[source + 2];
            const alpha = samples >= 4 ? clampUnit(floats[source + 3]) : 1;
            if (associatedAlpha && alpha < 1) {
              if (alpha === 0) {
                red = 0;
                green = 0;
                blue = 0;
              } else {
                red /= alpha;
                green /= alpha;
                blue /= alpha;
              }
            }
            if (red > maxColor) maxColor = red;
            if (green > maxColor) maxColor = green;
            if (blue > maxColor) maxColor = blue;
            const target = (y * width + geometry.x + column) * 4;
            pixels[target] = encodeFloat(red);
            pixels[target + 1] = encodeFloat(green);
            pixels[target + 2] = encodeFloat(blue);
            pixels[target + 3] = unitToByte(alpha);
          }
        }
        continue;
      }
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      for (let row = 0; row < geometry.height; row += 1) {
        const y = geometry.y + row;
        if (y >= height) break;
        const rowOffset = row * bytesPerRow;
        const limit = Math.min(geometry.width, width - geometry.x);
        for (let column = 0; column < limit; column += 1) {
          for (let sample = 0; sample < neededSamples; sample += 1) {
            if (floatingPoint) {
              values[sample] = readFloatSample(
                data,
                view,
                rowOffset,
                column * samples + sample,
                bits,
                littleEndian,
              );
            } else {
              const raw = readSample(
                data,
                view,
                rowOffset,
                column * samples + sample,
                bits,
                littleEndian,
              );
              values[sample] = palette !== null && sample === 0 ? raw : toByte(raw, bits);
            }
          }
          const target = (y * width + geometry.x + column) * 4;
          if (floatingPoint) {
            const pixelMax = writeFloatPixel(
              pixels,
              target,
              values,
              samples,
              photometric,
              associatedAlpha,
              toneMapped,
            );
            if (pixelMax > maxColor) maxColor = pixelMax;
          } else {
            writePixel(
              pixels,
              target,
              values,
              samples,
              photometric,
              palette,
              associatedAlpha,
            );
          }
        }
      }
    }
  } else {
    const planes = Array.from(
      { length: neededSamples },
      () => (floatingPoint ? new Float32Array(width * height) : new Uint8Array(width * height)),
    );
    for (let plane = 0; plane < neededSamples; plane += 1) {
      const target = planes[plane];
      for (let segment = 0; segment < segmentsPerImage; segment += 1) {
        const geometry = segmentGeometry(segment);
        const offsetIndex = plane * segmentsPerImage + segment;
        const bytesPerRow = Math.ceil((geometry.width * bits) / 8);
        const data = await preparedSegment(
          offsets[offsetIndex],
          byteCounts[offsetIndex],
          bytesPerRow * geometry.height,
          1,
          geometry.height,
        );
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        for (let row = 0; row < geometry.height; row += 1) {
          const y = geometry.y + row;
          if (y >= height) break;
          const rowOffset = row * bytesPerRow;
          const limit = Math.min(geometry.width, width - geometry.x);
          for (let column = 0; column < limit; column += 1) {
            const targetOffset = y * width + geometry.x + column;
            if (floatingPoint) {
              target[targetOffset] = readFloatSample(
                data,
                view,
                rowOffset,
                column,
                bits,
                littleEndian,
              );
            } else {
              const raw = readSample(data, view, rowOffset, column, bits, littleEndian);
              target[targetOffset] = palette !== null && plane === 0 ? raw : toByte(raw, bits);
            }
          }
        }
      }
    }
    pixels = new Uint8Array(width * height * 4);
    const values = floatingPoint
      ? new Float32Array(neededSamples)
      : new Uint8Array(neededSamples);
    for (let index = 0; index < width * height; index += 1) {
      for (let sample = 0; sample < neededSamples; sample += 1) {
        values[sample] = planes[sample][index];
      }
      if (floatingPoint) {
        const pixelMax = writeFloatPixel(
          pixels,
          index * 4,
          values,
          samples,
          photometric,
          associatedAlpha,
          toneMapped,
        );
        if (pixelMax > maxColor) maxColor = pixelMax;
      } else {
        writePixel(
          pixels,
          index * 4,
          values,
          samples,
          photometric,
          palette,
          associatedAlpha,
        );
      }
    }
  }

  const oriented = orientPixels(pixels, width, height, orientation);
  const texture = new DataTexture(
    oriented.data,
    oriented.width,
    oriented.height,
    RGBAFormat,
    UnsignedByteType,
  );
  texture.colorSpace = NoColorSpace;
  texture.flipY = true;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, maxColor };
}

/**
 * Decode a baseline TIFF image into an eight-bit RGBA DataTexture.
 *
 * Linear floating-point images receive an sRGB transfer function. If their
 * linear color range exceeds 1, the image is treated as HDR and decoded again
 * with Reinhard tone mapping before the sRGB transfer function.
 *
 * @param {ArrayBuffer | Uint8Array} buffer Complete TIFF bytes.
 * @returns {Promise<DataTexture>} Decoded texture.
 */
export async function decodeTiff(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const first = await decodeTiffImage(bytes, false);
  if (!(first.maxColor > 1)) return first.texture;
  first.texture.dispose();
  first.texture.image.data = null;
  return (await decodeTiffImage(bytes, true)).texture;
}
