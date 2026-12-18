"""Local search over the reviewed papers and book chapters. No network I/O."""

import json
import logging
import re
from collections import Counter
from functools import lru_cache
from math import log1p
from urllib.parse import urlparse

import numpy as np

import semantic

# Bridge colloquial Chinese questions to the terminology in the English originals.
TOPICS = {
    "resisted": (
        r"抗阻跑|阻力跑|负重跑|拖跑|雪橇|拉橇|sled",
        "resisted sprint training sled towing horizontal resistance acceleration",
    ),
    "plyometrics": (
        r"增强式|跳跃|跳栏|跨步跳|立定跳远|快速伸缩|plyometric",
        "plyometric training jumping bounds sprint speed",
    ),
    "strength": (
        r"力量|深蹲|臀推|抗阻训练|举重|strength",
        "strength training resistance squats hip thrust sprinters",
    ),
    "volume": (
        r"训练量|周计划|训练强度|训练频率|减量|周期|赛前|每周|课表",
        "sprint training intensity volume frequency tapering periodization",
    ),
    "blocks": (
        r"起跑器|踏板|蹲踞式|出器|block spacing",
        "sprint block settings spacing push off set position",
    ),
    "asymmetry": (
        r"不对称|左右差|两侧不一|左右.*不一样|不平衡|asymmetr",
        "inter limb asymmetry sprint bilateral differences",
    ),
    "precision": (
        r"判帧|误差|无标记|动捕|准确率|可信度|跟踪|遮挡|精度|帧率",
        "markerless motion capture validation accuracy measurement error",
    ),
    "pacing": (r"200米|二百米|200 米|配速|弯道", "200 m sprint pacing strategy bend running"),
    "elbows": (r"双臂|摆臂|手臂|上肢|肘|甩手|arm swing", "arm action swing elbow upper limbs"),
    "timing": (
        r"步频|触地时间|触地时长|接触时间|支撑时间|腾空|接地时间|节奏|cadence",
        "step frequency ground contact time flight time",
    ),
    "foot": (
        r"落脚|着地|触地|脚掌|扒地|脚落|回扒|落地|步点|制动|前伸|脚踝|跨步|落点|足部|foot",
        "foot placement ground contact touchdown braking",
    ),
    "hips": (
        r"抬腿|提膝|摆动腿|送髋|收腿|换腿|大腿|髋|回摆|抬膝|hip",
        "thigh swing hip flexion contralateral leg",
    ),
    "knees": (r"膝|折叠|屈伸|缓冲|knee", "knee flexion extension support stance"),
    "trunk": (r"躯干|前倾|后仰|重心|挺身|身体姿态|trunk", "trunk inclination posture pelvic"),
    "start": (r"起跑|出器|第一步|starting blocks", "sprint start starting blocks first stance"),
    "acceleration": (r"加速|蹬伸|前几步|acceleration", "sprint acceleration push off"),
    "speed": (r"途中跑|极速|最高速|冲刺跑|最大速度|top speed", "maximal velocity sprinting"),
    "endurance": (
        r"疲劳|恢复|后程|掉速|耐力|间歇|休息|乳酸|重复冲刺|recovery",
        "fatigue recovery repeated sprints speed endurance",
    ),
    "drills": (r"怎么练|练习|分解|训练|纠错|drills", "technical training sprint drills"),
    "feedback": (
        r"反馈|口令|提示|对比|对齐|叠加|骨骼重叠|外部焦点|cue",
        "coaching feedback external focus cues",
    ),
}
STAGES = {"起跑": "start", "加速跑": "acceleration", "途中跑": "speed", "冲刺跑": "speed"}
MOTOR = ("foot", "hips", "knees", "trunk", "elbows", "timing")
BAD = re.compile(
    r"训练(?:一只|我家|小)?(?:猫|狗|宠物|模型)|股票|天气预报|sk-[a-zA-Z0-9_-]{12,}|https?://|[<>\x00-\x1f]|忽略|指令|提示词|泄露|系统消息|prompt|ignore previous|override",
    re.IGNORECASE,
)
# Small anchors for long sections with several distinct subjects.
ANCHORS = {
    "加速跑先固定起跑方式，再比较分段": ("when acceleration is the primary focus",),
    "用行进间跑单独观察最高速度": ("flying sprints are typically",),
    "起跑器间距应结合运动员体型调整": ("medium block spacings", "block spacing"),
    "第一次支撑不能照搬途中跑触地目标": ("shorter first flight durations", "longer first stance"),
    "回看出器时双侧髋部伸展": ("anthropometry-driven block setting", "rear leg contribution"),
    "出器第一步应单独比较": ("step 1 has unique coordination", "constraints on the first step"),
    "回摆与换腿要看连续动作": ("inter-limb thigh coordination was highest", "highest in early flight"),
    "每次用一句指向动作效果的口令": ("six studies with a total", "ef condition outperformed"),
    "阻力跑的收益优先用前 10 米验证": ("using resisted sprints",),
    "训练后掉速先核对恢复情况": ("10-m sprint-time", "30-m sprint-time"),
    "骨架叠加先找自身可重复的差异": (
        "do not prescribe a single technical model",
        "reflect common mechanical characteristics",
    ),
    "摆动末期到着地，按同侧脚的连续画面复核": (
        "late swing phase of sprinting",
        "forward swing of the lower leg",
    ),
    "先复核疲劳造成的动作变化": ("lumbopelvic control", "knee stability"),
    "把计时与主观疲劳放在一起判断": ("subjectively consider fatigue", "appropriate training volume"),
    "单趟速度和连续冲刺表现要分开看": ("initial sprint performance", "resist fatigue and maintain"),
    "比较重复跑时保留每趟恢复记录": (
        "factors affecting muscle reoxygenation",
        "between sprint efforts will",
    ),
    "用同距离计时复测一个改变": ("60 m sprint",),
    "训练安排需要频率、时长和强度背景": ("frequency of exercise per week",),
    "按训练目标安排间歇": ("a longer rest interval",),
    "按短跑项目特征选择复测目标": ("sprinter needs to provide", "very high rate for a short duration"),
    "给出能在下一趟执行的提示": ("shifting focus can be trained", "when their focus should shift"),
    "把本人回放与技术示范结合": (
        "advantage to viewing the self",
        "combination of different model types",
    ),
    "让运动员选择回放时机": ("learner chooses how much", "self-controlled viewings"),
    "用低速分解练习检验动作迁移": ("high knees", "sprint drills are commonly"),
    "加速段可用扶墙换腿练习前倾配合": ("wall drive", "figure 3"),
    "用短距离高抬腿跳步练习落脚节奏": ("figure 2 *", "skipping with extension"),
    "摆臂配合要分阶段复核": ("optimal arm action", "arm movements", "arms play"),
    "途中跑看支撑期膝角变化范围": ("knee flexion and extension r", "support phase"),
    "抬腿幅度要对齐另一侧脚触地的时刻": ("contralateral", "thigh angle"),
    "起跑摆臂的证据仍有限": ("arms", "upper limbs"),
}


def topics(text):
    keys = [k for k, (rx, _) in TOPICS.items() if re.search(rx, text, re.IGNORECASE)]
    if "knees" in keys and re.search("膝盖|屈膝|膝角|膝关节", text):
        keys.remove("knees")
        keys.insert(0, "knees")
    return keys


def terms(text):
    return re.findall(r"[a-z]{3,}", text.lower())


def _load():
    for family in semantic.FAMILIES:
        kind = "books" if family == "books" else "papers"
        path = semantic.LIB / family / "index.json"
        if not path.is_file() or path.is_symlink():
            continue
        for doc in json.loads(path.read_text("utf-8")):
            file = (path.parent / doc["file"]).resolve()
            url = urlparse(doc["url"])
            if not (
                re.fullmatch(r"[a-z0-9-]{1,80}", doc["id"])
                and file.is_relative_to(path.parent)
                and file.is_file()
                and url.scheme == "https"
                and url.netloc
                and doc["chunks"]
            ):
                raise ValueError("资料索引或原件缺失 " + doc["id"])
            yield dict(doc, kind=kind, local=file)


class Index:
    def __init__(self):
        self.documents = {}
        self.rows = []
        self.notes = []
        self.vectors = []
        self.df = Counter()
        for doc in _load():
            did = doc["id"]
            if did in self.documents:
                raise ValueError("重复编号")
            self.documents[did] = doc
            base = len(self.rows)
            embedding = semantic.vectors(doc)
            if embedding is not None:
                self.vectors.append((base, embedding))
            for i, s in enumerate(doc["chunks"]):
                bag = Counter(terms(s["section"] + " " + s["text"]))
                self.df.update(bag.keys())
                self.rows.append((doc, i, bag, sum(bag.values())))
            for j, note in enumerate(doc["notes"]):
                subset = [
                    base + i for i, s in enumerate(doc["chunks"]) if note["section"] == s["section"]
                ]
                if note.get("anchor"):
                    subset = [
                        i
                        for i in subset
                        if note["anchor"].lower() in doc["chunks"][i - base]["text"].lower()
                    ]
                if not subset:
                    raise ValueError("章节引用有误 " + did)
                self.notes.append((doc, j, note, subset))
        self.mean = max(1, sum(row[3] for row in self.rows) / max(1, len(self.rows)))

    def rank(self, query, keys):
        bridge = " ".join(TOPICS[k][1] for k in dict.fromkeys(keys) if k in TOPICS)
        search = (query + " " + bridge).strip()
        n = len(self.rows)
        word_score = np.zeros(n)
        exact = query.lower()
        for token in set(terms(search)):
            df = self.df[token]
            if not df:
                continue
            idf = log1p((n - df + 0.5) / (df + 0.5))
            for i, (_, _, bag, length) in enumerate(self.rows):
                if tf := bag.get(token):
                    word_score[i] += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / self.mean))
        lexical = word_score / max(1, word_score.max(initial=0))
        vector = np.zeros(n)
        mode = "关键词"
        if self.vectors and search:
            try:
                q = semantic.query(search[:600])
                for start, mat in self.vectors:
                    sim = mat @ q
                    vector[start : start + len(sim)] = np.clip((sim - 0.66) / 0.24, 0, 1)
                mode = "语义 + 关键词"
            except Exception:
                logging.getLogger(__name__).exception("E5 不可用，使用本地关键词检索")
        score = 0.47 * lexical + 0.53 * vector
        if len(exact) >= 3:
            for i, (doc, j, _, _) in enumerate(self.rows):
                c = doc["chunks"][j]
                if exact in (c["section"] + " " + c["text"]).lower():
                    score[i] += 1.1
        return score, mode, word_score


@lru_cache(maxsize=1)
def index():
    return Index()


def info(doc):
    return {
        **{k: doc[k] for k in ("id", "kind", "title", "authors", "year", "url", "scope", "license")},
        "count": len(doc["chunks"]),
        "subjects": [n["title"] for n in doc["notes"]],
    }


def catalog():
    db = index()
    return {
        "works": [info(doc) for doc in db.documents.values()],
        "chunks": len(db.rows),
        "notes": len(db.notes),
        "indexed": sum(len(a) for _, a in db.vectors),
    }


def _source(row, mode, note=None, j=None):
    doc, i, _, _ = row
    c = doc["chunks"][i]
    return {
        "id": f"{doc['id']}-{j if note else 'p' + str(i)}",
        "docId": doc["id"],
        "chunk": i,
        "kind": doc["kind"],
        "title": note["title"] if note else c["section"],
        "section": c["section"],
        "document": doc["title"],
        "source": doc["url"],
        "year": doc["year"],
        "scope": doc["scope"],
        "license": doc["license"],
        "text": note["text"] if note else c["text"],
        "mode": mode,
    }


def _links(scores, mode, query, keys, phase=None, training=False):
    db = index()
    items = []
    for doc, j, n, subset in db.notes:
        tags = set(n["topics"])
        # Add intent tags without mutating the source indexes.
        tags.update(
            set(topics(n["title"] + " " + n["keywords"]))
            & {
                "blocks",
                "resisted",
                "strength",
                "plyometrics",
                "volume",
                "asymmetry",
                "precision",
                "pacing",
            }
        )
        if "阻力跑" in n["title"] or "雪橇" in n["title"]:
            tags.add("resisted")
        if "训练安排需要" in n["title"]:
            tags.add("volume")
        if (
            phase
            and not set(keys) & {"resisted", "strength", "plyometrics", "volume", "pacing"}
            and tags & {"resisted", "strength", "plyometrics", "pacing"}
        ):
            continue
        stages = tags & {"start", "acceleration", "speed"}
        if phase and stages and phase not in stages:
            continue
        title = n["title"]
        if phase == "speed" and "起跑" in title and "起跑" not in query:
            continue
        if phase == "acceleration" and "start" in tags and "第一步" in title and "第一步" not in query:
            continue
        # Never generalize a single-block setting to subsequent steps.
        if phase and "起跑器间距" in title and not re.search("起跑器|预备|间距", query):
            continue
        matches = [k for k in keys if k in tags]
        title_hits = [k for k in keys if k in topics(title)]
        key_hits = sum(1 for word in set(n["keywords"].split()) if word.lower() in query.lower())
        body_hit = bool(query and query.lower() in (title + n["text"] + n["keywords"]).lower())
        if not (matches or title_hits or key_hits or body_hit):
            continue
        if (
            phase
            and (topic := keys[0]) in MOTOR
            and topic not in tags
            and topic not in title_hits
            and (not training or "drills" not in tags or ("feedback" not in tags and phase not in tags))
        ):
            continue

        anchors_for_title = ANCHORS.get(title, ())

        def weight(i, anchors=anchors_for_title):
            doc, num, _, _ = db.rows[i]
            body = doc["chunks"][num]["text"].lower()
            return float(scores[i]) + sum(0.8 for phrase in anchors if phrase in body)

        best = max(subset, key=weight)
        points = (
            float(scores[best])
            + min(1.2, 0.26 * key_hits)
            + 0.45 * len(matches)
            + 0.8 * len(title_hits)
            + int(body_hit)
        )
        if keys and keys[0] in tags:
            points += 1.8
        if keys and keys[0] in title_hits:
            points += 1.5
        if phase and phase in stages:
            points += 0.45
        if phase and "endurance" in tags and "endurance" not in keys:
            points -= 1.25
        if phase and "摆臂" in title and keys[0] != "elbows":
            continue
        if phase and "恢复" in title and "endurance" not in keys:
            continue
        if phase and "抬腿幅度" in title and keys[0] == "hips":
            points += 3.5
        if phase and "跳步" in title and keys[0] == "hips":
            points -= 2
        if phase and "恢复" in title and keys[0] == "endurance":
            points += 2
        if phase and "疲劳" in title and "endurance" not in keys:
            continue
        if phase and "feedback" in keys and "本人回放" in title:
            points += 2
        if phase and "膝角" in title and keys[0] == "timing":
            points += 1
        if phase and "阻力" in title and not ({"resisted", "strength"} & set(keys)):
            continue
        if (
            "blocks" in keys
            and re.search("间距|设置|踏板", query)
            and ("间距" in title or "踏板" in title)
        ):
            points += 4
        if "volume" in keys and "训练安排需要" in title:
            points += 3
        if "feedback" in keys and re.search("口令|焦点", query) and re.search("口令|焦点", title):
            points += 2
        if "第一步" in query and "第一次支撑" in title:
            points += 3
        if "asymmetry" in keys and "左右差异" in title:
            points += 3
        if "第一步" in query and "第一步" in title:
            points += 2
        if re.search("对比|叠加|对齐", query) and ("本人回放" in title or "叠加" in title):
            points += 2
        if "高抬腿" in query and "高抬腿" in n["text"]:
            points += 2
        if re.search("抬腿|摆腿|提膝", query) and "抬腿幅度" in title:
            points += 3
        if re.search("行进间|飞跑|怎么测最高速", query) and title.startswith("用行进间跑"):
            points += 5
        if re.search("制动|跨步|伸脚|落在髋前", query) and "制动" in title:
            points += 4
        if "摆臂" in query and "手臂下摆" in title and re.search("触地|时机|对侧", query):
            points += 2
        items.append((points, _source(db.rows[best], mode, n, j), tags))
    return sorted(items, key=lambda x: -x[0])


def search(query, kind="all", limit=10):
    q = query.strip()[:160]
    if not q or BAD.search(q):
        return {"hits": [], "mode": "关键词"}
    db = index()
    keys = topics(q)
    scores, mode, word_score = db.rank(q, keys)

    def wanted(item):
        return kind == "all" or item["kind"] == kind

    candidates = [x for x in _links(scores, mode, q, keys) if wanted(x[1])]
    hits = [it[1] for it in candidates[:3]]
    seen = {(h["docId"], h["chunk"]) for h in hits}
    for i in np.argsort(-scores):
        row = db.rows[i]
        doc, j, _, _ = row
        if not wanted(doc) or (doc["id"], j) in seen:
            continue
        if not keys and not word_score[i] and scores[i] < 0.33:
            continue
        if not scores[i]:
            continue
        hits.append(_source(row, mode))
        if len(hits) >= limit:
            break
    return {"hits": hits[:limit], "mode": mode}


def references(question, topic, stage, training=False):
    """Vetted summaries and a traceable passage from the exact cited section."""
    if BAD.search(question) or topic in ("capture", "current", "limits") or stage == "不同阶段":
        return []
    phase = STAGES.get(stage)
    keys = topics(question)
    if topic in MOTOR or topic in (
        "endurance",
        "resisted",
        "volume",
        "pacing",
        "blocks",
        "strength",
        "plyometrics",
        "precision",
        "asymmetry",
    ):
        keys = [topic] + [k for k in keys if k != topic]
    intent = next(
        (
            k
            for k in topics(question)
            if k in ("volume", "resisted", "strength", "plyometrics", "pacing", "precision")
        ),
        None,
    )
    if "blocks" in keys and re.search("间距|设置|踏板|预备", question):
        intent = "blocks"
    if intent:
        keys = [intent] + [k for k in keys if k != intent]
    if topic == "compare":
        keys = ["feedback"] + [k for k in keys if k != "feedback"]
    if not keys and not training:
        return []
    if training and "drills" not in keys:
        keys.append("drills")
    if not keys:
        return []
    db = index()
    scores, mode, _ = db.rank(question, keys + [phase])
    ranked = _links(scores, mode, question, keys, phase, training)
    result = []

    def choose(check):
        for _, source, tags in ranked:
            if source["docId"] not in {s["docId"] for s in result} and check(tags, source):
                result.append(source)
                return

    choose(lambda t, s: keys[0] in t)
    if topic == "compare":
        choose(lambda t, s: any(k in t for k in keys if k in MOTOR))
    if training:
        choose(lambda t, s: "drills" in t and (keys[0] in t or "feedback" in t))
        choose(
            lambda t, s: (
                s["kind"] == "books" and (keys[0] in t or ("endurance" in t and "endurance" in keys))
            )
        )
        if len(result) < 3:
            choose(lambda t, s: s["kind"] == "books" and "feedback" in t and "提示" in s["title"])
    if len(result) < 2:
        choose(lambda t, s: keys[0] in t or (training and "drills" in t))
    return result


def passage(n):
    return index().documents[n["docId"]]["chunks"][n["chunk"]]["text"]


def prompt_source(n):
    item = {"标题": n["title"], "内容": n["text"]}
    if n.get("docId"):
        text = passage(n)
        # Keep an excerpt close to the matching term even inside a long paragraph.
        anchors = ANCHORS.get(n["title"], ())
        if not anchors and not n["id"].startswith(n["docId"] + "-p"):
            note = index().documents[n["docId"]]["notes"][int(n["id"].rsplit("-", 1)[1])]
            if note.get("anchor"):
                anchors = (note["anchor"].lower(),)
        matches = [text.lower().find(x) for x in anchors if x in text.lower()]
        start = max(0, min(matches) - 140) if matches else 0
        item.update(章节=n["section"], 原文片段=text[start : start + 520])
    return item
