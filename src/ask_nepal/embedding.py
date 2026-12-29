"""Pinned ONNX encoders. Both sides use masked mean pooling and unit length."""

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.request import urlopen

import numpy as np

MODELS = {
    "small": {
        "repo": "Xenova/multilingual-e5-small",
        "revision": "761b726dd34fb83930e26aab4e9ac3899aa1fa78",
        "files": {
            "onnx/model_quantized.onnx": "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193",
            "tokenizer.json": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
            "tokenizer_config.json": "a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b",
        },
    },
    "large": {
        "repo": "intfloat/multilingual-e5-large",
        "revision": "3d7cfbdacd47fdda877c5cd8a79fbcc4f2a574f3",
        "files": {
            "onnx/model.onnx": "bb5a52503a3ef35247f5b5ae6c473aaae60505dd3ffaef56d7b69e2f84683c05",
            "onnx/model.onnx_data": "0cf1883fee81c63819a44e2ba0efa51d4043d9759685a4ebebbde97e0623d15c",
            "tokenizer.json": "62c24cdc13d4c9952d63718d6c9fa4c287974249e16b7ade6d5a85e7bbb75626",
        },
    },
}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fetch(name):
    spec = MODELS[name]
    cache = Path(os.getenv("ASK_NEPAL_CACHE") or Path.home() / ".cache/ask-nepal")
    root = cache / spec["revision"]
    download_files(
        root, f"https://huggingface.co/{spec['repo']}/resolve/{spec['revision']}", spec["files"]
    )
    return root


WASM_FILES = {
    "ort.wasm.min.mjs": "69751720f611e37d1ce2fa3c6ebaa80f949014752636c5f8887a63d40feadcc7",
    "ort-wasm-simd-threaded.mjs": "90a557d15c02bac4504d95b67f431d8594635ed2a0a62a7f2cd83d090ff91d3e",
    "ort-wasm-simd-threaded.wasm": "45eaee27761ad883742a8d4b8fce1538d60ce43b51adf1726fafccc59b8c1a15",
}


def browser_manifest():
    model = MODELS["small"]
    sizes = {
        "onnx/model_quantized.onnx": 118308185,
        "tokenizer.json": 17082730,
        "tokenizer_config.json": 443,
        "ort.wasm.min.mjs": 49856,
        "ort-wasm-simd-threaded.mjs": 20321,
        "ort-wasm-simd-threaded.wasm": 11905541,
    }

    def assets(files):
        return [
            {"file": name, "sha256": checksum, "bytes": sizes[name]}
            for name, checksum in files.items()
        ]

    return {
        "model": model["repo"],
        "revision": model["revision"],
        "dimensions": 384,
        "model_assets": assets(model["files"]),
        "model_bytes": sum(sizes[k] for k in model["files"]),
        "runtime": "onnxruntime-web",
        "runtime_version": "1.23.2",
        "runtime_assets": assets(WASM_FILES),
        "query_prefix": "query: ",
        "passage_prefix": "passage: ",
        "max_tokens": 512,
        "pooling": "attention-mask mean, then L2 normalisation",
        "batch_size": 1,
    }


def download_files(root, base, files):
    for filename, expected in files.items():
        dest = root / filename
        if dest.is_file() and digest(dest) == expected:
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        url = f"{base}/{filename}"
        with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as target:
            tmp = Path(target.name)
        try:
            with urlopen(url, timeout=120) as response, tmp.open("wb") as out:
                shutil.copyfileobj(response, out)
            if digest(tmp) != expected:
                raise ValueError(f"Checksum mismatch for {filename}")
            tmp.replace(dest)
        finally:
            tmp.unlink(missing_ok=True)
    return root


def prefix(text, role):
    if role not in ("query", "passage"):
        raise ValueError("Expected query or passage")
    return f"{role}: {text.strip()}"


class Encoder:
    def __init__(self, name="small"):
        from tokenizers import Tokenizer

        root = fetch(name)
        self.tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=512)
        self.weights = root / next(iter(MODELS[name]["files"]))
        self.runtime = None
        if name == "small":
            self.runtime = root.parent / "ort-web-1.23.2"
            download_files(
                self.runtime, "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist", WASM_FILES
            )
            return
        import onnxruntime as ort

        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        self.session = ort.InferenceSession(
            str(self.weights), options, providers=["CPUExecutionProvider"]
        )

    def encode(self, texts, role):
        # One sequence per call also matches browser quantisation ranges.
        if self.runtime:
            ids = [self.tokenizer.encode(prefix(t, role)).ids for t in texts]
            command = [
                sys.executable,
                "-m",
                "nodejs_wheel",
                str(Path(__file__).with_name("small.mjs")),
                str(self.runtime.resolve()),
                str(self.weights.resolve()),
            ]
            process = subprocess.run(
                command, input=json.dumps(ids), stdout=subprocess.PIPE, text=True, check=True
            )
            return np.asarray(json.loads(process.stdout), dtype=np.float32)
        vectors = []
        for text in texts:
            tokens = self.tokenizer.encode(prefix(text, role))
            arrays = {
                "input_ids": tokens.ids,
                "attention_mask": tokens.attention_mask,
                "token_type_ids": tokens.type_ids,
            }
            inputs = {
                i.name: np.asarray([arrays[i.name]], dtype=np.int64)
                for i in self.session.get_inputs()
            }
            hidden = self.session.run(None, inputs)[0][0]
            vector = np.average(hidden, axis=0, weights=tokens.attention_mask)
            vectors.append(vector / np.linalg.norm(vector))
        return np.asarray(vectors, dtype=np.float32)
