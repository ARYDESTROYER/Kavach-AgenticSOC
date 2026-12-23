"""What's new: the newest release-notes update id this backend build ships (Round 16 D7).

The Console shows a short What's new welcome once per newest release-notes update. The
per-person marker is ``UserPrefs.misc.whats_new_seen`` (``models.WHATS_NEW_SEEN_PREF_KEY``),
written by the Console through ``PUT /api/prefs/user``, which audits it.

An account created after an update must not be welcomed to changes that predate it, so
every path that creates an account (``POST /api/users``, the create branch of single
sign-on provisioning and ``POST /api/setup/account``) stamps the marker with the newest
update id bundled with this build, through :func:`stamp_new_account`. So does the
startup seed of the built-in admin (``AppState.seed_users``), but only on an installation
whose setup is already complete: before setup completes (a fresh installation, or the
local demo) that account keeps the welcome. The id comes from
``whats_new_latest.json``, which ``scripts/build_release_notes.py`` writes from
``docs/releases/notes/`` and checks with ``--check``; the wheel and the image ship it.

Everything here fails open: a missing or malformed file reads as "no id", and a failed
stamp is logged and never fails the account create (the ``user.created`` audit row
already records the create, so the stamp writes no row of its own). The marker lives in
the real personal preferences, never a Demo store. With sign-in off every caller shares
the ``default`` bucket, so the welcome is once per installation.

Round 21 (TOUR-D3, D5): the same stamp also writes the one-time guided tour offer,
``UserPrefs.misc.tours_offer`` (``models.TOURS_OFFER_PREF_KEY``), as
``models.TOUR_OFFER_NEW_ACCOUNT`` (the Console tour, at most three showings), in the same
patch, whether or not the update id is known. The first completion of first-run setup
(``POST /api/setup/complete``) stamps the caller's bucket through :func:`stamp_tour_offer`
(the shared bucket with sign-in off). Neither stamp writes an audit row: a stamp is not a
choice, and the account create or the setup row already records the event. An existing
account is never stamped, so it is never offered a tour.

No model call, no new store: keys in the existing ``user_prefs`` KV document (#6, #12).
"""

from __future__ import annotations

import functools
import json
import logging
import re
from pathlib import Path
from typing import Any

from .models import (
    DISMISSED_INTRO_ID_PATTERN,
    TOUR_OFFER_NEW_ACCOUNT,
    TOURS_OFFER_PREF_KEY,
    WHATS_NEW_SEEN_PREF_KEY,
)

logger = logging.getLogger(__name__)

#: The generated file, beside this module in ``backend/app``.
LATEST_FILE = Path(__file__).resolve().with_name("whats_new_latest.json")
_UPDATE_ID_RE = re.compile(DISMISSED_INTRO_ID_PATTERN)


@functools.lru_cache(maxsize=1)
def latest_update_id() -> str | None:
    """The newest release-notes update id this build ships, or ``None`` when the file is
    missing, unreadable or holds an id outside the dismissed-intro grammar (fail open)."""
    try:
        data: Any = json.loads(LATEST_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        logger.warning("whats_new: cannot read %s (%s)", LATEST_FILE.name, type(exc).__name__)
        return None
    value = data.get("latest_update_id") if isinstance(data, dict) else None
    if isinstance(value, str) and _UPDATE_ID_RE.fullmatch(value):
        return value
    logger.warning("whats_new: %s holds no valid update id", LATEST_FILE.name)
    return None


async def stamp_new_account(state: Any, username: str | None) -> None:
    """Stamp a just-created account (best effort): What's new seen up to the newest update
    this build ships (when the id is known) and the one-time tour offer, in one patch.

    Never raises: the account already exists and its creation is already audited, so a
    preferences failure only means the person sees one welcome they did not need, or is
    not offered the tour."""
    if not username:
        return
    misc: dict[str, Any] = {TOURS_OFFER_PREF_KEY: TOUR_OFFER_NEW_ACCOUNT}
    latest = latest_update_id()
    if latest:
        misc[WHATS_NEW_SEEN_PREF_KEY] = latest
    try:
        await state.user_prefs.patch(username, misc=misc)
    except Exception as exc:  # noqa: BLE001 (best effort; the create stands)
        logger.warning("whats_new: could not stamp a new account (%s)", type(exc).__name__)


async def stamp_tour_offer(state: Any, bucket: str | None) -> None:
    """Stamp the one-time tour offer on ``bucket`` (``None`` is the shared bucket with
    sign-in off), best effort. Called when first-run setup completes for the first time.
    Never raises: the setup completion stands either way."""
    try:
        await state.user_prefs.patch(bucket, misc={TOURS_OFFER_PREF_KEY: TOUR_OFFER_NEW_ACCOUNT})
    except Exception as exc:  # noqa: BLE001 (best effort; the completion stands)
        logger.warning("whats_new: could not stamp the tour offer (%s)", type(exc).__name__)
