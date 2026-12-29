import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

const [runtime, model] = process.argv.slice(2);
const ort = await import(pathToFileURL(join(runtime, "ort.wasm.min.mjs")));
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = {
  mjs: pathToFileURL(join(runtime,"ort-wasm-simd-threaded.mjs")).href,
  wasm: pathToFileURL(join(runtime,"ort-wasm-simd-threaded.wasm")).href,
};
const session = await ort.InferenceSession.create(await readFile(model), {executionProviders:["wasm"]});
let input = "";
for await (const chunk of process.stdin) input += chunk;
const vectors = [];
for (const ids of JSON.parse(input)) {
  const tensor = values => new ort.Tensor("int64", BigInt64Array.from(values,BigInt), [1,ids.length]);
  const feeds = {input_ids:tensor(ids), attention_mask:tensor(ids.map(()=>1))};
  if (session.inputNames.includes("token_type_ids")) feeds.token_type_ids=tensor(ids.map(()=>0));
  const output = (await session.run(feeds))[session.outputNames[0]];
  const vector = new Float64Array(output.dims[2]);
  for (let i=0; i<output.data.length; i++) vector[i%vector.length]+=output.data[i];
  const norm = Math.hypot(...vector);
  vectors.push(Array.from(vector, v => v/norm));
  output.dispose();
}
await session.release();
process.stdout.write(JSON.stringify(vectors));
