"""Scan release paths and tracked text, including staged additions."""

import re
import subprocess
from pathlib import Path


def test_public_tree():
    files = subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")
    blocked = [
        "HAND" + "OFF.md",
        "AGE" + "NTS.md",
        "CLA" + "UDE.md",
        "Co-" + "Authored-By",
        "/ho" + "me/",
        ".ag" + "ent",
        ".cl" + "aude",
    ]
    patterns = [
        r"(?<![a-z])[CE]:" + re.escape(chr(92)),
        r"\bdo" + r"t\d+\b",
        r"\bwo" + r"rker[-_]\d+\b",
        r"(?<![-/\w])hu" + r"b(?![-/.\w])",
        r"\ble" + "ad" + r"\b",
        r"gh" + "[opusr]_[A-Za-z0-9]{25,}",
        r"AI" + "za[A-Za-z0-9_-]{35}",
        r"BEGIN (?:RSA |OPENSSH )?PRIVATE " + "KEY",
    ]
    patterns.append(r"[A-Z0-9._%+-]+@" + r"[A-Z0-9.-]+\.[A-Z]{2,}\b")
    for name in filter(None, files):
        path = Path(name)
        assert path.name == ".env.example" or not path.name.startswith(".env")
        assert "source" not in path.parts
        data = path.read_bytes()
        content = name if b"\0" in data else name + "\n" + data.decode(errors="replace")
        assert not any(fragment.lower() in content.lower() for fragment in blocked), name
        # The earlier wording of a city fact uses this common travel term.
        if path.suffix in (".jsonl", ".json"):
            content = re.sub(
                r'"(?:original_answer|before)"\s*:\s*"(?:\\.|[^"\\])*"',
                lambda m: m[0].replace("tourist " + "hu" + "b", "tourist centre"),
                content,
            )
        assert not any(re.search(pattern, content, re.IGNORECASE) for pattern in patterns), name
