import assert from 'node:assert/strict';
import { UnsignedByteType } from 'three';
import { installDom } from '../helpers/dom.js';
import { createWebGlPreview } from '../../src/ui/texture/texture-webgl.js';

// Some WebGL implementations allocate a drawing buffer smaller than the
// requested canvas size when the texture is very large. The preview must map
// the fullscreen triangle to the actual buffer; using the larger texture size
// as the viewport leaves only the lower-left part of the texture visible.
const requestedWidth = 64;
const requestedHeight = 64;
const actualWidth = 45;
const actualHeight = 45;

const window = installDom();
const texture = {
  image: {
    width: requestedWidth,
    height: requestedHeight,
    data: new Uint8Array(requestedWidth * requestedHeight * 4).fill(128),
  },
  flipY: true,
  type: UnsignedByteType,
  userData: {},
};

const glCalls = { viewports: [], uploads: [], uniforms: [] };
let glInstance = null;
function createGl() {
  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    TEXTURE_2D: 0x0de1,
    TEXTURE0: 0x84c0,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    NEAREST: 0x2600,
    CLAMP_TO_EDGE: 0x812f,
    NO_ERROR: 0,
    COLOR_BUFFER_BIT: 0x4000,
    TRIANGLES: 0x0004,
    drawingBufferWidth: actualWidth,
    drawingBufferHeight: actualHeight,
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    deleteShader() {},
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
    deleteProgram() {},
    getAttribLocation: () => 0,
    getUniformLocation: (_program, name) => ({ name }),
    createBuffer: () => ({}),
    bindBuffer() {},
    bufferData() {},
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    createTexture: () => ({}),
    activeTexture() {},
    bindTexture() {},
    texParameteri() {},
    useProgram() {},
    uniform1i() {},
    uniform1f: (location, value) => glCalls.uniforms.push([location?.name, value]),
    pixelStorei() {},
    texImage2D: (...args) => glCalls.uploads.push(args),
    getError: () => 0,
    viewport: (...args) => glCalls.viewports.push(args),
    clearColor() {},
    clear() {},
    drawArrays() {},
    deleteTexture() {},
    deleteBuffer() {},
    getExtension: () => null,
  };
  glInstance = gl;
  return gl;
}

const drawCalls = [];
const twoD = {
  clearRect() {},
  drawImage: (...args) => drawCalls.push(args),
  setTransform() {},
};
window.HTMLCanvasElement.prototype.getContext = function getContext(kind) {
  if (kind === 'webgl2') return createGl();
  if (kind === '2d') return twoD;
  return null;
};

const visibleCanvas = document.createElement('canvas');
const preview = createWebGlPreview(visibleCanvas, texture);
try {
  assert.ok(glInstance, 'the preview must create a WebGL context');
  assert.deepEqual(
    glCalls.viewports.at(-1),
    [0, 0, actualWidth, actualHeight],
    'the viewport must use the actual WebGL drawing buffer size',
  );
  assert.equal(glCalls.uploads[0][3], requestedWidth, 'texture width stays at the decoded size');
  assert.equal(glCalls.uploads[0][4], requestedHeight, 'texture height stays at the decoded size');
  assert.equal(glCalls.uploads[0][8], texture.image.data, 'the full decoded buffer is uploaded');
  assert.deepEqual(
    drawCalls.at(-1).slice(1),
    [0, 0, requestedWidth, requestedHeight],
    'the full drawing buffer must be mapped onto the preview canvas',
  );
  assert.equal(visibleCanvas.width, requestedWidth);
  assert.equal(visibleCanvas.height, requestedHeight);
  for (const [channel, code] of [['r', 1], ['g', 2], ['b', 3], ['a', 4], ['rgba', 0]]) {
    preview.render(false, channel);
    assert.deepEqual(
      glCalls.uniforms.at(-1),
      ['u_channel', code],
      `${channel} views must select the matching shader channel`,
    );
  }
} finally {
  preview.dispose();
}

console.log('WebGL preview viewport verified against a reduced drawing buffer.');
