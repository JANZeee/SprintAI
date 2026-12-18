"""Route conversational turns locally before retrieval or any model request."""

import json
import re
from pathlib import Path

RULES = json.loads((Path(__file__).parent / "static" / "intent.json").read_text("utf-8"))


def classify(text):
    q = re.sub(r"[\s,，.。！？!?：:、~～…！·]+", "", text.lower())
    q = re.sub("^(?:ai教练|教练|老师)[，,]?", "", q) or q
    if not text.strip():
        return "report"
    for k in ("greeting", "thanks", "help", "follow"):
        if re.search(RULES[k], q):
            return k
    return "report" if re.search(RULES["sport"], q) else "other"


def reply(question):
    key = classify(question)
    if key == "report":
        return None
    return dict(
        kind="chat",
        method="local",
        question=question,
        answer=RULES["answers"][key],
        frames=[],
        sources=[],
    )
