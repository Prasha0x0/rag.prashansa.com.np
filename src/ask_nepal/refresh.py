"""Build the report and both interactive data sets from the same measurements."""

import argparse
import csv
import io
import json
from collections import Counter
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

import numpy as np

from .relief import place_distances, profile
from .corpus import dump, join, rows, validate, write
from .design import summarize
from .embedding import MODELS, WASM_FILES, Encoder, digest
from .measure import SEED, bm25, check_questions, evaluate


def prepare(facts, questions, matrix, queries, scores, threshold):
    center = matrix.mean(axis=0)
    _, _, axes = np.linalg.svd(matrix - center, full_matrices=False)
    axes = axes[:3].copy()
    for axis in axes:
        if axis[np.abs(axis).argmax()] < 0:
            axis *= -1
    points = (matrix - center) @ axes.T
    projected_queries = (queries - center) @ axes.T
    prepared = []
    for i, q in enumerate(questions):
        order = np.argsort(-scores[i], kind="stable")[:3]
        hits = [
            {
                "id": facts[j]["id"],
                "score": float(scores[i, j]),
                "distance": 1 - float(scores[i, j]),
            }
            for j in order
        ]
        prepared.append(
            dict(
                q,
                point=projected_queries[i].tolist(),
                vector=queries[i].tolist(),
                hits=hits,
                route="nepal" if hits[0]["score"] >= threshold else "out_of_scope",
            )
        )
    film = []
    for group in ("nepali", "reworded", "reworded"):
        candidates = [
            q
            for q in prepared
            if q["group"] == group
            and q["split"] == "test"
            and q["route"] == "nepal"
            and q["hits"][0]["id"] in q["fact_ids"]
            and all(q["hits"][0]["id"] != prev["hits"][0]["id"] for prev in film)
        ]
        if not candidates:
            raise ValueError(f"No distinct correct accepted film example for {group}")
        by_id = {f["id"]: f for f in facts}
        def geographic_span(question):
            places = [by_id[h["id"]].get("place") for h in question["hits"]]
            eastings = [p["lon"] for p in places if p]
            span = max(eastings) - min(eastings) if eastings else 0
            return bool(places[0]), len(set(eastings)) == 3, span

        film.append(max(candidates, key=geographic_span))
    scene = {
        "method": "PCA fitted on centered passage vectors. Projection loses distances.",
        "distance": "one minus cosine similarity in the original embedding",
        "facts": [dict(f, point=p.tolist()) for f, p in zip(facts, points, strict=True)],
        "questions": [{k: v for k, v in q.items() if k != "vector"} for q in film],
    }
    lab = {
        "model": MODELS["small"],
        "web_runtime": {"version": "1.23.2", "files": WASM_FILES},
        "threshold": threshold,
        "facts": facts,
        "vectors": matrix.tolist(),
        "questions": prepared,
        "projection": {"center": center.tolist(), "axes": axes.tolist()},
    }
    return scene, lab


def build(facts, questions, out, encoder_factory=Encoder):
    accepted = [f for f in facts if f["status"] in ("confirmed", "corrected")]
    fields = ("id", "question", "answer", "topic", "status", "sources", "as_of", "place")
    facts = [{k: f.get(k) for k in fields} for f in accepted]
    ids = [f["id"] for f in facts]
    check_questions(questions, set(ids))
    passages = [f["question"] + " " + f["answer"] for f in facts]
    texts = [q["question"] for q in questions]
    lexical = bm25(passages, texts)
    methods = {}
    errors = []
    for name in ("bm25", "small", "large"):
        scores = lexical
        if name != "bm25":
            encoder = encoder_factory(name)
            matrix = encoder.encode(passages, "passage")
            queries = encoder.encode(texts, "query")
            scores = np.stack([matrix @ vector for vector in queries])
            del encoder
        methods[name], misses = evaluate(name, questions, ids, scores)
        errors.extend(misses)
        if name == "small":
            scene, lab = prepare(
                facts, questions, matrix, queries, scores, methods[name]["threshold"]
            )
            for item, ranks in zip(lab["questions"], lexical, strict=True):
                top = np.argsort(-ranks, kind="stable")[:3]
                item["bm25_hits"] = [{"id": ids[j], "score": float(ranks[j])} for j in top]
            write(out / "film.json", dump(scene))
            write(out / "lab.json", dump(lab))
    write(
        out / "retrieval.json",
        dump(
            {
                "seed": SEED,
                "bootstrap_draws": 2000,
                "split": "test",
                "threshold_objective": "maximum balanced accuracy on dev; largest threshold on ties",
                "models": MODELS,
                "methods": methods,
            }
        ),
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "method",
            "question_id",
            "question",
            "group",
            "gold_ids",
            "rank",
            "nearest_ids",
            "score",
            "refused",
        ]
    )
    writer.writerows(errors)
    write(out / "errors.csv", buf.getvalue())


def readme_result(report):
    small = report["methods"]["small"]
    english = small["groups"]["reworded"]
    hit = english["hit_at_1"]
    lower, upper = hit["ci95"]
    return (
        f"On {english['n']} held-out English paraphrases, the small model ranked an accepted "
        f"fact first {hit['value']:.0%} of the time (95% bootstrap interval {lower:.0%} to {upper:.0%}). "
        f"It refused {small['correct_refusals']} of {small['groups']['no_answer']['n']} unanswered "
        f"questions and refused {small['mistaken_refusals']} answerable questions across all languages. "
        "[Measured results](results/retrieval.json)"
    )


def refresh(root):
    audit = root / "results/facts_audit.json"
    if not audit.is_file():
        raise ValueError("The completed fact audit is required before refreshing the release")
    facts = join(root) if (root / "data/parts").is_dir() else rows(root / "data/facts.jsonl")
    validate(facts)
    questions = rows(root / "data/questions.jsonl")
    counts = Counter(f["status"] for f in facts)
    review = json.loads(audit.read_text(encoding="utf-8"))
    reported = review.get("counts", review)
    if any(reported.get(s) != counts[s] for s in ("confirmed", "corrected", "dropped")):
        raise ValueError("Audit counts differ from the facts")
    with TemporaryDirectory(dir=root) as temp:
        stage = Path(temp)
        build(facts, questions, stage)
        relief = root / "site/src/scene/terrain/relief.json"
        if relief.is_file():
            write(stage / "relief_profile.json", dump(profile(relief)))
        write(stage / "place_distances.json", dump(place_distances(facts)))
        write(stage / "question_set.json", summarize(root))
        copyfile(audit, stage / audit.name)
        scope = root / "results/source_review.json"
        if scope.is_file():
            review_scope = json.loads(scope.read_text())
            reviewed = {i for group in review["checked_ids"].values() for i in group}
            if (review_scope["second_pass"]["records"] != len(reviewed)
                    or review_scope["first_pass"]["records"] != len(facts)):
                raise ValueError("Source review scope differs from the corpus or audit")
            copyfile(scope, stage / scope.name)
        for name in ("typed_miss.json", "source_alternates.json"):
            supplemental = root / "results" / name
            if supplemental.is_file():
                copyfile(supplemental, stage / name)
        public = [{k: v for k, v in f.items() if k != "original_answer"} for f in facts]
        for f in public:
            if f["status"] == "dropped":
                f["answer"] = ""
        write(stage / "facts.json", dump(public))
        write(
            stage / "corrections.json",
            dump(
                [
                    {
                        "id": f["id"],
                        "before": f["original_answer"],
                        "after": f["answer"],
                        "sources": f["sources"],
                    }
                    for f in facts
                    if f["status"] == "corrected"
                ]
            ),
        )
        hashes = {
            name: digest(root / name)
            for name in ("data/questions.jsonl", "data/facts.jsonl", "results/facts_audit.json")
        }
        write(stage / "inputs.json", dump(hashes))
        for path in sorted(stage.iterdir()):
            for folder in (root / "results", root / "site/src/data"):
                write(folder / path.name, path.read_bytes().decode())

        readme = root / "README.md"
        before, middle = readme.read_text(encoding="utf-8").split("<!-- retrieval-start -->", 1)
        _, after = middle.split("<!-- retrieval-end -->", 1)
        summary = readme_result(json.loads((stage / "retrieval.json").read_text(encoding="utf-8")))
        write(
            readme,
            before + "<!-- retrieval-start -->\n" + summary + "\n<!-- retrieval-end -->" + after,
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    refresh(Path.cwd())
