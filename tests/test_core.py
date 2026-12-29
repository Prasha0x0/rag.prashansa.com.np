import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from langchain_core.language_models.fake_chat_models import FakeListChatModel

from ask_nepal.api import create_app
from ask_nepal.corpus import dump, join, rows
from ask_nepal.embedding import prefix
from ask_nepal.graph import History, build_graph
from ask_nepal.measure import bm25, check_questions, choose_threshold, evaluate, words
from ask_nepal.search import REFUSAL, Index


class FakeEncoder:
    def encode(self, texts, role):
        assert role == "query"
        return np.array([[0.0, -1.0, 0.0] if t == "unknown" else [1.0, 0.0, 0.0] for t in texts])


def index():
    facts = [
        {
            "id": i,
            "answer": f"Example {i}",
            "sources": [{"url": "https://example.org", "title": "Example source"}],
        }
        for i in range(1, 4)
    ]
    return Index({"facts": facts, "threshold": 0.5, "vectors": np.eye(3)}, FakeEncoder())


def test_prefix_and_unicode():
    assert prefix("  ताल ", "query") == "query: ताल"
    assert prefix(" hill", "passage") == "passage: hill"
    assert words("ताल कहाँ?") == ["ताल", "कहाँ"]
    assert bm25(["ताल कहाँ", "lake"], ["ताल"])[0].argmax() == 0


def test_graph_and_api():
    model = FakeListChatModel(responses=["Example 1 [1]"])
    graph = build_graph(index(), model)
    assert graph.invoke({"question": "unknown"})["answer"] == REFUSAL
    result = graph.invoke({"question": "example"})
    assert result["answer"] == "Example 1 [1]"
    assert result["result"]["hits"][0]["id"] == 1
    history = History()
    with TestClient(create_app(index(), model, history)) as client:
        assert client.get("/health").json()["status"] == "ok"
        assert client.post("/search", json={"question": " "}).status_code == 422
        assert len(client.post("/search", json={"question": "example"}).json()["hits"]) == 3
        for generate in (False, True):
            chat = client.post(
                "/chat", json={"question": "example", "thread_id": "abc", "answer": generate}
            )
            assert chat.is_success and chat.json()["hits"][0]["sources"]
        assert len(history.turns("abc")) == 2
        assert history.turns("different") == []
        assert client.post("/upload").status_code == 404


def test_threshold_and_rank():
    assert choose_threshold([0.2, 0.7, 0.8, 0.9], [False, False, True, True]) == 0.8
    questions = rows(Path("data/questions.jsonl"))
    check_questions(questions, set(range(1, 201)))
    scores = np.zeros((len(questions), 200))
    for i, q in enumerate(questions):
        if q["fact_ids"]:
            scores[i, q["fact_ids"][-1] - 1] = 0.8
    report, errors = evaluate("fixture", questions, list(range(1, 201)), scores)
    assert not errors and report["correct_refusals"] == 30 and report["mistaken_refusals"] == 0
    assert report["groups"]["nepali"]["mrr"]["ci95"] == [1, 1]
    for i, q in enumerate(questions):
        if q["split"] == "test":
            scores[i] = 0
    changed, _ = evaluate("fixture", questions, list(range(1, 201)), scores)
    assert changed["threshold"] == report["threshold"]


def test_import_is_offline(tmp_path):
    script = """
import os, sys, pkgutil, importlib
def deny(event, args):
    if event in ('socket.connect','socket.getaddrinfo'):
        raise AssertionError(event)
sys.addaudithook(deny)
import ask_nepal
for module in pkgutil.walk_packages(ask_nepal.__path__,ask_nepal.__name__+'.'):
    importlib.import_module(module.name)
"""
    env = {
        k: v
        for k, v in os.environ.items()
        if k not in ("GEMINI_API_KEY", "MONGODB_URI", "PINECONE_API_KEY")
    }
    subprocess.run([sys.executable, "-c", script], cwd=tmp_path, env=env, check=True)


def test_join_is_complete_and_preserves_prior_file_on_error(tmp_path):
    parts = tmp_path / "data/parts"
    parts.mkdir(parents=True)
    source = {
        "url": "https://example.org",
        "title": "Example",
        "publisher": "Example",
        "checked": "2026-12-29",
    }
    for start in (1, 51, 101, 151):
        facts = [
            {
                "id": i,
                "status": "confirmed",
                "topic": "example",
                "sources": [source],
                "question": "Example?",
                "answer": "Sample",
                "original_answer": "Sample",
                "reason": "",
                "as_of": "2026-12",
                "time_sensitive": False,
            }
            for i in range(start, start + 50)
        ]
        last = parts / f"facts-{start:03}-{start + 49:03}.jsonl"
        last.write_text("\n".join(map(dump, reversed(facts))))
    assert len(join(tmp_path)) == 200
    original = (tmp_path / "data/facts.jsonl").read_bytes()
    last.write_text("")
    with pytest.raises(ValueError):
        join(tmp_path)
    assert original == (tmp_path / "data/facts.jsonl").read_bytes()


def test_cli_prints_all_three_sources_and_refusal(monkeypatch, capsys):
    from ask_nepal.cli import main

    monkeypatch.setattr(Index, "load", lambda: index())
    monkeypatch.setattr(sys, "argv", ["ask-nepal", "unknown"])
    main()
    output = capsys.readouterr().out
    assert REFUSAL in output
    assert output.count("https://example.org") == 3
