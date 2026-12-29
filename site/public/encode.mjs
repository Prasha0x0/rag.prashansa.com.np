// The browser uses the same single-sequence runtime and pooling as the local command.
export async function loadEncoder(spec, signal, progress = () => {}) {
  const base = '/model/' + spec.revision + '/';
  const cache = await caches.open('ask-nepal-' + spec.revision).catch(() => null);
  const manifestResponse = await fetch(base + 'manifest.json', {signal});
  if (!manifestResponse.ok) throw Error('Could not load the model manifest.');
  const manifest = await manifestResponse.json();
  let received = 0;
  async function loadAsset(asset) {
    const route = base + asset.file;
    let bytes;
    const cached = await cache?.match(route);
    if (cached) {
      bytes = new Uint8Array(await cached.arrayBuffer());
      received += bytes.length;
      progress(received);
    } else {
      const entry = manifest.find(m => m.file === asset.file);
      bytes = new Uint8Array(asset.bytes);
      let offset = 0;
      for (const name of entry.parts) {
        if (!/^[\w.-]+$/.test(name)) throw Error('Invalid model part name.');
        const res = await fetch(base + name, {signal});
        if (!res.ok) throw Error('Incomplete download. Try loading the model again.');
        const reader = res.body.getReader();
        for (;;) {
          const {done, value} = await reader.read();
          if (done) break;
          bytes.set(value, offset);
          offset += value.length;
          received += value.length;
          progress(received);
        }
      }
      if (offset !== asset.bytes) throw Error('Incomplete model file.');
    }
    signal.throwIfAborted();
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
    if (digest !== asset.sha256) {
      await cache?.delete(route);
      throw Error('Model checksum failed. Try the download again.');
    }
    if (!cached) await cache?.put(route, new Response(bytes)).catch(() => {});
    return bytes;
  }
  const files = {};
  for (const asset of spec.model_assets) files[asset.file] = await loadAsset(asset);
  const [{Tokenizer}, ort] = await Promise.all([import(base+'tokenizers.mjs'),import(base+'ort.wasm.min.mjs')]);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = location.origin + base;
  const decode = name => JSON.parse(new TextDecoder().decode(files[name]));
  const tokenizer = new Tokenizer(decode('tokenizer.json'), decode('tokenizer_config.json'));
  signal.throwIfAborted();
  const session = await ort.InferenceSession.create(files['onnx/model_quantized.onnx'], {executionProviders:['wasm']});
  if (signal.aborted) {await session.release(); signal.throwIfAborted()}
  return {
    async encode(text, role='query') {
      if (!['query','passage'].includes(role)) throw Error('Unknown encoder role.');
      const {ids} = tokenizer.encode(spec[role+'_prefix'] + text.trim(), {
        add_special_tokens:true, truncation:true, max_length:spec.max_tokens
      });
      const tensor = values => new ort.Tensor('int64', BigInt64Array.from(values, BigInt), [1,ids.length]);
      const feeds = {input_ids:tensor(ids),attention_mask:tensor(ids.map(()=>1))};
      if (session.inputNames.includes('token_type_ids')) feeds.token_type_ids = tensor(ids.map(()=>0));
      const result = (await session.run(feeds))[session.outputNames[0]];
      const pooled = new Float64Array(spec.dimensions);
      for (let i=0; i<result.data.length; i++) pooled[i%pooled.length] += result.data[i];
      const norm = Math.hypot(...pooled);
      result.dispose();
      Object.values(feeds).forEach(t=>t.dispose());
      return Array.from(pooled, v=>v/norm);
    },
    dispose:()=>session.release()
  };
}
