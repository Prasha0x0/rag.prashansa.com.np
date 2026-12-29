"""Summarise the question set independently of a retrieval run."""

from collections import Counter
from pathlib import Path

from .corpus import dump, rows, write
from .embedding import browser_manifest, digest
from .measure import GROUPS, SEED


def summarize(root):
    questions = rows(root / "data/questions.jsonl")
    counts = Counter((q["group"], q["split"]) for q in questions)
    accepted = {
        split: {i for q in questions if q["split"] == split for i in q["fact_ids"]}
        for split in ("dev", "test")
    }
    report = {
        "shared_fact_ids": sorted(accepted["dev"] & accepted["test"]),
        "seed": SEED,
        "n": len(questions),
        "sha256": digest(root / "data/questions.jsonl"),
        "groups": {g: {s: counts[g, s] for s in ("dev", "test")} for g in GROUPS},
    }
    content = dump(report)
    for directory in (root / "results", root / "site/src/data"):
        write(directory / "question_set.json", content)
        write(directory / "encoder.json", dump(browser_manifest()))
    labels = ("English paraphrases", "Nepali", "Romanised Nepali", "No answer in the collection")
    shapes = []
    for i, (g, label) in enumerate(zip(GROUPS, labels, strict=True)):
        y = 80 + i * 32
        n = counts[g, "dev"] + counts[g, "test"]
        shapes.append(
            f'<text x="20" y="{y}">{label}</text><rect x="245" y="{y - 13}" width="{n * 2}" height="14" fill="#557582"/><text x="{253 + n * 2}" y="{y}">{n}</text>'
        )
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 200" role="img">'
        "<title>Questions in the benchmark</title><desc>Each group is split equally between development and test.</desc>"
        '<rect width="560" height="200" fill="#faf7eb"/><g font-family="sans-serif" fill="#203445">'
        '<text x="20" y="35" font-size="23">Which questions are in the benchmark?</text>'
        + "".join(shapes)
        + "</g></svg>"
    )
    write(root / "figures/question-set.svg", svg)
    return content


if __name__ == "__main__":
    summarize(Path.cwd())
