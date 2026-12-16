"""Round 20 integration (HUNT-D13, CHATUI D19): the hunt promptbooks the chat's prompt library lists.

The six promptbooks are plain data in ``webui/src/lib/hunt-prompts.ts``, mapped through
``book(slug, 'hunt', ...)`` at the end of the chat's ``STARTER_PROMPTS`` (the Vitest tests pin
that they list under All prompts and under Hunt). This test reads the same file, so a promptbook
whose wording drifts fails here: each first step routes to a hunt in the Demo planner (``run_hunt``
with a hunt of the built-in library, or ``hunt_analyze``'s rare values), and every tool a
promptbook names is a chat tool the catalogue has, including the tools its first step runs.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from app.agents.chat_tools.registry import get_tool
from app.engine import demo_chat

REPO = Path(__file__).resolve().parents[2]
PROMPTS = REPO / "webui" / "src" / "lib" / "hunt-prompts.ts"
LIBRARY = REPO / "backend" / "app" / "hunts" / "library"

_ENTRY = re.compile(
    r"slug:\s*'(?P<slug>[^']+)',\s*title:\s*'(?P<title>[^']+)',\s*steps:\s*\[\s*'(?P<first>[^']+)',"
    r".*?\],\s*tools:\s*\[(?P<tools>[^\]]*)\]",
    re.DOTALL,
)


def _promptbooks() -> list[dict[str, object]]:
    text = PROMPTS.read_text(encoding="utf-8")
    body = text.split("export const HUNT_PROMPTS", 1)[1]
    found = []
    for match in _ENTRY.finditer(body):
        tools = re.findall(r"'([a-z_]+)'", match.group("tools"))
        found.append({"slug": match.group("slug"), "title": match.group("title"),
                      "first": match.group("first"), "tools": tools})
    return found


PROMPTBOOKS = _promptbooks()


def test_the_file_holds_the_six_hunt_promptbooks() -> None:
    assert [p["slug"] for p in PROMPTBOOKS] == [
        "hunt-password-spray", "hunt-new-sign-in-sources", "hunt-web-exploit-upload",
        "hunt-one-source-several-attacks", "hunt-web-tier-scan", "hunt-rare-processes",
    ]


@pytest.mark.parametrize("book", PROMPTBOOKS, ids=[str(p["slug"]) for p in PROMPTBOOKS])
def test_each_first_step_routes_to_a_hunt_in_the_demo_planner(book: dict[str, object]) -> None:
    ask = demo_chat.classify(str(book["first"]))
    assert ask.intent in ("hunt_run", "hunt_rare"), (book["slug"], ask.intent)
    if ask.intent == "hunt_run":
        # A hunt of the built-in library, by its id.
        assert ask.hunt_id and (LIBRARY / f"{ask.hunt_id}.toml").is_file(), ask.hunt_id
    # The tools the first step runs are among the tools the promptbook names, so the library
    # offers it only to a caller who may run them (fail closed).
    assert set(demo_chat._INTENT_TOOLS[ask.intent]) <= set(book["tools"]), book["slug"]


@pytest.mark.parametrize("book", PROMPTBOOKS, ids=[str(p["slug"]) for p in PROMPTBOOKS])
def test_every_tool_a_promptbook_names_is_a_chat_tool(book: dict[str, object]) -> None:
    assert book["tools"], book["slug"]
    for name in book["tools"]:
        assert get_tool(str(name)) is not None, (book["slug"], name)
