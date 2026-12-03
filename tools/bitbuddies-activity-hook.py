"""Log local signals from the supplier in the logbook without deciding permissions."""

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sys
from uuid import uuid4


SESSION_ID = re.compile(r"[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}\Z")
EVENTS = {"PermissionRequest": "permission_requested", "PermissionDenied": "permission_denied"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("provider", choices=("codex", "claude"))
    parser.add_argument("--profile", type=int, choices=range(1, 33), default=1)
    data_dir = Path(os.environ.get("BITBUDDIES_DATA_DIR") or Path.home() / ".bitbuddies-backend")
    default_state = data_dir / "bitbuddies-office"
    parser.add_argument("--state-dir", type=Path, default=Path(os.environ.get("BITBUDDIES_STATE_DIR", default_state)))
    args = parser.parse_args()

    try:
        raw = sys.stdin.buffer.read(1024 * 1024 + 1)
        if len(raw) > 1024 * 1024:
            return
        data = json.loads(raw)
        if not isinstance(data, dict):
            return
        kind = EVENTS.get(data.get("hook_event_name"))
        session_id = data.get("session_id")
        if not kind or not isinstance(session_id, str) or not SESSION_ID.fullmatch(session_id):
            return
        namespace = args.provider if args.profile == 1 else f"{args.provider}-{args.profile}"
        event = {
            "session": f"{namespace}:{session_id}",
            "kind": kind,
            "timestamp": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        }
        folder = args.state_dir / "activity-signals"
        folder.mkdir(parents=True, exist_ok=True)
        name = uuid4().hex
        temporary = folder / f"{name}.tmp"
        temporary.write_text(json.dumps(event), encoding="utf-8")
        temporary.replace(folder / f"{name}.json")
    except (OSError, ValueError, TypeError):
        # The observer is optional. The vendor keeps its flow even if the disk fails.
        return


if __name__ == "__main__":
    main()
