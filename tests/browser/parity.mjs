// Run from the repository root. Serve a fixed list of files over loopback.
import assert from "node:assert/strict";
import {createReadStream} from "node:fs";
import {readFile} from "node:fs/promises";
import http from "node:http";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const directory = fileURLToPath(new URL(".", import.meta.url));
const dependencies = join(directory, "node_modules");
const lab = JSON.parse(await readFile(process.argv[2] ?? "results/lab.json", "utf8"));
const model = join(process.env.ASK_NEPAL_CACHE, lab.model.revision);
const runtime = join(dependencies, "onnxruntime-web/dist");
const files = new Map([
  ["/tokenizers.mjs", join(dependencies, "@huggingface/tokenizers/dist/tokenizers.min.mjs")],
  ["/ort.mjs", join(runtime, "ort.wasm.min.mjs")],
  ["/ort-wasm-simd-threaded.mjs", join(runtime, "ort-wasm-simd-threaded.mjs")],
  ["/ort-wasm-simd-threaded.wasm", join(runtime, "ort-wasm-simd-threaded.wasm")],
  ["/weights", join(model, "onnx/model_quantized.onnx")],
  ["/vocab", join(model, "tokenizer.json")],
  ["/config", join(model, "tokenizer_config.json")],
]);
const server = http.createServer((req, res) => {
  if (req.url === "/") return res.end("<!doctype html><title>Vector check</title>");
  if (!files.has(req.url)) {res.writeHead(404); return res.end();}
  const type = req.url.endsWith(".mjs") ? "text/javascript" :
    req.url.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
  res.setHeader("Content-Type", type);
  createReadStream(files.get(req.url)).on("error", () => res.destroy()).pipe(res);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:" + server.address().port);
  const cases = lab.facts.slice(0,5).map((f,i) => ({
    role:"passage", text:f.question+" "+f.answer, vector:lab.vectors[i],
  }));
  for (const group of ["nepali","romanised","no_answer","reworded","nepali"]) {
    const q = lab.questions.find(q => q.group===group && !cases.some(c=>c.text===q.question));
    cases.push({role:"query", text:q.question, vector:q.vector});
  }
  const similarities = await page.evaluate(async cases => {
    const {Tokenizer} = await import("/tokenizers.mjs");
    const ort = await import("/ort.mjs");
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = location.origin + "/";
    const json = async path => (await fetch(path)).json();
    const tokenizer = new Tokenizer(await json("/vocab"), await json("/config"));
    const session = await ort.InferenceSession.create("/weights", {executionProviders:["wasm"]});
    const values = [];
    for (const {role,text,vector} of cases) {
      const {ids} = tokenizer.encode(role + ": " + text.trim(), {
        add_special_tokens:true, truncation:true, max_length:512,
      });
      const tensor = values => new ort.Tensor("int64", BigInt64Array.from(values,BigInt), [1,ids.length]);
      const feeds = {input_ids:tensor(ids), attention_mask:tensor(ids.map(()=>1))};
      if (session.inputNames.includes("token_type_ids")) feeds.token_type_ids=tensor(ids.map(()=>0));
      const output = (await session.run(feeds))[session.outputNames[0]];
      const pooled = new Float64Array(vector.length);
      for (let i=0; i<output.data.length; i++) pooled[i%pooled.length]+=output.data[i];
      values.push(pooled.reduce((s,x,i)=>s+x*vector[i],0)/(Math.hypot(...pooled)*Math.hypot(...vector)));
    }
    await session.release();
    return values;
  }, cases);
  assert.equal(similarities.length,10);
  assert.ok(similarities.every(x=>x>0.999),JSON.stringify(similarities));
  console.log("Ten browser vectors checked. Minimum cosine",Math.min(...similarities));
} finally {
  await browser?.close();
  server.close();
}
