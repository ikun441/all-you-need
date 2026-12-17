"""One-shot, stdin-only pyxianyu message sender for a verified Catbus session."""

import asyncio
import contextlib
import io
import json
import logging
import sys

MAX_INPUT = 160_000
MAX_TEXT = 100_000


def read_input():
    raw = sys.stdin.buffer.read(MAX_INPUT + 1)
    if not raw or len(raw) > MAX_INPUT:
        raise ValueError("invalid input size")
    value = json.loads(raw.decode("utf-8"))
    if not isinstance(value, dict):
        raise ValueError("invalid input")
    return value


def field(value, *names):
    for name in names:
        if isinstance(value, dict) and value.get(name) is not None:
            return value[name]
        found = getattr(value, name, None)
        if found is not None:
            return found
    return None


async def send(payload):
    cookies = payload.get("cookies")
    expected = str(payload.get("userId", ""))
    if not isinstance(cookies, dict) or not expected:
        raise ValueError("invalid account")
    if str(cookies.get("unb", "")) != expected or not cookies.get("_m_h5_tk"):
        raise PermissionError("account identity mismatch")

    recipient = str(payload.get("recipientId", ""))
    item_id = str(payload.get("itemId", ""))
    text = payload.get("text")
    if not recipient.isdigit() or not item_id.isdigit() or not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT:
        raise ValueError("invalid message request")

    cookie_string = "; ".join(f"{name}={value}" for name, value in cookies.items())
    if len(cookie_string) > 120_000:
        raise ValueError("invalid cookie size")

    # Keep upstream logs and incidental prints away from stdout/stderr. The
    # only process output is the sanitized JSON receipt written by main().
    from loguru import logger

    logger.remove()
    logging.disable(logging.CRITICAL)
    from pyxianyu.message import make_text
    from pyxianyu.xianyu_live import XianyuLive

    client = XianyuLive(cookie_string)
    if str(getattr(client, "myid", "")) != expected:
        raise PermissionError("provider identity mismatch")

    receipt = await asyncio.wait_for(
        client.send_msg_once(recipient, item_id, make_text(text)), timeout=65
    )
    message_id = field(receipt, "messageId", "message_id")
    status_code = field(receipt, "status_code", "statusCode")
    if not message_id or (status_code is not None and str(status_code) != "200"):
        raise RuntimeError("send not confirmed")
    message_id = str(message_id)
    if len(message_id) > 160:
        raise RuntimeError("invalid receipt")
    return {
        "identityVerified": True,
        "sent": True,
        "messageId": message_id,
        "statusCode": int(status_code) if status_code is not None else None,
    }


def main():
    output = sys.stdout
    quiet_stdout = io.StringIO()
    quiet_stderr = io.StringIO()
    try:
        with contextlib.redirect_stdout(quiet_stdout), contextlib.redirect_stderr(quiet_stderr):
            payload = read_input()
            result = asyncio.run(send(payload))
        output.write(json.dumps({"ok": True, "data": result}, ensure_ascii=False, separators=(",", ":")))
        output.write("\n")
        return 0
    except PermissionError:
        output.write(json.dumps({"ok": False, "error": "账号身份校验失败"}, ensure_ascii=False))
    except Exception:
        output.write(json.dumps({"ok": False, "error": "闲鱼消息发送未确认，请核对平台会话后再重试"}, ensure_ascii=False))
    output.write("\n")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
