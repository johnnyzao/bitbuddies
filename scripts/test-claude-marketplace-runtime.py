"""Exercise Git-installed plugins in a real Claude Code terminal with a local model fixture."""

import fcntl
import json
import os
from pathlib import Path
import pty
import select
import signal
import socket
import struct
import subprocess
import sys
import termios
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote
from urllib.request import Request, urlopen
from uuid import uuid4


backend, claude = map(Path, sys.argv[1:3])
profile = Path(os.environ["CLAUDE_CONFIG_DIR"])
work = Path.cwd()
root = work.parent
markers = {key: work / filename for key, filename in [
    ("PILOT_ALLOW", "approved.txt"), ("PILOT_DENY", "denied.txt"),
]}
received = []
results = []


class FixtureModel(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if "count_tokens" in self.path:
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"input_tokens":20}')
            return
        if not self.path.startswith("/v1/messages") or not request.get("messages"):
            self.send_error(404)
            return
        blocks = request["messages"][-1].get("content", [])
        if isinstance(blocks, str):
            blocks = [{"text": blocks}]
        text = " ".join(block.get("text", "") for block in blocks)
        marker = next((key for key in [*markers, "PILOT_MESSAGE"] if key in text), None)
        if marker:
            received.append(marker)
        results.extend(block for block in blocks if block.get("type") == "tool_result")
        use_tool = marker in markers
        block = (
            {"type": "tool_use", "id": "toolu_" + marker,
             "name": "Write", "input": {"file_path": str(markers[marker]), "content": marker}}
            if use_tool else {"type": "text", "text": "Pilot response"}
        )
        usage = {"input_tokens": 20, "output_tokens": 10}
        stop = "tool_use" if use_tool else "end_turn"
        message = {"id": "msg_" + uuid4().hex, "type": "message", "role": "assistant",
                   "model": request["model"], "content": [block], "stop_reason": stop,
                   "stop_sequence": None, "usage": usage}
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream" if request.get("stream") else "application/json")
        self.end_headers()
        if not request.get("stream"):
            self.wfile.write(json.dumps(message).encode())
            return

        def event(name, **fields):
            self.wfile.write((f"event: {name}\ndata: " + json.dumps({"type": name, **fields}) + "\n\n").encode())

        event("message_start", message=message | {
            "content": [], "stop_reason": None, "usage": usage | {"output_tokens": 0},
        })
        event("content_block_start", index=0, content_block=block | ({"input": {}} if use_tool else {"text": ""}))
        delta = ({"type": "input_json_delta", "partial_json": json.dumps(block["input"])}
                 if use_tool else {"type": "text_delta", "text": block["text"]})
        event("content_block_delta", index=0, delta=delta)
        event("content_block_stop", index=0)
        event("message_delta", delta={"stop_reason": stop, "stop_sequence": None}, usage=usage)
        event("message_stop")


def until(check, timeout=30):
    deadline = time.monotonic() + timeout
    last_error = None
    while time.monotonic() < deadline:
        try:
            if result := check():
                return result
        except (OSError, ValueError) as error:
            last_error = error
        time.sleep(0.13)
    raise AssertionError(f"Timed out waiting for {check}: {last_error}")


gateway = ThreadingHTTPServer(("127.0.0.1", 0), FixtureModel)
threading.Thread(target=gateway.serve_forever, daemon=True).start()
with socket.socket() as reservation:
    reservation.bind(("127.0.0.1", 0))
    port = reservation.getsockname()[1]
base = f"http://127.0.0.1:{port}"
(profile / ".claude.json").write_text(json.dumps({
    "hasCompletedOnboarding": True, "theme": "dark",
    "projects": {str(work): {"hasTrustDialogAccepted": True, "hasCompletedProjectOnboarding": True}},
}), encoding="utf-8")
settings_file = profile / "settings.json"
settings = json.loads(settings_file.read_text())
settings_file.write_text(json.dumps(settings | {"permissions": {"ask": ["Write"]}}), encoding="utf-8")
client = root / "client"
client.mkdir()
(client / "index.html").write_text("<!doctype html><title>Marketplace test</title>")
env = os.environ | {
    "ANTHROPIC_BASE_URL": f"http://127.0.0.1:{gateway.server_port}",
    "ANTHROPIC_AUTH_TOKEN": "fixture",
    "ANTHROPIC_MODEL": "claude-sonnet-4-6",
    "DISABLE_AUTOUPDATER": "1",
    "TERM": "xterm-256color",
    "BITBUDDIES_IN_DOCKER": "0",
    "BITBUDDIES_PORT": str(port),
    "BITBUDDIES_CLAUDE_DIRS": str(profile),
    "BITBUDDIES_CODEX": "0",
    "BITBUDDIES_WORLD": "0",
    "BITBUDDIES_CLIENT_DIR": str(client),
    "BITBUDDIES_DATA_DIR": str(root / "data"),
    "BITBUDDIES_USAGE_DIR": str(root / "usage"),
}
server = subprocess.Popen([backend], env=env, stdout=subprocess.DEVNULL)
viewer = None
terminal = None
log = bytearray()


def api(path, body=None, status=200):
    args = ({"data": json.dumps(body).encode(), "headers": {"Content-Type": "application/json", "Origin": base}}
            if body is not None else {})
    with urlopen(Request(base + path, **args), timeout=4) as response:
        assert response.status == status
        return json.load(response)


def pump():
    while select.select([fd], [], [], 0)[0]:
        try:
            chunk = os.read(fd, 65536)
        except OSError:
            break
        if not chunk:
            break
        log.extend(chunk)


def send(text):
    os.write(fd, (text + "\r").encode())


def agent():
    pump()
    return next((entry for entry in api("/api/snapshot")["agents"]
                 if entry["sessionId"] == session), {})


def decide(tool_id, behavior):
    pending = until(lambda: agent().get("permission"))
    api(f"/api/permissions/{quote(pending['id'], safe='')}/decision", {"behavior": behavior})
    return until(lambda: next((block for block in results if block.get("tool_use_id") == tool_id), None))


try:
    until(lambda: api("/api/health")["ok"])
    office_version = api("/api/health")["version"]
    viewer = urlopen(base + "/api/stream", timeout=45)
    viewer.readline()
    session = str(uuid4())
    terminal, fd = pty.fork()
    if terminal == 0:
        os.execvpe(claude, [str(claude), "--session-id", session, "--permission-mode", "manual"], env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 34, 120, 0, 0))

    def ready():
        present = agent().get("canMessage")
        if not present and b"trust this folder" in bytes(log).lower():
            send("")
        return present

    until(ready)
    send("/bitbuddies")

    def command_visible():
        pump()
        return all(value.encode() in log for value in ["BitBuddies", office_version, f"http://localhost:{port}"])

    until(command_visible)
    assert not received
    print("PASS /bitbuddies ran locally from the Git-installed plugin", flush=True)
    send("PILOT_ALLOW")
    assert decide("toolu_PILOT_ALLOW", "allow").get("is_error") is not True
    assert markers["PILOT_ALLOW"].read_text() == "PILOT_ALLOW"
    until(lambda: agent().get("status") == "idle")
    send("PILOT_DENY")
    assert decide("toolu_PILOT_DENY", "deny").get("is_error") is True
    assert not markers["PILOT_DENY"].exists()
    print("PASS approval executed the write and denial blocked the other write", flush=True)
    until(lambda: agent().get("status") == "idle")
    message = api("/api/messages", {"agentId": agent()["id"], "text": "PILOT_MESSAGE"}, status=201)
    until(lambda: api("/api/messages/" + message["id"])["status"] == "delivered")
    until(lambda: "PILOT_MESSAGE" in received)
    time.sleep(5)
    assert received.count("PILOT_MESSAGE") == 1
    print("PASS the message reached one model turn and was acknowledged", flush=True)
except Exception:
    if terminal:
        pump()
        print("Claude terminal tail:", repr(log[-2800:]), flush=True)
    raise
finally:
    if terminal:
        try:
            os.kill(terminal, signal.SIGTERM)
        except ProcessLookupError:
            pass
        os.close(fd)
        os.waitpid(terminal, 0)
    if viewer:
        viewer.close()
    server.terminate()
    server.wait(timeout=8)
    gateway.shutdown()
    gateway.server_close()
