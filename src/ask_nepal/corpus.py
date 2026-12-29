import json
import os
import tempfile
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit


def rows(path):
    return [
        json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()
    ]


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode="w", newline="", dir=path.parent, delete=False, encoding="utf-8"
    ) as out:
        out.write(content)
    os.replace(out.name, path)


def dump(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def validate(facts):
    if [r["id"] for r in facts] != list(range(1, 201)):
        raise ValueError("Expected exactly one row for each ID from 1 to 200")
    for row in facts:
        required = {
            "topic",
            "question",
            "answer",
            "original_answer",
            "reason",
            "sources",
            "as_of",
            "time_sensitive",
        }
        if required - row.keys() or row["status"] not in ("confirmed", "corrected", "dropped"):
            raise ValueError(f"Incomplete review for fact {row['id']}")
        if row["status"] != "dropped" and (not row["answer"].strip() or not row["sources"]):
            raise ValueError(f"Missing answer or evidence for fact {row['id']}")
        for source in row["sources"]:
            if not all(source.get(k) for k in ("title", "publisher", "checked", "url")):
                raise ValueError(f"Incomplete source for fact {row['id']}")
            date.fromisoformat(source["checked"])
            if urlsplit(source["url"]).scheme not in ("https", "http"):
                raise ValueError("Expected a web source")


def join(root):
    directory = root / "data/parts"
    facts = []
    for start in range(1, 201, 50):
        end = start + 49
        matches = [
            p
            for p in directory.glob("facts-*-*.jsonl")
            if tuple(map(int, p.stem.split("-")[1:])) == (start, end)
        ]
        if len(matches) != 1:
            raise ValueError(f"Expected one reviewed file for IDs {start} through {end}")
        batch = sorted(rows(matches[0]), key=lambda r: r["id"])
        if [r["id"] for r in batch] != list(range(start, end + 1)):
            raise ValueError(f"Incorrect batch IDs in {matches[0].name}")
        facts.extend(batch)
    validate(facts)
    write(root / "data/facts.jsonl", "".join(dump(r) + "\n" for r in facts))
    return facts


def main():
    join(Path.cwd())
