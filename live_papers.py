"""Optional public literature lookup. No run, prompt or athlete text is accepted.

Only enumerated public English search terms go to Europe PMC. These transient
results never update the vetted corpus. Untrusted excerpt text is evidence for
the model only, and a short topical excerpt may omit part of the abstract.
"""

import html
import re
import threading
import time
from functools import lru_cache

import httpx

_ENDPOINT = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"
# Keep these English phrases static. Never add a free-text clause or user data.
_TOPICS = {
    "hips": ("hip angle", "hip flexion", "thigh", "swing leg", "leg swing", "hip kinematics"),
    "hipContact": ("touchdown", "touch-down", "swing leg", "contralateral thigh"),
    "knees": ("knee angle", "knee flexion", "knee extension", "knee kinematics"),
    "trunk": ("trunk angle", "trunk lean", "trunk inclination", "trunk kinematics", "torso angle"),
    "elbows": ("arm swing", "arm action", "upper limb kinematics", "arm movements", "elbow angle"),
    "foot": ("foot strike", "foot placement", "touchdown", "touch-down", "foot speed"),
    "timing": ("step frequency", "stride frequency", "ground contact time", "step rate", "contact time"),
    "stride": ("step length", "stride length"),
    "splitSpeed": ("sprint velocity", "sprint speed", "split time", "running velocity"),
    "overview": ("sprint kinematics", "kinematics", "step frequency", "sprint technique"),
}
_MAX_SPEED = (
    "maximal velocity",
    "maximum velocity",
    "top speed",
    "maximum speed",
    "maximal speed",
    "top sprinting speed",
    "maximal sprinting speed",
    "maximal sprinting",
    "maximum sprinting speed",
)
_STAGES = {
    "起跑": ("sprint start", "block start", "starting block", "first step", "first stance"),
    "加速跑": (
        "sprint acceleration",
        "initial acceleration",
        "acceleration phase",
        "acceleration sprint",
    ),
    "途中跑": _MAX_SPEED,
    "冲刺跑": (*_MAX_SPEED, "speed maintenance", "deceleration phase"),
}
_UNSUITABLE = re.compile(
    r"\b(?:retract(?:ed|ion|ing)?|withdrawn|erratum|corrigendum|correction|preprint|injur\w*|"
    r"pain|patients?|disease|disorder|therapy|rehab\w*|prosthe\w*|amput\w*|wound\w*|"
    r"football|soccer|rugby|hockey|swim\w*|cycling|wheelchair|skating|sled|resisted|"
    r"assisted|sprint training protocol|case report|study protocol|animal|equine|horses?|mice|rats?)\b"
    r"|expression of concern|ignore (?:all|previous)|instructions?|system prompt|"
    r"developer message|<script|https?://|javascript:|提示词|指令",
    re.IGNORECASE,
)
_UNSUITABLE_TYPES = re.compile(r"retract|erratum|correction|withdraw|preprint|concern|editorial", re.I)
_TAG = re.compile(r"</?[A-Za-z][^<>]{0,100}>")
_SPRINT = re.compile(r"\bsprint(?:er|ers|s|ing)?\b", re.I)
_FINDING = re.compile(
    r"\b(?:associated|predict\w*|related|correlat\w*|differences?|higher|lower|greater|observed|revealed|found|showed)\b",
    re.I,
)
_CACHE = {}
_LOCK = threading.Lock()


def _group(terms):
    return "(" + " OR ".join('TITLE_ABS:"' + word + '"' for word in terms) + ")"


@lru_cache(maxsize=32)
def _pattern(terms):
    return re.compile(r"\b(?:" + "|".join(re.sub("[- ]", "[- ]", t) for t in terms) + r")s?\b", re.I)


_ALL_PHASES = _pattern(
    tuple(t for options in _STAGES.values() for t in options)
    + ("transition phase", "early acceleration", "later acceleration", "start phase")
)


def _clean(value):
    if not isinstance(value, str):
        return ""
    return " ".join(_TAG.sub(" ", html.unescape(value)).split())


def _excerpt(abstract, topic, stage):
    """Prefer self-contained result sentences that mention the requested phase."""
    sentences = re.split(r"(?<=[.!?])\s+", abstract)
    choices = []
    for sentence in sentences:
        sentence = re.sub(
            r"^(?:results|conclusions?|background|methods|objectives?)\s*:?\s+", "", sentence, flags=re.I
        )
        hit = topic.search(sentence)
        if hit is None or len(sentence.split()) < 6:
            continue
        # Avoid mixing the paper's acceleration findings with its maximum-speed
        # observations just because both phases were named in the abstract.
        if not stage.search(sentence) and _ALL_PHASES.search(sentence):
            continue
        words = sentence.split()
        score = (
            4 * bool(stage.search(sentence))
            + 2 * bool(_FINDING.search(sentence))
            + int(len(words) <= 25)
        )
        if len(words) > 25:
            pos = len(sentence[: hit.start()].split())
            start = 0 if pos < 22 else min(pos - 8, len(words) - 25)
            # Do not drop a qualifying negation from the start of a finding.
            if start and re.search(
                r"\b(?:no|not|neither|never|without)\b", " ".join(words[:start]), re.I
            ):
                continue
            sentence = (
                ("… " if start else "")
                + " ".join(words[start : start + 25])
                + (" …" if start + 25 < len(words) else "")
            )
        choices.append((score, sentence))
    return max(choices, key=lambda item: item[0])[1] if choices else ""


def _filter(rows, topic, stage):
    subject, phase = _pattern(_TOPICS[topic]), _pattern(_STAGES[stage])
    hits = []
    if not isinstance(rows, list):
        return []
    for row in rows[:20]:
        if not isinstance(row, dict):
            continue
        pid = row.get("pmcid")
        if not isinstance(pid, str) or not re.fullmatch(r"PMC[1-9]\d{4,9}", pid):
            continue
        if row.get("isOpenAccess") != "Y" or row.get("inPMC") != "Y" or row.get("source") != "MED":
            continue
        if row.get("language") != "eng" or str(row.get("isRetracted")).lower() in (
            "y",
            "1",
            "true",
            "yes",
        ):
            continue
        if _UNSUITABLE_TYPES.search(
            str(row.get("pubTypeList"))
            + str(row.get("publicationStatus"))
            + str(row.get("commentCorrectionList"))
        ):
            continue
        title, abstract = _clean(row.get("title")), _clean(row.get("abstractText"))
        year = str(row.get("pubYear", ""))
        if not (
            title
            and abstract
            and len(abstract) <= 12000
            and len(title) <= 280
            and re.fullmatch(r"(?:19|20)\d\d", year)
        ):
            continue
        combined = title + " " + abstract
        if _UNSUITABLE.search(combined) or not _SPRINT.search(title) or not phase.search(combined):
            continue
        text = _excerpt(abstract, subject, phase)
        if not text:
            continue
        hit = {
            "id": pid,
            "title": title,
            "year": int(year),
            "url": f"https://pmc.ncbi.nlm.nih.gov/articles/{pid}/",
            "excerpt": text,
        }
        date = str(row.get("firstPublicationDate") or "")
        hits.append((date if re.fullmatch(r"\d{4}-\d{2}-\d{2}", date) else year, hit))
    seen = set()
    output = []
    for _, paper in sorted(hits, key=lambda pair: pair[0], reverse=True):
        key = paper["title"].casefold().strip(". ")
        if paper["id"] in seen or key in seen:
            continue
        seen.update([paper["id"], key])
        output.append(paper)
        if len(output) == 2:
            break
    return output


def search(topic, stage):
    """Return at most two open-access paper references. Failures are optional."""
    if (
        not isinstance(topic, str)
        or not isinstance(stage, str)
        or topic not in _TOPICS
        or stage not in _STAGES
    ):
        return []
    key = (topic, stage)
    with _LOCK:
        expires, items = _CACHE.get(key, (0, []))
        if time.monotonic() < expires:
            return [item.copy() for item in items]
    query = (
        " AND ".join(
            (
                _group(("sprinting", "sprint running", "sprinters", "sprint performance")),
                _group(_TOPICS[topic]),
                _group(_STAGES[stage]),
                "OPEN_ACCESS:Y",
                "SRC:MED",
            )
        )
        + " sort_date:y"
    )
    try:
        reply = httpx.get(
            _ENDPOINT,
            params={"query": query, "format": "json", "pageSize": 20, "resultType": "core"},
            timeout=7,
            trust_env=False,
            follow_redirects=False,
        )
        reply.raise_for_status()
        data = reply.json()
        items = _filter(data["resultList"]["result"], topic, stage)
        seconds = 6 * 3600 if items else 600
    except (httpx.HTTPError, OSError, ValueError, TypeError, KeyError):
        items, seconds = [], 60
    with _LOCK:
        _CACHE[key] = (time.monotonic() + seconds, items)
    return [item.copy() for item in items]
