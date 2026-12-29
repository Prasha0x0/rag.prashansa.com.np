"""Mirror checked vectors or query an existing cosine index."""

import argparse
import json
import os
from pathlib import Path

from .embedding import digest
from .search import Index


def main():
    from pinecone import Pinecone

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--search", metavar="QUESTION")
    args = parser.parse_args()
    data = Index.load()
    remote = Pinecone(api_key=os.environ["PINECONE_API_KEY"]).Index(
        host=os.environ["PINECONE_HOST"]
    )
    namespace = "nepal-" + digest(Path("results/lab.json"))
    if args.search:
        query = data.encode(args.search)
        response = remote.query(namespace=namespace, vector=query.tolist(), top_k=3)
        by_id = {f["id"]: f for f in data.facts}
        hits = [dict(by_id[int(m.id)], score=m.score) for m in response.matches]
        print(json.dumps(hits, ensure_ascii=False, indent=2))
    else:
        records = [
            {"id": str(f["id"]), "values": v.tolist()}
            for f, v in zip(data.facts, data.vectors, strict=True)
        ]
        for start in range(0, len(records), 50):
            remote.upsert(vectors=records[start : start + 50], namespace=namespace)


if __name__ == "__main__":
    main()
