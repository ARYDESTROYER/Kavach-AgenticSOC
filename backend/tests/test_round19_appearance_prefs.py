"""Round 19 (UIF, D24): the Appearance keys in ``UserPrefs.misc``.

``table_density`` (``default`` or ``compact``) and ``time_zone`` (``local`` or ``utc``)
are presentation choices stored per user. A stored value the Console does not know is
removed on load, never rejected, so the default applies and the rest of the bucket loads.
"""

from __future__ import annotations

import pytest

from app.models import (
    TABLE_DENSITY_CHOICES,
    TABLE_DENSITY_PREF_KEY,
    TIME_ZONE_CHOICES,
    TIME_ZONE_PREF_KEY,
    UserPrefs,
)


def test_keys_and_choices() -> None:
    assert TABLE_DENSITY_PREF_KEY == "table_density"
    assert TIME_ZONE_PREF_KEY == "time_zone"
    assert TABLE_DENSITY_CHOICES == ("default", "compact")
    assert TIME_ZONE_CHOICES == ("local", "utc")


def test_absent_reads_as_the_default() -> None:
    prefs = UserPrefs()
    assert prefs.table_density == "default"
    assert prefs.time_zone == "local"


def test_valid_values_are_kept_and_normalised() -> None:
    prefs = UserPrefs(misc={"table_density": "compact", "time_zone": "utc"})
    assert prefs.misc == {"table_density": "compact", "time_zone": "utc"}
    assert prefs.table_density == "compact" and prefs.time_zone == "utc"
    spaced = UserPrefs(misc={"table_density": " Compact ", "time_zone": "UTC"})
    assert spaced.misc == {"table_density": "compact", "time_zone": "utc"}


@pytest.mark.parametrize(
    "bad",
    [
        {"table_density": "tiny"},
        {"table_density": 3},
        {"table_density": None},
        {"time_zone": "Europe/London"},
        {"time_zone": True},
        {"time_zone": ["utc"]},
    ],
)
def test_unknown_values_are_removed_never_rejected(bad: dict[str, object]) -> None:
    prefs = UserPrefs(misc={**bad, "whats_new_auto": False, "chat_width": "wide"})
    assert prefs.misc == {"whats_new_auto": False, "chat_width": "wide"}
    assert prefs.table_density == "default"
    assert prefs.time_zone == "local"


def test_a_bad_value_never_fails_the_bucket() -> None:
    prefs = UserPrefs.model_validate(
        {"theme_mode": "dark", "misc": {"table_density": {"x": 1}, "time_zone": "mars"}}
    )
    assert prefs.theme_mode == "dark"
    assert prefs.misc == {}


def test_other_misc_keys_pass_through_untouched() -> None:
    prefs = UserPrefs(misc={"density": "compact", "transparency": "reduced"})
    assert prefs.misc == {"density": "compact", "transparency": "reduced"}
