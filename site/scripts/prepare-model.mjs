import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
const spec = JSON.parse(await readFile('src/data/encoder.json'));
const base = 'public/model/' + spec.revision;
const cache = process.env.ASK_NEPAL_CACHE || '../.work/encoder';
const chunkBytes = 20 * 1024 ** 2;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
await mkdir(base, {recursive:true});
const assets = [];
for (const asset of spec.model_assets) {
  const path = join(cache, spec.revision, asset.file);
  let bytes = await readFile(path).catch(() => null);
  if (!bytes || hash(bytes) !== asset.sha256) {
    const url = 'https://huggingface.co/' + spec.model + '/resolve/' + spec.revision + '/' + asset.file;
    const response = await fetch(url);
    if (!response.ok) throw Error('Download failed for ' + asset.file + ' (' + response.status + ')');
    bytes = Buffer.from(await response.arrayBuffer());
    if (hash(bytes) !== asset.sha256) throw Error('Checksum mismatch for ' + asset.file);
    await mkdir(join(path, '..'), {recursive:true});
    await writeFile(path, bytes);
  }
  const parts = [];
  for (let offset=0; offset < bytes.length; offset+=chunkBytes) {
    const name = basename(asset.file) + '.' + parts.length;
    await writeFile(join(base, name), bytes.subarray(offset, offset+chunkBytes));
    parts.push(name);
  }
  assets.push({...asset, parts});
}
for (const asset of spec.runtime_assets) {
  const bytes = await readFile(join('node_modules/onnxruntime-web/dist',asset.file));
  if (hash(bytes) !== asset.sha256) throw Error('Runtime checksum mismatch for ' + asset.file);
  await writeFile(join(base,asset.file),bytes);
}
await copyFile('node_modules/@huggingface/tokenizers/dist/tokenizers.min.mjs',join(base,'tokenizers.mjs'));
await writeFile(join(base,'manifest.json'),JSON.stringify(assets));
console.log('Verified model, vocabulary and runtime. Packaged', assets.flatMap(a=>a.parts).length,'parts.');
