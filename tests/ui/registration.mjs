import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The browser module loader supplies React; registration itself never renders.
const React = new Proxy({ __esModule: true, createElement: () => null }, {
  get(target, key) {
    if (key in target) return target[key];
    return () => null;
  },
});

let entry;
const window = {
  __ModuleLoader__: {
    load(value) {
      entry = value;
    },
  },
};

const bundle = await readFile(new URL('../../dist/client.js', import.meta.url), 'utf8');
new Function('window', bundle)(window);
assert.equal(entry.id, 'dsh-3d-viewer');

const registration = {
  definitions: [],
  slots: [],
  injectKeys: [],
  effects: [],
  localeListeners: new Set(),
};
const pluginSettings = {
  renderQuality: 'custom',
  appearanceTheme: 'dark',
  rememberAppearance: false,
  msaaSamples: 4,
  shadowMapSize: 4096,
  memoryBudgetMode: 'auto',
  textureMemoryBudget: 2048,
  textureResolutionLimit: 0,
  previewCacheBudget: 'auto',
  modelFileLimit: 1024,
  documentCacheBudget: 64,
  textureWorkerCount: 0,
};
const settingsListeners = new Set();
const pluginConfigForm = {
  getSnapshot: () => ({
    status: 'ready',
    value: pluginSettings,
    base: pluginSettings,
    user: undefined,
    revision: 1,
    writable: true,
  }),
  subscribe: (listener) => {
    settingsListeners.add(listener);
    return () => settingsListeners.delete(listener);
  },
  mutate: async () => true,
};

// Exercise the >32 MiB fallback end to end: the full read rejects, and the
// body assembles the same bytes from 2 MiB windows.
const largeFile = new Uint8Array(5 * 1024 * 1024);
for (let index = 0; index < largeFile.length; index += 1) largeFile[index] = index % 251;

const fbxAddress = 'dsh-resource://file/session/s1/C:/workspace/samples/source/datsun240k.fbx?host=dev-01';
const expectedLocation = {
  path: 'C:/workspace/samples/source/datsun240k.fbx',
  hostId: 'dev-01',
};
const statLocations = [];
const readLocations = [];
let statCalls = 0;
let rangeCalls = 0;
let inFlight = 0;
let maxInFlight = 0;

const remote = {
  workspaceFiles: {
    async stat(_sessionId, location) {
      statCalls += 1;
      statLocations.push(location);
      return { ok: true, value: { version: 'v1', bytes: largeFile.length } };
    },
    async readBytes(_sessionId, location, request) {
      readLocations.push(location);
      if (request.range === undefined) {
        return { ok: false, error: { code: 'workspace-file/too-large', message: 'too large' } };
      }
      rangeCalls += 1;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        await new Promise((resolve) => setTimeout(resolve, 0));
        const { offset, length } = request.range;
        const end = Math.min(offset + length, largeFile.length);
        return {
          ok: true,
          value: {
            data: largeFile.subarray(offset, end),
            offset,
            eof: end >= largeFile.length,
            version: 'v1',
            bytes: largeFile.length,
          },
        };
      } finally {
        inFlight -= 1;
      }
    },
  },
};

const ctx = {
  remote,
  configForms: {
    get(entryId) {
      registration.configEntryId = entryId;
      return pluginConfigForm;
    },
  },
  locale: {
    getLocale: () => ({ active: 'de-DE' }),
    subscribe(listener) {
      registration.localeListeners.add(listener);
      return () => registration.localeListeners.delete(listener);
    },
    bind(namespace) {
      registration.namespace = namespace;
      return (key) => key;
    },
    register(namespace, dictionaries) {
      registration.dictionaries = { namespace, dictionaries };
      return () => {};
    },
  },
  documentPreviews: {
    register(definition) {
      registration.definitions.push(definition);
      return () => {};
    },
  },
  slots: {
    inject(key, callback) {
      registration.injectKeys.push(key);
      return callback();
    },
    register(options, component) {
      registration.slots.push({ options, component });
      return () => {};
    },
  },
  effect(callback, label) {
    registration.effects.push({ label, dispose: callback() });
  },
};

const moduleExports = entry.factory((name) => {
  if (name === 'react') return React;
  throw new Error(`unexpected runtime import: ${name}`);
});
await moduleExports.apply(ctx);

assert.deepEqual(moduleExports.inject, [
  'documentPreviews',
  'slots',
  'locale',
  'remote',
  'remote:workspaceFiles',
  'configForms',
]);
assert.equal(registration.configEntryId, 'dsh-3d-viewer');
assert.equal(registration.definitions.length, 10);
assert.equal(registration.slots.length, 11);
assert.deepEqual(registration.injectKeys, [
  'sidebar.right.tab.document',
  'sidebar.right.tab.document',
  'sidebar.right.tab.document',
  'sidebar.right.tab.document',
  'sidebar.right.tab.document',
  'sidebar.right.tab.document',
  'sidebar.right.tab.document',
  'sidebar.right.tab.document',
  'sidebar.right.tab.document',
  'sidebar.right.tab.document',
  'plugins.bundle.config',
]);
assert.equal(registration.effects.length, 24);
assert.deepEqual(
  Object.keys(registration.dictionaries.dictionaries).sort(),
  ['en', 'zh'],
);

const fbx = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/fbx');
const obj = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/obj');
const gltf = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/gltf');
const stl = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/stl');
const tga = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/tga');
const exr = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/exr');
const hdr = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/hdr');
const png = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/png');
const jpeg = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/jpeg');
const dae = registration.definitions.find((definition) => definition.id === 'dsh-3d-viewer/dae');
assert.ok(fbx, 'FBX preview should be registered');
assert.ok(obj, 'OBJ preview should be registered');
assert.ok(gltf, 'glTF preview should be registered');
assert.ok(stl, 'STL preview should be registered');
assert.ok(dae, 'DAE preview should be registered');
assert.ok(tga, 'TGA preview should be registered');
assert.ok(exr, 'EXR preview should be registered');
assert.ok(hdr, 'HDR preview should be registered');
assert.ok(png, 'PNG preview should be registered');
assert.ok(jpeg, 'JPEG preview should be registered');

for (const definition of [fbx, obj, gltf, stl, dae, tga, exr, hdr, png, jpeg]) {
  assert.equal(definition.priority, 'extension');
  assert.equal(definition.loading, 'renderer');
  assert.equal(definition.wrap, false);
}

assert.deepEqual(fbx.extensions, ['fbx']);
assert.deepEqual(fbx.binaryExtensions, ['fbx']);
assert.equal(fbx.title(), 'rendererTitle');
assert.deepEqual(obj.extensions, ['obj']);
assert.deepEqual(obj.binaryExtensions, ['obj']);
assert.equal(obj.title(), 'objRendererTitle');
assert.deepEqual(gltf.extensions, ['gltf', 'glb']);
assert.deepEqual(gltf.binaryExtensions, ['gltf', 'glb']);
assert.equal(gltf.title(), 'gltfRendererTitle');
assert.deepEqual(stl.extensions, ['stl']);
assert.deepEqual(stl.binaryExtensions, ['stl']);
assert.equal(stl.title(), 'stlRendererTitle');
assert.deepEqual(dae.extensions, ['dae']);
assert.deepEqual(dae.binaryExtensions, ['dae']);
assert.equal(dae.title(), 'daeRendererTitle');
assert.deepEqual(tga.extensions, ['tga']);
assert.deepEqual(tga.binaryExtensions, ['tga']);
assert.equal(tga.title(), 'tgaRendererTitle');
assert.deepEqual(exr.extensions, ['exr']);
assert.deepEqual(exr.binaryExtensions, ['exr']);
assert.equal(exr.title(), 'exrRendererTitle');
assert.deepEqual(hdr.extensions, ['hdr']);
assert.deepEqual(hdr.binaryExtensions, ['hdr']);
assert.equal(hdr.title(), 'hdrRendererTitle');
assert.deepEqual(png.extensions, ['png']);
assert.deepEqual(png.binaryExtensions, ['png']);
assert.equal(png.title(), 'pngRendererTitle');
assert.deepEqual(jpeg.extensions, ['jpg', 'jpeg']);
assert.deepEqual(jpeg.binaryExtensions, ['jpg', 'jpeg']);
assert.equal(jpeg.title(), 'jpegRendererTitle');

for (const definition of [fbx, obj, gltf, stl, dae, tga, exr, hdr, png, jpeg]) {
  const slot = registration.slots.find((candidate) => candidate.options.key === definition.id);
  assert.ok(slot, `missing body for ${definition.id}`);
  assert.equal(slot.options.name, 'sidebar.right.tab.document');
  assert.equal(slot.options.locale, 'dsh3dViewer');
  assert.equal(typeof slot.component, 'function');
  const injected = slot.options.inject();
  assert.equal(typeof injected.fallbackT, 'function');
  assert.equal(typeof injected.readWorkspaceFile, 'function');
  assert.equal(typeof injected.loadBytes, 'function');
  assert.equal(typeof injected.getPluginSettings, 'function');
  assert.deepEqual(injected.getPluginSettings(), pluginSettings);
  assert.equal(typeof injected.subscribePluginSettings, 'function');
  const listener = () => {};
  const stopListening = injected.subscribePluginSettings(listener);
  assert.equal(settingsListeners.has(listener), true);
  stopListening();
  assert.equal(settingsListeners.has(listener), false);
  assert.equal(typeof injected.getLocale, 'function');
  assert.equal(injected.getLocale(), 'de-DE');
  assert.equal(typeof injected.subscribeLocale, 'function');
  const localeListener = () => {};
  const stopLocaleListening = injected.subscribeLocale(localeListener);
  assert.equal(registration.localeListeners.has(localeListener), true);
  stopLocaleListening();
  assert.equal(registration.localeListeners.has(localeListener), false);
}

const settingsSlot = registration.slots.find((slot) => slot.options.name === 'plugins.bundle.config');
assert.ok(settingsSlot, 'the plugin settings page must be registered');
assert.equal(settingsSlot.options.key, 'dsh-3d-viewer');
assert.equal(settingsSlot.options.locale, 'dsh3dViewer');
assert.equal(typeof settingsSlot.component, 'function');
assert.equal(settingsSlot.options.inject().pluginConfigForm, pluginConfigForm);

const fbxSlot = registration.slots.find((slot) => slot.options.key === 'dsh-3d-viewer/fbx');
const large = await fbxSlot.options.inject().loadBytes(
  fbxAddress,
  new AbortController().signal,
);
assert.equal(large.ok, true);
assert.equal(large.value.data.length, largeFile.length);
assert.equal(large.value.version, 'v1');
assert.equal(large.value.data[0], largeFile[0]);
assert.equal(large.value.data[largeFile.length - 1], largeFile[largeFile.length - 1]);
assert.ok(maxInFlight > 1, 'large windows should be read concurrently');

const firstRangeCalls = rangeCalls;
const cached = await fbxSlot.options.inject().loadBytes(
  fbxAddress,
  new AbortController().signal,
);
assert.equal(cached.ok, true);
assert.equal(cached.value.data.length, largeFile.length);
assert.equal(statCalls, 2, 'the cached read still checks the file version');
assert.equal(rangeCalls, firstRangeCalls, 'a version hit must not read the file again');
assert.equal(statLocations.length, 2);
assert.equal(readLocations.length, 3, 'the initial large read uses three 2 MiB windows');
assert.equal(statLocations.every((location) => location.path === expectedLocation.path
  && location.hostId === expectedLocation.hostId), true);
assert.equal(readLocations.every((location) => location.path === expectedLocation.path
  && location.hostId === expectedLocation.hostId), true);

const originalStat = remote.workspaceFiles.stat;
const originalReadBytes = remote.workspaceFiles.readBytes;
try {
  remote.workspaceFiles.stat = async () => ({
    ok: true,
    value: { version: 'v1', bytes: 3 },
  });
  remote.workspaceFiles.readBytes = async () => ({
    ok: true,
    value: {
      data: new Uint8Array([1, 2, 3]),
      version: 'v2',
      eof: true,
      bytes: 5,
    },
  });
  const race = await fbxSlot.options.inject().loadBytes(
    'dsh-resource://file/session/s1/C:/workspace/samples/source/race.fbx',
    new AbortController().signal,
  );
  assert.equal(race.ok, false, 'a changed file must not populate the cache');
  assert.equal(race.error.code, 'workspace-file/changed');
} finally {
  remote.workspaceFiles.stat = originalStat;
  remote.workspaceFiles.readBytes = originalReadBytes;
}

console.log('Registration verified:', {
  implementations: registration.definitions.map((definition) => ({
    id: definition.id,
    extensions: definition.extensions,
  })),
  slots: registration.slots.map((slot) => slot.options.key),
  effects: registration.effects.map((effect) => effect.label),
});
