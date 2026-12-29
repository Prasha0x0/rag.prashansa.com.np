"""Full-corpus ranking with development-only threshold fitting."""

import math
import random
import unicodedata
from collections import Counter

import numpy as np

SEED = 7
GROUPS = {"reworded": 120, "nepali": 60, "romanised": 20, "no_answer": 60}


def check_questions(questions, fact_ids):
    if len({q["question"].strip().casefold() for q in questions}) != len(questions):
        raise ValueError("Duplicate question text")
    if len({q["id"] for q in questions}) != len(questions):
        raise ValueError("Duplicate question ID")
    counts = Counter((q["group"], q["split"]) for q in questions)
    if counts != {(g, s): n // 2 for g, n in GROUPS.items() for s in ("dev", "test")}:
        raise ValueError("Unexpected split or group size")
    kinds = Counter((q["kind"], q["split"]) for q in questions if q["group"] == "no_answer")
    if kinds != {(k, s): 15 for k in ("near", "other") for s in ("dev", "test")}:
        raise ValueError("Unbalanced unanswerable question groups")
    rng = random.Random(SEED)
    for group in GROUPS:
        for kind in ("near", "other") if group == "no_answer" else (None,):
            subset = sorted(
                (q for q in questions if q["group"] == group and q.get("kind") == kind),
                key=lambda q: q["id"],
            )
            dev = set(rng.sample(range(len(subset)), len(subset) // 2))
            if any((q["split"] == "dev") != (i in dev) for i, q in enumerate(subset)):
                raise ValueError(f"Split differs from seed {SEED} in {group}")
    for q in questions:
        gold = set(q["fact_ids"])
        if not gold <= fact_ids or bool(gold) != (q["group"] != "no_answer"):
            raise ValueError(f"Review labels against checked facts for {q['id']}")


def words(text):
    # Keep combining marks in Devanagari words.
    normalized = unicodedata.normalize("NFC", text.casefold())
    return "".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in normalized).split()


def bm25(passages, questions):
    docs = [Counter(words(p)) for p in passages]
    lengths = np.array([d.total() for d in docs])
    frequency = Counter(term for doc in docs for term in doc)
    norms = 1.5 * (0.25 + 0.75 * lengths / lengths.mean())
    scores = np.zeros((len(questions), len(docs)))
    for i, query in enumerate(questions):
        for term in words(query):
            df = frequency[term]
            if df:
                idf = math.log1p((len(docs) - df + 0.5) / (df + 0.5))
                tf = np.array([doc[term] for doc in docs])
                scores[i] += idf * tf * 2.5 / (tf + norms)
    return scores


def choose_threshold(scores, answerable):
    # Balanced accuracy weights the two classes equally. On a tie refuse more.
    scores = np.asarray(scores, dtype=float)
    answerable = np.asarray(answerable, dtype=bool)
    candidates = np.append(np.unique(scores), np.nextafter(scores.max(), np.inf))

    def objective(t):
        accepted = scores >= t
        return ((accepted[answerable].mean() + (~accepted[~answerable]).mean()) / 2, t)

    return float(max(candidates, key=objective))


def interval(values):
    values = np.asarray(values, dtype=float)
    rng = np.random.default_rng(SEED)
    means = rng.choice(values, (2000, len(values))).mean(axis=1)
    return {"value": float(values.mean()), "ci95": np.quantile(means, [0.025, 0.975]).tolist()}


def evaluate(name, questions, ids, scores):
    order = np.argsort(-scores, axis=1, kind="stable")
    ids = np.asarray(ids)
    nearest = scores[np.arange(len(questions)), order[:, 0]]
    dev = np.array([q["split"] == "dev" for q in questions])
    good = np.array([bool(q["fact_ids"]) for q in questions])
    threshold = choose_threshold(nearest[dev], good[dev])
    metrics = {}
    errors = []
    for group in GROUPS:
        selected = [i for i, q in enumerate(questions) if not dev[i] and q["group"] == group]
        ranks = []
        refused = []
        for i in selected:
            q = questions[i]
            ranked = ids[order[i]].tolist()
            rank = min((ranked.index(k) + 1 for k in q["fact_ids"]), default=0)
            rejected = float(nearest[i]) < threshold
            refused.append(rejected)
            if rank:
                ranks.append(rank)
            if (rank and (rank != 1 or rejected)) or (not rank and not rejected):
                errors.append(
                    [
                        name,
                        q["id"],
                        q["question"],
                        q["group"],
                        q["fact_ids"],
                        rank,
                        ranked[:3],
                        float(nearest[i]),
                        rejected,
                    ]
                )
        item = {"n": len(selected), "refused": sum(refused), "refusal_rate": interval(refused)}
        if group == "no_answer":
            item["by_kind"] = {}
            for kind in ("near", "other"):
                flags = [
                    r
                    for r, i in zip(refused, selected, strict=True)
                    if questions[i]["kind"] == kind
                ]
                item["by_kind"][kind] = {
                    "n": len(flags),
                    "refused": sum(flags),
                    "refusal_rate": interval(flags),
                }
        if ranks:
            ranks = np.array(ranks)
            item.update(
                hit_at_1=interval(ranks == 1),
                hit_at_3=interval(ranks <= 3),
                mrr=interval(1 / ranks),
            )
        metrics[group] = item
    return {
        "threshold": threshold,
        "groups": metrics,
        "correct_refusals": metrics["no_answer"]["refused"],
        "mistaken_refusals": sum(metrics[g]["refused"] for g in GROUPS if g != "no_answer"),
    }, errors
