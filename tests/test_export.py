import json
from collections import Counter
from pathlib import Path

import numpy as np
import pytest

from ask_nepal.corpus import rows
from ask_nepal.embedding import browser_manifest, digest
from ask_nepal.refresh import build, readme_result


def test_refresh_with_repeatable_vectors(tmp_path):
    questions = rows(Path("data/questions.jsonl"))
    facts = [
        {"id": i, "question": f"example {i}", "answer": "Example", "status": "confirmed"}
        for i in range(1, 201)
    ]

    class FixtureEncoder:
        def encode(self, texts, role):
            if role == "passage":
                return np.eye(len(texts), dtype="float32")
            vectors = np.zeros((len(texts), len(facts)), dtype="float32")
            for i, q in enumerate(questions):
                if q["fact_ids"]:
                    vectors[i, q["fact_ids"][0] - 1] = 1
            return vectors

    def run():
        build(facts, questions, tmp_path, lambda name: FixtureEncoder())
        return {p.name: digest(p) for p in tmp_path.iterdir()}

    assert run() == run()
    film = json.loads((tmp_path / "film.json").read_text())
    assert len(film["facts"]) == 200 and len(film["questions"]) == 3
    assert all(len(q["hits"]) == 3 and len(q["point"]) == 3 for q in film["questions"])
    lab = json.loads((tmp_path / "lab.json").read_text())
    assert len(lab["questions"]) == 260


def test_release_copies_and_inputs():
    results = Path("results")
    if not (results / "facts_audit.json").exists() and not Path("data/facts.jsonl").exists():
        pytest.skip("Release checks require the audited corpus")
    for name in (
        "facts.json",
        "corrections.json",
        "facts_audit.json",
        "source_review.json",
        "typed_miss.json",
        "source_alternates.json",
        "lab.json",
        "film.json",
        "retrieval.json",
        "errors.csv",
        "relief_profile.json",
        "place_distances.json",
        "inputs.json",
    ):
        assert (results / name).read_bytes() == (Path("site/src/data") / name).read_bytes()
    for name, expected in json.loads((results / "inputs.json").read_text()).items():
        assert digest(Path(name)) == expected
    facts = rows(Path("data/facts.jsonl"))
    from ask_nepal.relief import place_distances
    assert json.loads((results / "place_distances.json").read_text()) == place_distances(facts)
    audit = json.loads((results / "facts_audit.json").read_text())
    counts = Counter(f["status"] for f in facts)
    assert all(
        audit.get("counts", audit)[k] == counts[k] for k in ("confirmed", "corrected", "dropped")
    )
    assert (
        readme_result(json.loads((results / "retrieval.json").read_text()))
        in Path("README.md").read_text()
    )
    lab = json.loads((results / "lab.json").read_text())
    questions = {q["id"]: q for q in lab["questions"]}
    film = json.loads((results / "film.json").read_text())
    for take in film["questions"]:
        prepared = questions[take["id"]]
        assert take["split"] == "test" and take["route"] == "nepal"
        assert take["hits"][0]["id"] in take["fact_ids"]
        assert all(take[key] == prepared[key] for key in take)
    assert set(questions["reworded-065"]["fact_ids"]) == {65, 194}
    assert [f["id"] for f in lab["facts"]] == [f["id"] for f in facts if f["status"] != "dropped"]


def test_question_manifest_and_readme():
    encoder = Path("results/encoder.json")
    assert encoder.read_bytes() == Path("site/src/data/encoder.json").read_bytes()
    assert json.loads(encoder.read_text()) == browser_manifest()
    manifest = Path("results/question_set.json")
    assert manifest.read_bytes() == Path("site/src/data/question_set.json").read_bytes()
    report = json.loads(manifest.read_text())
    questions = rows(Path("data/questions.jsonl"))
    assert report["sha256"] == digest(Path("data/questions.jsonl"))
    assert report["n"] == len(questions)
    ids = {s: {i for q in questions if q["split"] == s for i in q["fact_ids"]} for s in ("dev", "test")}
    assert report["shared_fact_ids"] == sorted(ids["dev"] & ids["test"])
    counts = Counter((q["group"], q["split"]) for q in questions)
    for group, splits in report["groups"].items():
        for split, n in splits.items():
            assert n == counts[group, split]
    readme = Path("README.md").read_text()
    assert f"The benchmark uses {report['n']} questions" in readme
    assert f"It includes {sum(report['groups']['no_answer'].values())} questions" in readme


def test_refresh_gates_outputs_and_separates_earlier_answers(tmp_path, monkeypatch):
    import importlib
    import shutil

    refresh = importlib.import_module("ask_nepal.refresh")
    data = tmp_path / "data"
    results = tmp_path / "results"
    data.mkdir()
    results.mkdir()
    shutil.copyfile("data/questions.jsonl", data / "questions.jsonl")
    shutil.copyfile("README.md", tmp_path / "README.md")
    source = {
        "url": "https://example.org",
        "title": "Fixture",
        "publisher": "Example",
        "checked": "2026-12-29",
    }
    facts = [
        {
            "id": i,
            "topic": "fixture",
            "question": f"Example {i}?",
            "answer": "Current",
            "original_answer": "Earlier",
            "reason": "Fixture",
            "status": "confirmed",
            "sources": [source],
            "as_of": "2026-12",
            "time_sensitive": False,
        }
        for i in range(1, 201)
    ]
    facts[0]["status"] = "corrected"
    facts[-1]["status"] = "dropped"
    (data / "facts.jsonl").write_text("\n".join(map(json.dumps, facts)))
    with pytest.raises(ValueError, match="audit"):
        refresh.refresh(tmp_path)
    audit = results / "facts_audit.json"
    audit.write_text(json.dumps({"counts": {"confirmed": 200, "corrected": 0, "dropped": 0}}))
    with pytest.raises(ValueError, match="counts"):
        refresh.refresh(tmp_path)
    audit.write_text(json.dumps({"counts": {"confirmed": 198, "corrected": 1, "dropped": 1}}))

    def fixture_report(facts, questions, out):
        measurement = {
            "correct_refusals": 10,
            "mistaken_refusals": 2,
            "groups": {
                "reworded": {"n": 60, "hit_at_1": {"value": 0.5, "ci95": [0.4, 0.6]}},
                "no_answer": {"n": 30},
            },
        }
        (out / "retrieval.json").write_text(json.dumps({"methods": {"small": measurement}}))

    monkeypatch.setattr(refresh, "build", fixture_report)
    refresh.refresh(tmp_path)
    for p in results.iterdir():
        assert p.read_bytes() == (tmp_path / "site/src/data" / p.name).read_bytes()
    assert json.loads((results / "facts.json").read_text())[-1]["answer"] == ""
    assert "Earlier" not in (results / "facts.json").read_text()
    assert json.loads((results / "corrections.json").read_text())[0]["before"] == "Earlier"
    assert "50%" in (tmp_path / "README.md").read_text()
