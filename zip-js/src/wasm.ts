// The WebAssembly streaming functions V8 leaves to the host.
//
// V8 provides the `WebAssembly` namespace — Module, Instance, compile,
// instantiate — but not `compileStreaming` and `instantiateStreaming`,
// which read a fetched Response as the module arrives. Like a browser,
// this realm installs them over the fetch surface of `net.js`: await the
// source, require the `application/wasm` MIME type, then compile the
// bytes the reader hands over, chunk by chunk.
(function () {
  'use strict';

  if (typeof WebAssembly === 'undefined') {
    return;
  }
  if (typeof WebAssembly.compileStreaming === 'function') {
    return;
  }

  interface StreamReader {
    read(): Promise<{ done: boolean; value?: unknown }>;
    releaseLock(): void;
  }
  interface StreamingBody {
    locked?: boolean;
    getReader(): StreamReader;
  }
  interface StreamingResponse {
    type?: string;
    status: number;
    headers: { get(name: string): string | null };
    bodyUsed: boolean;
    body: StreamingBody | null;
  }

  function isUint8Array(chunk: unknown): chunk is Uint8Array {
    return Object.prototype.toString.call(chunk) === '[object Uint8Array]';
  }

  // Reads one Response as module bytes, rejecting as the standard does:
  // a non-Response, an opaque or error response, a non-2xx status, a MIME
  // type other than `application/wasm`, a body already used or locked, or
  // a chunk that is not a Uint8Array.
  async function readResponse(response: unknown): Promise<Uint8Array> {
    if (response === null || typeof response !== 'object') {
      throw new TypeError('WebAssembly compilation: expected a Response');
    }
    if (
      ((response as Partial<StreamingResponse>).headers ?? null) === null ||
      typeof (response as Partial<StreamingResponse>).headers !== 'object' ||
      typeof (response as StreamingResponse).headers.get !== 'function' ||
      !('body' in response) ||
      !('bodyUsed' in response)
    ) {
      throw new TypeError('WebAssembly compilation: expected a Response');
    }
    if (
      (response as StreamingResponse).type === 'error' ||
      (response as StreamingResponse).type === 'opaque'
    ) {
      throw new TypeError('WebAssembly compilation: opaque or error response');
    }
    if (
      (response as StreamingResponse).status < 200 ||
      (response as StreamingResponse).status >= 300
    ) {
      throw new TypeError(
        'WebAssembly compilation: HTTP status ' + (response as StreamingResponse).status,
      );
    }
    // The bare type, exactly: any parameter — a trailing `;`, a charset —
    // rejects, as any other essence does.
    var mime = String((response as StreamingResponse).headers.get('content-type') || '')
      .trim()
      .toLowerCase();
    if (mime !== 'application/wasm') {
      throw new TypeError('WebAssembly compilation: invalid MIME type');
    }
    if (
      (response as StreamingResponse).bodyUsed === true ||
      ((response as StreamingResponse).body !== null &&
        (response as StreamingResponse).body!.locked === true)
    ) {
      throw new TypeError('WebAssembly compilation: body already used');
    }
    if ((response as StreamingResponse).body === null) {
      // No body at all: the empty byte string, which compilation rejects
      // with a CompileError below, exactly as an empty stream does.
      return new Uint8Array(0);
    }
    var reader = (response as StreamingResponse).body!.getReader();
    var chunks: Uint8Array[] = [];
    var total = 0;
    try {
      for (;;) {
        var step = await reader.read();
        if (step.done) {
          break;
        }
        if (!isUint8Array(step.value)) {
          throw new TypeError('WebAssembly compilation: chunk is not a Uint8Array');
        }
        chunks.push(step.value);
        total += step.value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    var bytes = new Uint8Array(total);
    var offset = 0;
    for (var i = 0; i < chunks.length; i++) {
      bytes.set(chunks[i]!, offset);
      offset += chunks[i]!.byteLength;
    }
    return bytes;
  }

  // The module is built with the synchronous constructor, not the
  // asynchronous `WebAssembly.compile`: that promise settles on V8
  // background tasks, which a realm never pumps, so a valid module would
  // stay pending forever. The constructor throws the same CompileError
  // for invalid bytes, and the promise chain turns it into a rejection.
  function compileStreaming(source: unknown): Promise<WebAssembly.Module> {
    return Promise.resolve(source)
      .then(readResponse)
      .then(function (bytes) {
        return new WebAssembly.Module(bytes as unknown as BufferSource);
      });
  }

  // The WebIDL signature counts one required argument, so the length is
  // 1 and the import object travels through `arguments`.
  function instantiateStreaming(
    source: unknown,
  ): Promise<WebAssembly.WebAssemblyInstantiatedSource> {
    var importObject = arguments[1];
    return compileStreaming(source).then(function (module) {
      return WebAssembly.instantiate(module, importObject).then(function (instance) {
        return { module: module, instance: instance };
      });
    });
  }

  Object.defineProperty(WebAssembly, 'compileStreaming', {
    value: compileStreaming,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(WebAssembly, 'instantiateStreaming', {
    value: instantiateStreaming,
    writable: true,
    enumerable: true,
    configurable: true,
  });
})();
