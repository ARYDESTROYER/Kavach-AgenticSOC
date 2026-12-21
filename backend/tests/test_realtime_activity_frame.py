"""Round 19 EVR (4.15, C05): ``case.changed`` frames carry ``activity: true`` only for Event activity,
so a Case Manager view that does not show Event activity never fetches those rows. Ids and enums only."""

from __future__ import annotations

from app.constants import CaseStatus, EntityType, SourceSurface
from app.engine.events_routing import NO_SIGNAL_REASON
from app.models import Case, Entity


def _case(**kw) -> Case:
    base = dict(
        case_id="fwd", cluster_signature="sig", source_surface=SourceSurface.AUTOMATED_SCAN,
        entity=Entity(type=EntityType.IP, value="198.51.100.61"), status=CaseStatus.OPEN,
        origin_role="event", awaiting_reason=NO_SIGNAL_REASON,
    )
    base.update(kw)
    return Case(**base)


def test_case_changed_frames_carry_activity_only_for_event_activity() -> None:
    from app.realtime import publish_case_changed

    class _Bus:
        def __init__(self) -> None:
            self.frames: list[dict] = []

        def publish(self, topic, event, payload):
            self.frames.append(payload)
            return "1"

    bus = _Bus()
    publish_case_changed(_case(), bus=bus)
    publish_case_changed(_case(assignee="alice"), bus=bus)
    publish_case_changed(_case(origin_role=None), bus=bus)
    assert bus.frames[0]["activity"] is True
    assert "activity" not in bus.frames[1] and "activity" not in bus.frames[2]
    assert set(bus.frames[0]) == {"case_id", "status", "updated_at", "created", "activity"}
