---
name: link-bitbuddies-office
description: Pair an already installed BitBuddies office with this ChatGPT plugin when the user asks to connect their Dot.
---

1. Ask the person to open **My Dot** in the BitBuddies office and get a pairing code. Only use a fresh code that the person supplies for this action.
2. Call `pair_office` with that code. Show the confirmation fingerprint exactly as the tool returns it. Tell the person to confirm the same fingerprint in their office and read the wording about sharing the project catalog.
3. Use `list_projects` after the person confirms. Explain if their computer or the Codex bridge is offline. Do not guess project identifiers or request access to arbitrary paths.
4. If they want to bring their Dot's appearance, ask them to paste or select a PNG showing only the avatar in **My Dot**, adjust the crop, review the pixel art and save it. The plugin does not read their ChatGPT avatar or need the capture.

When asked to start a new local Codex task through BitBuddies, choose a project from `list_projects`. Use a new operation identifier for a new task and reuse it only to retry delivery of the same request. Use `get_delegation` to follow the request. Do not report that work is complete without the completed status. If the previous launch was interrupted or uncertain, do not launch it again unless the user asks.
