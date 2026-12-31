/**
 * Install the Worker, URL, navigator, and chunk-loader globals used by texture
 * worker tests, returning a complete restore callback.
 *
 * @param {{
 *   WorkerClass: Function,
 *   workerSource: string,
 *   navigator?: { hardwareConcurrency: number, deviceMemory: number },
 *   objectUrl?: string,
 * }} options Worker environment.
 * @returns {() => void} Restore callback.
 */
export function installWorkerEnvironment({
  WorkerClass,
  workerSource,
  navigator = { hardwareConcurrency: 4, deviceMemory: 8 },
  objectUrl = 'blob:mock-worker',
}) {
  const originalWorker = globalThis.Worker;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalRequire = Object.getOwnPropertyDescriptor(globalThis, '__DSH3DV_REQUIRE__');

  globalThis.Worker = WorkerClass;
  URL.createObjectURL = () => objectUrl;
  URL.revokeObjectURL = () => {};
  Object.defineProperty(globalThis, 'navigator', {
    value: navigator,
    configurable: true,
  });
  globalThis.__DSH3DV_REQUIRE__ = {
    async: async () => ({ workerSource }),
  };

  return () => {
    if (originalWorker === undefined) delete globalThis.Worker;
    else globalThis.Worker = originalWorker;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    if (originalNavigator === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', originalNavigator);
    if (originalRequire === undefined) delete globalThis.__DSH3DV_REQUIRE__;
    else Object.defineProperty(globalThis, '__DSH3DV_REQUIRE__', originalRequire);
  };
}

/**
 * Build a Worker stub that acknowledges startup and returns a complete texture
 * payload for EXR, HDR, TGA, and TIFF requests.
 *
 * @param {Array<object>} workers Collection receiving created workers.
 * @returns {Function} Worker constructor.
 */
export function createDecodeWorkerClass(workers) {
  return class DecodeWorker {
    constructor() {
      this.onmessage = null;
      this.onerror = null;
      this.onmessageerror = null;
      this.terminated = false;
      this.posted = 0;
      this.lastTransfer = null;
      workers.push(this);
      queueMicrotask(() => this.onmessage?.({ data: { ready: true } }));
    }

    postMessage(message, transfer) {
      this.posted += 1;
      this.lastTransfer = transfer;
      queueMicrotask(() => {
        const tga = message.format === 'tga';
        const ldr = tga || message.format === 'tiff';
        this.onmessage?.({
          data: {
            id: message.id,
            ok: true,
            width: 1,
            height: 1,
            data: new ArrayBuffer(ldr ? 4 : 8),
            format: 1023,
            type: ldr ? 1009 : 1016,
            colorSpace: '',
            flipY: ldr || message.format === 'hdr',
            generateMipmaps: ldr,
            minFilter: ldr ? 1008 : 1006,
            magFilter: 1006,
            unpackAlignment: 1,
          },
        });
      });
    }

    terminate() {
      this.terminated = true;
    }
  };
}
