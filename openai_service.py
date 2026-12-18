"""Optional OpenAI Responses transport. One session key in backend memory only."""

import base64
import json
import re
import threading

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

URL = "https://api.openai.com/v1/responses"
MODELS = {
    "gpt-6.2-sol": "GPT-6.2 Sol",
    "gpt-6.3-astra": "GPT-6.3 Astra",
    "gpt-6-luna": "GPT-6 Luna",
    "gpt-5.4-mini": "GPT-5.4 mini",
}
DEFAULT = next(iter(MODELS))
router = APIRouter()
_lock = threading.Lock()
_key = ""
_inflight = threading.BoundedSemaphore(1)
KEY_PATTERN = re.compile(r"sk-[a-zA-Z0-9_.-]{16,500}")


class CloudError(RuntimeError):
    """Only fixed, user-safe messages are returned to the caller."""


def config():
    with _lock:
        return {"configured": bool(_key), "models": MODELS, "default": DEFAULT}


router.get("/api/coach/config")(config)


@router.post("/api/coach/key")
async def save_key(request: Request):
    # No Pydantic body validation here. 422 responses may echo invalid inputs.
    global _key
    msg = "请输入有效的 OpenAI 项目密钥。密钥只保存在本机服务内存。"
    if request.headers.get("content-type", "").split(";")[0] != "text/plain":
        raise HTTPException(400, msg)
    raw = bytearray()
    async for part in request.stream():
        if len(raw) + len(part) > 512:
            raise HTTPException(400, msg)
        raw.extend(part)
    if not raw.isascii():
        raise HTTPException(400, msg)
    value = raw.decode("ascii").strip()
    if not KEY_PATTERN.fullmatch(value):
        raise HTTPException(400, msg)
    with _lock:
        _key = value
    return config()


@router.delete("/api/coach/key")
def forget():
    global _key
    with _lock:
        _key = ""
    return config()


def _exchange(token, payload):
    # No redirects, custom base URLs, ambient proxies, or automatic retries.
    with httpx.Client(
        trust_env=False, follow_redirects=False, timeout=httpx.Timeout(110, connect=10)
    ) as client:
        return client.post(URL, json=payload, headers={"Authorization": "Bearer " + token})


def complete(model, instructions, data, schema, *, test=False, jpeg=None):
    with _lock:
        token = _key
    if not token:
        raise CloudError("还未配置密钥。请打开「教练设置」，在本机输入 OpenAI API Key。")
    if model not in MODELS:
        raise CloudError("请选择列表中的 OpenAI 模型。")
    if not _inflight.acquire(blocking=False):
        raise CloudError("上一条 OpenAI 请求仍在处理，请勿重复提交。")
    try:
        payload = {
            "model": model,
            "store": False,
            "instructions": instructions,
            "input": json.dumps(data, ensure_ascii=False, allow_nan=False),
            "text": {
                "format": {
                    "type": "json_schema",
                    "name": "sprint_check" if test else "sprint_coaching",
                    "strict": True,
                    "schema": schema,
                }
            },
            "reasoning": {"effort": "low" if test else "medium"},
            "max_output_tokens": 768 if test else 4200,
        }
        if jpeg is not None:
            if not isinstance(jpeg, bytes) or not jpeg.startswith(b"\xff\xd8") or len(jpeg) > 3_000_000:
                raise CloudError("本机关键帧图不可用，没有发送。")
            payload["input"] = [
                {
                    "role": "user",
                    "content": [
                        {"type": "input_text", "text": payload["input"]},
                        {
                            "type": "input_image",
                            "detail": "high",
                            "image_url": "data:image/jpeg;base64,"
                            + base64.b64encode(jpeg).decode("ascii"),
                        },
                    ],
                }
            ]
        res = _exchange(token, payload)
        if res.status_code != 200:
            detail = {
                400: "请求参数或模型不兼容，请更换模型后重试。",
                401: "密钥无效或已失效，请在教练设置里重新输入。",
                403: "当前项目无此模型的使用权限或服务不可用。",
                404: "当前项目无法使用所选模型，请更换模型。",
                429: "请求受到限制，请检查项目余额、用量上限和频率。",
            }.get(res.status_code, "服务暂时不可用，请稍后再试。")
            raise CloudError(f"OpenAI 返回 HTTP {res.status_code}。{detail}")
        result = res.json()
        if result.get("status") != "completed":
            raise CloudError("OpenAI 没有完成本次回答。请缩短问题后重试。")
        blocks = [
            c
            for item in result.get("output", [])
            if item.get("type") == "message"
            for c in item.get("content", [])
        ]
        if any(c.get("type") == "refusal" for c in blocks):
            raise CloudError("模型没有回答这个问题。请聚焦可见动作和技术练习。")
        text = "".join(c.get("text", "") for c in blocks if c.get("type") == "output_text")
        if token in text or KEY_PATTERN.search(text):
            raise CloudError("输出包含敏感内容，已丢弃。")
        obj = json.loads(text)
        if not isinstance(obj, dict):
            raise TypeError
        return obj
    except httpx.TimeoutException:
        raise CloudError("OpenAI 请求超时。没有自动重试，请先查看项目用量。") from None
    except httpx.HTTPError:
        raise CloudError("无法通过 HTTPS 连接 OpenAI，请检查网络。") from None
    except (AttributeError, ValueError, TypeError, KeyError):
        raise CloudError("OpenAI 响应格式异常，未保存答复。") from None
    finally:
        _inflight.release()


class Check(BaseModel):
    model: str = DEFAULT


@router.post("/api/coach/check")
def check(body: Check):
    schema = {
        "type": "object",
        "properties": {"status": {"type": "string", "enum": ["ok"]}},
        "required": ["status"],
        "additionalProperties": False,
    }
    try:
        reply = complete(
            body.model, "Return the connection status as JSON.", {"test": "ping"}, schema, test=True
        )
        if reply != {"status": "ok"}:
            raise CloudError("没有收到有效的连接测试答复。")
    except CloudError as exc:
        raise HTTPException(503, str(exc)) from None
    return {"connected": True, "model": body.model}
