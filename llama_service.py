"""AtomicChat's loopback-only llama.cpp server. No bearer token is attached."""

import json
import threading

import httpx

MODEL = "qwen4-35b-a3b-uncensored"
BASE = "http://127.0.0.1:18087"
_lock = threading.Lock()


def status():
    state = "offline"
    try:
        with httpx.Client(trust_env=False, follow_redirects=False, timeout=1.8) as client:
            response = client.get(BASE + "/v1/models")
            if response.status_code == 503:
                state = "loading"
            elif response.status_code == 200:
                state = (
                    "available"
                    if any(m.get("id") == MODEL for m in response.json()["data"])
                    else "different"
                )
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        pass
    return {"available": state == "available", "state": state, "model": MODEL, "busy": _lock.locked()}


def complete(instructions, data, schema):
    if not _lock.acquire(blocking=False):
        raise RuntimeError("Qwen4 正在分析上一条问题，请稍候。")
    try:
        if not status()["available"]:
            raise RuntimeError("没有在本机 18087 端口找到 Qwen4。请启动 Qwen4 本机服务并等待加载。")
        body = {
            "model": MODEL,
            "stream": False,
            "temperature": 0.15,
            "max_tokens": 780,
            "chat_template_kwargs": {"enable_thinking": False},
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "sprint_coaching", "strict": True, "schema": schema},
            },
            "messages": [
                {"role": "system", "content": instructions},
                {
                    "role": "user",
                    "content": json.dumps(
                        data, ensure_ascii=False, allow_nan=False, separators=(",", ":")
                    ),
                },
            ],
        }
        with httpx.Client(
            trust_env=False, follow_redirects=False, timeout=httpx.Timeout(600, connect=3)
        ) as client:
            res = client.post(BASE + "/v1/chat/completions", json=body)
            res.raise_for_status()
            item = res.json()["choices"][0]
            if item.get("finish_reason") != "stop":
                raise RuntimeError("本机 Qwen4 输出未完成，请缩短问题再试。")
            return json.loads(item["message"]["content"])
    except httpx.TimeoutException:
        raise RuntimeError("本机 Qwen4 响应超时，检查内存占用与模型状态。") from None
    except httpx.HTTPError:
        raise RuntimeError("本机 llama.cpp 服务连接失败，请检查 18087 端口及模型加载情况。") from None
    except (ValueError, TypeError, KeyError, IndexError):
        raise RuntimeError("本机 Qwen4 未返回有效的结构化报告。") from None
    finally:
        _lock.release()
