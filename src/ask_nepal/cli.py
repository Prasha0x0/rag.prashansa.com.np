import argparse

from .graph import build_graph
from .search import REFUSAL, Index


def main():
    parser = argparse.ArgumentParser(description="Find sourced facts about Nepal")
    parser.add_argument("question")
    parser.add_argument("--answer", action="store_true")
    args = parser.parse_args()
    try:
        index = Index.load()
        if args.answer:
            state = build_graph(index).invoke({"question": args.question})
            result = state["result"]
            print(state["answer"])
        else:
            result = index.search(args.question)
            if result["route"] == "out_of_scope":
                print(REFUSAL)
        for hit in result["hits"]:
            print(f"\n[{hit['id']}] {hit['score']:.4f}  {hit['answer']}")
            for source in hit["sources"]:
                print(f"  {source['title']}  {source['url']}")
    except (ValueError, FileNotFoundError) as exc:
        parser.exit(2, f"{exc}\n")
