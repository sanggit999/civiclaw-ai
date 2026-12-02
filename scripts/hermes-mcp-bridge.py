#!/usr/bin/env python3
"""
CivicLaw AI -> Hermes Agent Stdio MCP Bridge (WSL2 Ubuntu)
Chạy thuần bằng Python3 stdlib (0 dependency ngoài), tự động dò WSL Host IP
để gọi POST http://<HOST_IP>:3001/mcp kèm x-api-key từ .env.
"""
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path


def detect_wsl_host_ip() -> str:
    env_ip = os.environ.get("CIVICLAW_GATEWAY_HOST", "").strip()
    if env_ip:
        return env_ip
    try:
        out = subprocess.check_output(["ip", "route"], text=True, timeout=2)
        for line in out.splitlines():
            if line.startswith("default "):
                parts = line.split()
                if len(parts) >= 3:
                    return parts[2]
    except Exception:
        pass
    return "127.0.0.1"


def load_gateway_api_key() -> str:
    key = os.environ.get("GATEWAY_API_KEY", "").strip()
    if key:
        return key
    env_file = os.environ.get("CIVICLAW_ENV_FILE", "/mnt/d/civiclaw-ai/.env")
    path = Path(env_file)
    if path.exists():
        for raw_line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if line.startswith("GATEWAY_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


def post_json_rpc(endpoint: str, api_key: str, payload: dict) -> tuple[int, str]:
    body = json.dumps(payload).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["x-api-key"] = api_key
    req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read().decode("utf-8")
    except urllib.error.HTTPError as err:
        return err.code, err.read().decode("utf-8", errors="ignore")


def main() -> None:
    port = os.environ.get("CIVICLAW_GATEWAY_PORT", "3001").strip()
    host_ip = detect_wsl_host_ip()
    endpoint = os.environ.get("CIVICLAW_MCP_URL", f"http://{host_ip}:{port}/mcp")
    api_key = load_gateway_api_key()

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError as exc:
            err_resp = {
                "jsonrpc": "2.0",
                "id": None,
                "error": {"code": -32700, "message": f"Parse error: {exc}"},
            }
            sys.stdout.write(json.dumps(err_resp) + "\n")
            sys.stdout.flush()
            continue

        req_id = payload.get("id")
        try:
            status, text = post_json_rpc(endpoint, api_key, payload)
            if status == 202 or req_id is None:
                continue
            if text.strip():
                sys.stdout.write(text.strip() + "\n")
            else:
                sys.stdout.write(
                    json.dumps(
                        {
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "error": {"code": -32000, "message": f"Empty HTTP {status}"},
                        }
                    )
                    + "\n"
                )
        except Exception as exc:
            if req_id is not None:
                err_resp = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {
                        "code": -32001,
                        "message": f"CivicLaw Gateway unreachable ({endpoint}): {exc}",
                    },
                }
                sys.stdout.write(json.dumps(err_resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
