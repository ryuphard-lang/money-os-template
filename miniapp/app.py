"""Money OS — Pickle ミニアプリ用の中継バックエンド（Flask）。

ミニアプリの WebView は外部ネットワークに出られないため、画面（`index.html`）は
この Flask の `api/...` 経由で Supabase を読み書きする。Web版（Vercel）は
ブラウザから直接 Supabase へつなぐので、このファイルはミニアプリ版だけに必要。

必要な環境変数（このファイルには絶対に直書きしない）:
    SUPABASE_URL        https://<project-ref>.supabase.co
    SUPABASE_ANON_KEY   Supabase の anon キー

起動:
    pip install flask requests
    SUPABASE_URL=... SUPABASE_ANON_KEY=... python app.py
"""

import json
import os
from datetime import datetime, timezone

import requests
from flask import Flask, jsonify, request

app = Flask(__name__)

SUPABASE_URL = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
SUPABASE_ANON_KEY = os.environ.get("SUPABASE_ANON_KEY") or ""

STATE_TITLE = "__money_state_v1"
TIMEOUT = (3, 5)
MAX_STATE_BYTES = 190 * 1024


def _now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _headers(body=None):
    h = {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": "Bearer " + SUPABASE_ANON_KEY,
        "Accept": "application/json",
    }
    if body is not None:
        h["Content-Type"] = "application/json"
        h["Prefer"] = "return=representation"
    return h


def _rest(method, path, params=None, body=None):
    """Supabase REST を1回叩く。(data, error) を返す。"""
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        return None, "SUPABASE_URL / SUPABASE_ANON_KEY が未設定です"
    try:
        r = requests.request(
            method,
            SUPABASE_URL + "/rest/v1/" + path,
            params=params,
            headers=_headers(body),
            data=json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None,
            timeout=TIMEOUT,
        )
    except requests.RequestException:
        return None, "Supabase に接続できませんでした"
    if r.status_code >= 300:
        return None, "Supabase %s: %s" % (r.status_code, (r.text or "")[:160])
    if not (r.content or b"").strip():
        return [], None
    try:
        return r.json(), None
    except ValueError:
        return [], None


def _parse_sub(sub):
    try:
        doc = json.loads(sub) if isinstance(sub, str) else sub
    except (TypeError, ValueError):
        return None
    return doc if isinstance(doc, dict) else None


def _state_row():
    """最新の __money_state_v1 1行（id, sub）を返す。(row|None, error)"""
    rows, err = _rest(
        "GET",
        "memos",
        {"select": "id,sub", "title": "eq." + STATE_TITLE, "limit": "1"},
    )
    if err:
        return None, err
    if isinstance(rows, list) and rows:
        return rows[0], None
    return None, None


def _transactions():
    rows, err = _rest("GET", "transactions", {"select": "*", "order": "occurred_on.desc"})
    if err:
        return [], err
    return rows if isinstance(rows, list) else [], None


def _memos():
    rows, err = _rest(
        "GET",
        "memos",
        {"select": "id,kind,title,sub,done,created_at", "order": "created_at.asc"},
    )
    if err:
        return [], err
    rows = rows if isinstance(rows, list) else []
    return [m for m in rows if not str(m.get("title") or "").startswith("__")], None


def _state_payload(row):
    state = _parse_sub((row or {}).get("sub"))
    return state, (state or {}).get("updatedAt")


@app.get("/api/load")
def load():
    """ミニアプリを開いたときに window.initialData へ渡る（画面の初期表示）。"""
    row, err = _state_row()
    if err:
        return jsonify(ok=False, error=err), 502
    txns, _ = _transactions()
    state, stamp = _state_payload(row)
    return jsonify(ok=True, state=state, stamp=stamp, transactions=txns)


@app.get("/api/state")
def get_state():
    """タブ復帰（visibilitychange）時の自動同期用。"""
    row, err = _state_row()
    if err:
        return jsonify(ok=False, error=err), 502
    txns, _ = _transactions()
    state, stamp = _state_payload(row)
    return jsonify(ok=True, state=state, stamp=stamp, transactions=txns)


@app.post("/api/state")
def save_state():
    """{state, expectedUpdatedAt, force} を保存する（Web版と同じ updatedAt 競合ガード）。"""
    body = request.get_json(force=True, silent=True) or {}
    state = body.get("state")
    if not isinstance(state, dict):
        return jsonify(ok=False, error="state が必要です"), 400
    force = bool(body.get("force"))
    expected = body.get("expectedUpdatedAt") or None

    payload = dict(state)
    payload["updatedAt"] = _now_iso()
    sub = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    if len(sub.encode("utf-8")) > MAX_STATE_BYTES:
        return jsonify(ok=False, error="データが大きすぎて保存できません"), 413

    row, err = _state_row()
    if err:
        return jsonify(ok=False, error=err), 502

    if row:
        cur = _parse_sub(row.get("sub"))
        cur_stamp = (cur or {}).get("updatedAt")
        if not force and expected and cur_stamp and cur_stamp != expected:
            return jsonify(ok=False, conflict=True, serverStamp=cur_stamp, serverState=cur)

        params = {"id": "eq." + str(row.get("id"))}
        if not force and cur_stamp:
            # 読んだ版のままであるときだけ更新する（確認直後に別の端末が書いた場合も弾く）
            params["sub"] = "like.*%s*" % cur_stamp
        updated, err = _rest(
            "PATCH",
            "memos",
            params,
            {"kind": "memo", "title": STATE_TITLE, "sub": sub, "done": True},
        )
        if err:
            return jsonify(ok=False, error=err), 502
        if not force and not updated:
            fresh, _ = _state_row()
            fresh_state, fresh_stamp = _state_payload(fresh)
            return jsonify(ok=False, conflict=True, serverStamp=fresh_stamp, serverState=fresh_state)
        return jsonify(ok=True, stamp=payload["updatedAt"])

    inserted, err = _rest(
        "POST", "memos", None, {"kind": "memo", "title": STATE_TITLE, "sub": sub, "done": True}
    )
    if err:
        return jsonify(ok=False, error=err), 502
    return jsonify(ok=True, stamp=payload["updatedAt"])


@app.get("/api/memos")
def memos():
    rows, err = _memos()
    if err:
        return jsonify(ok=False, error=err), 502
    return jsonify(ok=True, memos=rows)


@app.post("/api/memos")
def add_memo():
    body = request.get_json(force=True, silent=True) or {}
    title = str(body.get("title") or "").strip()
    if not title:
        return jsonify(ok=False, error="title が必要です"), 400
    kind = body.get("kind") if body.get("kind") in ("memo", "check") else "memo"
    row = {"kind": kind, "title": title[:300], "sub": body.get("sub") or None, "done": bool(body.get("done"))}
    inserted, err = _rest("POST", "memos", None, row)
    if err:
        return jsonify(ok=False, error=err), 502
    return jsonify(ok=True, memo=(inserted or [None])[0])


@app.post("/api/memos/toggle")
def toggle_memo():
    body = request.get_json(force=True, silent=True) or {}
    memo_id = body.get("id")
    if not memo_id:
        return jsonify(ok=False, error="id が必要です"), 400
    updated, err = _rest(
        "PATCH", "memos", {"id": "eq." + str(memo_id)}, {"done": bool(body.get("done"))}
    )
    if err:
        return jsonify(ok=False, error=err), 502
    if not updated:
        return jsonify(ok=False, error="メモが見つかりませんでした"), 404
    return jsonify(ok=True)


@app.post("/api/transactions/delete")
def delete_transaction():
    body = request.get_json(force=True, silent=True) or {}
    txn_id = body.get("id")
    if not txn_id:
        return jsonify(ok=False, error="id が必要です"), 400
    deleted, err = _rest("DELETE", "transactions", {"id": "eq." + str(txn_id)})
    if err:
        return jsonify(ok=False, error=err), 502
    return jsonify(ok=True)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT") or 8000))
