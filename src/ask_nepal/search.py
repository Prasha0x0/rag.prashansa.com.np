import json
from pathlib import Path
from threading import Lock

import numpy as np

from .embedding import Encoder

REFUSAL = "I found no fact that is close enough"


class Index:
    def __init__(self, bundle, encoder=None):
        self.facts = bundle["facts"]
        self.threshold = bundle["threshold"]
        self.vectors = np.asarray(bundle["vectors"], dtype=np.float32)
        self.encoder = encoder
        self.lock = Lock()

    @classmethod
    def load(cls, root=Path(".")):
        path = root / "results/lab.json"
        if not path.is_file():
            raise FileNotFoundError(
                "The checked search index is missing. Run ask-nepal-refresh after the fact audit."
            )
        return cls(json.loads(path.read_text(encoding="utf-8")))

    def encode(self, question):
        if not question.strip():
            raise ValueError("Enter a question")
        with self.lock:
            if self.encoder is None:
                self.encoder = Encoder()
            return self.encoder.encode([question], "query")[0]

    def search(self, question):
        return self.rank(self.encode(question))

    def rank(self, vector):
        scores = self.vectors @ np.asarray(vector, dtype=np.float32)
        order = np.argsort(-scores, kind="stable")[:3]
        hits = [dict(self.facts[i], score=float(scores[i])) for i in order]
        return {
            "route": "nepal" if hits[0]["score"] >= self.threshold else "out_of_scope",
            "threshold": self.threshold,
            "hits": hits,
        }
