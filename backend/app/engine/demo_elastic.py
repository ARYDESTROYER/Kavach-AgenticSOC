"""The Demo Mode Elasticsearch source (Round 18, LOGQ SPEC §9).

The five native Demo sources (``engine/demo_sources.py``) are push simulators: their
events are read from bounded in-memory rings and matched in Python. A real deployment's
main log store is usually Elasticsearch, read through the real
:class:`~app.connectors.elastic.ElasticConnector` (Query DSL, ``_field_caps``, typed
entity clauses). This module gives Demo Mode one such source so a tour exercises that
exact path: the production connector over the in-memory
:class:`~app.es.fake.InMemoryESClient`, never a network.

The documents are ECS-shaped and seeded once, deterministically, from the Demo
storylines, with the roles a real cluster records (critique correction 3): the C2
address is ``destination.ip`` on appsrv02's beacons, the attacker of an inbound scan
is ``source.ip``, a web request carries ``client.ip`` and ``server.ip``, and a DNS
answer that resolved the C2 domain names the address in ``related.ip`` only. Every
value is synthetic (RFC 5737 documentation ranges outside the Demo org) and untrusted
log data like any other (#9). The source is read only: nothing polls it into cases, it
never enters ``Preferences.sources`` and it lives on the throwaway Demo stack.

Round 19 (EVT SPEC 6, D25, D34): the events corpus of ``engine/demo_event_logs.py`` (about
5,000 documents over the 14 days before the Demo starts) follows the Round 18 documents;
every document that carries a rule, the 37 Round 18 detections included (ids and content
unchanged), sits in a ``logs-demo-ecs-alerts-*`` index, and two feeds (Detections on the
alerts indices, ECS event logs on the rest) give every row its role. ``@timestamp`` is
pinned as a ``date`` on every index, as a real mapping types it.
"""

from __future__ import annotations

import random
from datetime import datetime, timezone
from typing import Any

from ..connectors.elastic import ElasticConnector
from ..es.fake import InMemoryESClient
from ..utils import now_utc, to_millis
from . import demo_generator as gen
from .demo_event_logs import ALERTS_INDEX_PREFIX, add_event_logs

#: The public id, name and data view of the Demo Elasticsearch source.
DEMO_ELASTIC_SOURCE_ID = "demo-elastic"
DEMO_ELASTIC_NAME = "Elasticsearch (ECS logs)"
DEMO_ELASTIC_INDEX_PREFIX = "logs-demo-ecs-"
DEMO_ELASTIC_DATA_VIEW = f"{DEMO_ELASTIC_INDEX_PREFIX}*"
DEMO_ELASTIC_PROTOCOL = "Elasticsearch REST (read-only key)"
DEMO_ELASTIC_FORMAT = "ECS documents (Query DSL, _field_caps)"
#: Round 19 (EVT SPEC 6): the two feeds; the longer alerts pattern wins on the alerts
#: indices, so the detections read ``role: alerts`` and everything else ``events``.
DEMO_ELASTIC_FEEDS: tuple[dict[str, str], ...] = (
    {"id": "ecs-alerts", "pattern": f"{ALERTS_INDEX_PREFIX}*", "role": "alerts", "label": "Detections"},
    {"id": "ecs-logs", "pattern": DEMO_ELASTIC_DATA_VIEW, "role": "events", "label": "ECS event logs"},
)
#: The data view the feeds make (``ElasticConnector._effective_prefs`` joins them).
DEMO_ELASTIC_EFFECTIVE_VIEW = ",".join(f["pattern"] for f in DEMO_ELASTIC_FEEDS)
#: The date fields the in-memory client reports as ``date`` (SRC's R-EVT-1, D34).
DEMO_ELASTIC_DATE_FIELDS = frozenset({"@timestamp", "event.created", "event.ingested"})

# The storyline addresses, as the native Demo sources use them (``demo_sources``).
_TOR_IP = "198.51.100.77"        # the C2 / anonymiser address appsrv02 beacons to
_C2_IP = "203.0.113.77"          # the phishing lure and exfiltration address
_RDP_IP = "198.51.100.42"        # the RDP brute-force source
_SQLI_IP = "192.0.2.90"          # the exploit scanner
_TRAVEL_A, _TRAVEL_B = "203.0.113.190", "198.51.100.190"
_C2_DOMAIN = "updates-win-sync.example"
_DNS_SERVER = "10.20.0.53"
_MAIL_GW = "10.80.0.25"
_SQLMAP_UA = "sqlmap/1.7.2#stable (https://sqlmap.org)"
_BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:115.0) Gecko/20100101 Firefox/115.0"
_RANSOM_HASH = "a1b2c3d4e5f6" + "0" * 52

_HOUR = 3_600_000
_MINUTE = 60_000


def _iso(ts_millis: int) -> str:
    return datetime.fromtimestamp(ts_millis / 1000.0, tz=timezone.utc).isoformat()


def _index_for(ts_millis: int, prefix: str = DEMO_ELASTIC_INDEX_PREFIX) -> str:
    day = datetime.fromtimestamp(ts_millis / 1000.0, tz=timezone.utc)
    return f"{prefix}{day:%Y.%m.%d}"


class _Builder:
    """Collects ECS documents with stable ids, newest stamp tracked."""

    def __init__(self) -> None:
        self.docs: list[tuple[str, str, dict[str, Any]]] = []
        self.newest = 0

    def add(self, ts: int, *, module: str, action: str, outcome: str, severity: float, message: str,
            category: list[str], rule: str | None = None, src: tuple[str, int | None] | None = None,
            dst: tuple[str, int | None] | None = None, host: tuple[str, str] | None = None,
            user: str | None = None, related_ip: list[str] | None = None, extra: dict[str, Any] | None = None,
            index_prefix: str | None = None,
            ) -> None:
        """One document. Round 19: ``index_prefix`` names its daily index; without one a
        document that carries a rule goes to the alerts index and any other to the
        Round 18 prefix."""
        doc: dict[str, Any] = {
            "@timestamp": _iso(ts),
            "event": {"kind": "alert" if rule else "event", "module": module, "category": category,
                      "action": action, "outcome": outcome, "severity": severity},
            "message": message,
        }
        if rule:
            doc["rule"] = {"name": rule}
        ips: list[str] = []
        if src is not None:
            doc["source"] = {"ip": src[0], **({"port": src[1]} if src[1] else {})}
            ips.append(src[0])
        if dst is not None:
            doc["destination"] = {"ip": dst[0], **({"port": dst[1]} if dst[1] else {})}
            ips.append(dst[0])
        if host is not None:
            doc["host"] = {"name": host[0], "hostname": host[0], "ip": [host[1]]}
            ips.append(host[1])
        if user is not None:
            doc["user"] = {"name": user}
        for key, value in (extra or {}).items():
            if isinstance(value, dict) and isinstance(doc.get(key), dict):
                doc[key].update(value)
            else:
                doc[key] = value
        for path in ("client", "server"):
            ip = (doc.get(path) or {}).get("ip") if isinstance(doc.get(path), dict) else None
            if ip:
                ips.append(ip)
        ips.extend(related_ip or [])
        related: dict[str, Any] = {"ip": list(dict.fromkeys(ips))}
        if user:
            related["user"] = [user]
        hosts = [h for h in ((host or (None,))[0], (doc.get("destination") or {}).get("domain"),
                             (doc.get("dns") or {}).get("question", {}).get("name")) if h]
        if hosts:
            related["hosts"] = list(dict.fromkeys(hosts))
        doc["related"] = related
        prefix = index_prefix or (ALERTS_INDEX_PREFIX if rule else DEMO_ELASTIC_INDEX_PREFIX)
        self.docs.append((_index_for(ts, prefix), f"demo-es-{len(self.docs) + 1:04d}", doc))
        self.newest = max(self.newest, ts)


def _seed_documents(seed: int, now_millis: int) -> _Builder:
    """The Demo Elasticsearch documents: the storylines with their ECS roles, a week of
    routine traffic and, since Round 19, the events corpus (``demo_event_logs``).
    Deterministic for ``seed`` and ``now_millis``."""
    org = gen.build_org(seed)
    rng = random.Random(f"{seed}:demo-elastic")

    def host(name: str) -> tuple[str, str]:
        found = org.host_named(name) or org.hosts[0]
        return found.name, found.ip

    b = _Builder()
    appsrv, jump, portal, api, vpn, gw = (host(n) for n in (
        "appsrv02", "jumpbox01", "web-portal", "web-api", "vpn01", "bureau-gw"))
    laptop = host("LP-LT-AKULK")

    # Ransomware: a DNS answer, six beacons OUT to the C2 address, then encryption.
    start = now_millis - 26 * _HOUR
    b.add(start - _MINUTE, module="dns", action="dns_query", outcome="success", severity=20.0,
          category=["network"], src=(appsrv[1], 53_211), dst=(_DNS_SERVER, 53), host=appsrv,
          message=f"DNS query for {_C2_DOMAIN} answered", related_ip=[_TOR_IP],
          extra={"dns": {"question": {"name": _C2_DOMAIN, "type": "A"}, "resolved_ip": [_TOR_IP]},
                 "network": {"protocol": "dns", "transport": "udp", "direction": "outbound"}})
    for i in range(6):
        b.add(start + i * 30_000, module="network_traffic", action="connection_attempted", outcome="success",
              severity=70.0, category=["network"], rule="C2 beacon (regular interval)",
              src=(appsrv[1], 49_700 + i), dst=(_TOR_IP, 443), host=appsrv, user="svc_bureau",
              message=f"Beacon {i + 1} from {appsrv[0]} to {_TOR_IP}:443 ({_C2_DOMAIN})",
              extra={"destination": {"domain": _C2_DOMAIN, "geo": {"country_iso_code": "NL"}},
                     "network": {"protocol": "tls", "transport": "tcp", "direction": "outbound",
                                 "bytes": 1_412 + 8 * i},
                     "process": {"name": "rundll32.exe", "parent": {"name": "services.exe"}}})
    b.add(start + 4 * _MINUTE, module="endpoint", action="modification", outcome="success", severity=92.0,
          category=["file"], rule="Mass file modification (ransomware encryption)", host=appsrv,
          user="svc_bureau", message=f"4,210 files modified on {appsrv[0]} (.locked extension)",
          extra={"file": {"hash": {"sha256": _RANSOM_HASH}, "extension": "locked"},
                 "process": {"name": "rundll32.exe", "parent": {"name": "services.exe"}}})
    # The same address probing the perimeter INBOUND (source), and a web request from it.
    for i, port in enumerate((22, 3389, 445)):
        b.add(start - 3 * _HOUR + i * 40_000, module="firewall", action="deny", outcome="failure", severity=35.0,
              category=["network"], rule="Inbound connection blocked", src=(_TOR_IP, 51_000 + i),
              dst=(portal[1], port), message=f"Inbound {port}/tcp from {_TOR_IP} to {portal[0]} blocked",
              extra={"source": {"geo": {"country_iso_code": "NL"}},
                     "network": {"transport": "tcp", "direction": "inbound"}})
    for i, path in enumerate(("/login", "/wp-admin/")):
        b.add(start - 2 * _HOUR + i * _MINUTE, module="nginx", action="request", outcome="failure",
              severity=25.0, category=["web"], src=(_TOR_IP, 52_100 + i), dst=(portal[1], 443), host=portal,
              message=f"GET {path} 404 from {_TOR_IP}",
              extra={"client": {"ip": _TOR_IP}, "server": {"ip": portal[1]},
                     "url": {"path": path, "domain": "portal.lumenpay.example"},
                     "http": {"request": {"method": "GET"}, "response": {"status_code": 404}},
                     "user_agent": {"original": _BROWSER_UA}})

    # Phishing: the lure, a sign-in from the C2 address, then exfiltration TO it.
    start = now_millis - 74 * _HOUR
    b.add(start, module="email", action="delivered", outcome="success", severity=72.0, category=["email"],
          rule="Phishing email with credential-harvest link", src=(_C2_IP, 25), dst=(_MAIL_GW, 25),
          user="pnair", message="Phishing lure delivered to pnair",
          extra={"email": {"subject": "Action required: verify your loan portal account"}})
    b.add(start + 9 * _MINUTE, module="nginx", action="login", outcome="success", severity=78.0,
          category=["authentication", "web"], rule="Suspicious borrower-portal sign-in after lure click",
          src=(_C2_IP, 50_412), dst=(portal[1], 443), host=portal, user="pnair",
          message=f"Sign-in for pnair from {_C2_IP}",
          extra={"client": {"ip": _C2_IP}, "server": {"ip": portal[1]},
                 "url": {"path": "/signin", "domain": "portal.lumenpay.example"}, "user_agent": {"original": _BROWSER_UA}})
    b.add(start + 63 * _MINUTE, module="network_traffic", action="upload", outcome="success", severity=88.0,
          category=["network"], rule="Bulk borrower PII staged for exfiltration", src=(api[1], 51_822),
          dst=(_C2_IP, 443), host=api, user="pnair",
          message=f"3.1 GB sent from {api[0]} to {_C2_DOMAIN}",
          extra={"destination": {"domain": _C2_DOMAIN}, "network": {"direction": "outbound", "bytes": 3_100_000_000}})

    # RDP brute force on the jump host, then one success.
    start = now_millis - 50 * _HOUR
    for i in range(14):
        b.add(start + i * 4_000, module="system", action="logon-failed", outcome="failure", severity=55.0 + i,
              category=["authentication"], rule="RDP brute-force attempt", src=(_RDP_IP, 61_000 + i),
              dst=(jump[1], 3389), host=jump, user=f"admin{i % 3}",
              message=f"RDP sign-in failed for admin{i % 3} on {jump[0]} from {_RDP_IP}")
    b.add(start + _MINUTE, module="system", action="logged-in", outcome="success", severity=84.0,
          category=["authentication"], rule="RDP brute-force succeeded", src=(_RDP_IP, 61_020),
          dst=(jump[1], 3389), host=jump, user="admin0", message=f"RDP sign-in succeeded on {jump[0]}")

    # SQL injection against the loan API, then a web shell.
    start = now_millis - 98 * _HOUR
    for i in range(6):
        b.add(start + i * 7_000, module="nginx", action="request", outcome="failure", severity=68.0 + i,
              category=["web"], rule="SQL injection (OWASP CRS 942xxx)", src=(_SQLI_IP, 40_100 + i),
              dst=(api[1], 443), host=api, message=f"SQLi probe {i + 1} on {api[0]}/v2/applications",
              extra={"client": {"ip": _SQLI_IP}, "server": {"ip": api[1]},
                     "url": {"path": "/v2/applications", "domain": "api.lumenpay.example"},
                     "user_agent": {"original": _SQLMAP_UA}})
    b.add(start + 70_000, module="endpoint", action="creation", outcome="success", severity=86.0, category=["file"],
          rule="Webshell uploaded via KYC document endpoint", host=api, user="svc_bureau",
          message=f"Web shell written on {api[0]}",
          extra={"file": {"path": "/srv/kyc/uploads/thumb.php"}, "process": {"name": "php-fpm"}})

    # Impossible travel through the VPN.
    start = now_millis - 20 * _HOUR
    for offset, addr, country in ((0, _TRAVEL_A, "IN"), (18 * _MINUTE, _TRAVEL_B, "NL")):
        b.add(start + offset, module="vpn", action="logged-in", outcome="success", severity=40.0 if not offset else 74.0,
              category=["authentication"], rule=None if not offset else "Impossible travel sign-in",
              src=(addr, 53_000), dst=(vpn[1], 443), host=vpn, user="rmenon",
              message=f"VPN sign-in for rmenon from {addr} ({country})",
              extra={"source": {"geo": {"country_iso_code": country}}})

    # Insider staging from a finance laptop to the bureau gateway.
    start = now_millis - 122 * _HOUR
    b.add(start, module="file_share", action="access", outcome="success", severity=48.0, category=["file"],
          rule="After-hours bulk borrower-record access", src=(laptop[1], 55_010), dst=(gw[1], 445), host=gw,
          user="akulkarni", message=f"akulkarni read 900 borrower records on {gw[0]}")

    # A week of routine traffic: web requests, sign-ins, DNS and process starts.
    employees = [e.user for e in org.employees[:12]]
    hosts = [h for h in org.hosts if h.kind in ("workstation", "server")][:24]
    for n in range(160):
        ts = now_millis - rng.randrange(7 * 24 * 60) * _MINUTE - rng.randrange(60_000)
        h = hosts[rng.randrange(len(hosts))]
        who = employees[rng.randrange(len(employees))]
        kind = n % 4
        if kind == 0:
            b.add(ts, module="nginx", action="request", outcome="success", severity=15.0, category=["web"],
                  src=(h.ip, 40_000 + n), dst=(portal[1], 443), host=portal, user=who,
                  message=f"GET /dashboard 200 for {who}",
                  extra={"client": {"ip": h.ip}, "server": {"ip": portal[1]},
                         "url": {"path": "/dashboard", "domain": "portal.lumenpay.example"},
                         "user_agent": {"original": _BROWSER_UA}})
        elif kind == 1:
            b.add(ts, module="system", action="logged-in", outcome="success", severity=15.0,
                  category=["authentication"], src=(h.ip, None), host=(h.name, h.ip), user=who,
                  message=f"{who} signed in on {h.name}")
        elif kind == 2:
            name = ("login.microsoftonline.com", "updates.lumenpay.example", "cdn.lumenpay.example")[n % 3]
            b.add(ts, module="dns", action="dns_query", outcome="success", severity=10.0, category=["network"],
                  src=(h.ip, 53_000 + n), dst=(_DNS_SERVER, 53), host=(h.name, h.ip),
                  message=f"DNS query for {name} answered",
                  extra={"dns": {"question": {"name": name, "type": "A"}}})
        else:
            proc = ("chrome.exe", "outlook.exe", "teams.exe", "python3")[n % 4]
            b.add(ts, module="endpoint", action="start", outcome="success", severity=12.0, category=["process"],
                  host=(h.name, h.ip), user=who, message=f"{proc} started by {who} on {h.name}",
                  extra={"process": {"name": proc, "parent": {"name": "explorer.exe"}}})
    # Round 19 (EVT SPEC 6): the events corpus, after the Round 18 documents (whose ids
    # and content stay as they were).
    add_event_logs(b, seed, now_millis)
    return b


class DemoElasticSource:
    """The Demo Elasticsearch source: the real connector over the in-memory client."""

    source_id = DEMO_ELASTIC_SOURCE_ID
    display_name = DEMO_ELASTIC_NAME

    def __init__(self, seed: int = 1337, *, now_millis: int | None = None) -> None:
        self._now = int(now_millis if now_millis is not None else to_millis(now_utc()))
        self.client = InMemoryESClient()
        built = _seed_documents(int(seed), self._now)
        indices: set[str] = set()
        for index, doc_id, doc in built.docs:
            self.client.add_log(index, doc, doc_id=doc_id)
            indices.add(index)
        # Round 19 (EVT SPEC 6, D34): ``@timestamp`` is a ``date`` on every index (the
        # in-memory client would infer ``keyword`` from the text), and the date fields
        # SRC's client reads as dates.
        for index in sorted(indices):
            self.client.set_log_field_types(index, {"@timestamp": "date"})
        self.client.log_date_fields = set(DEMO_ELASTIC_DATE_FIELDS)
        self.events_total = len(built.docs)
        self.alerts_total = sum(1 for index, _id, _doc in built.docs if index.startswith(ALERTS_INDEX_PREFIX))
        self.last_event_millis = built.newest
        self._stamps = sorted(int(to_millis(datetime.fromisoformat(doc["@timestamp"])))
                              for _i, _d, doc in built.docs)
        self.connector = ElasticConnector(
            self.client,
            config={"display_name": DEMO_ELASTIC_NAME, "data_view_pattern": DEMO_ELASTIC_DATA_VIEW,
                    "time_field": "@timestamp", "index_patterns": [dict(f) for f in DEMO_ELASTIC_FEEDS]},
            connector_id=DEMO_ELASTIC_SOURCE_ID,
        )
        # Round 21 (FIX-D6): the Demo's one seeding poll read starts no held-back count.
        self.connector.count_held_back = False

    def note_added(self, docs: list[tuple[str, str, dict[str, Any]]], newest: int) -> None:
        """Count documents added after construction (Round 20: the cross-source storyline,
        ``demo_event_logs.add_cross_source_storyline``) in the totals and the stamps."""
        import bisect

        self.events_total += len(docs)
        self.alerts_total += sum(1 for index, _id, _doc in docs if index.startswith(ALERTS_INDEX_PREFIX))
        self.last_event_millis = max(self.last_event_millis, int(newest))
        for _index, _id, doc in docs:
            bisect.insort(self._stamps, int(to_millis(datetime.fromisoformat(doc["@timestamp"]))))

    def count_since(self, millis: int) -> int:
        """How many documents are stamped at or after ``millis`` (Round 19)."""
        import bisect

        return len(self._stamps) - bisect.bisect_left(self._stamps, int(millis))

    def overlay_row(self) -> dict[str, Any]:
        """The source as ``state.demo_sources_overlay()`` lists it."""
        return {
            "id": DEMO_ELASTIC_SOURCE_ID,
            "display_name": DEMO_ELASTIC_NAME,
            "source_type": "elasticsearch",
            "category": "siem",
            "enabled": True,
            "is_primary": False,
            "ingest_mode": "pull",
            "protocol": DEMO_ELASTIC_PROTOCOL,
            "format": DEMO_ELASTIC_FORMAT,
            "can_browse": True,
            "demo": True,
            "config": {"protocol": DEMO_ELASTIC_PROTOCOL, "format": DEMO_ELASTIC_FORMAT,
                       "data_view_pattern": DEMO_ELASTIC_EFFECTIVE_VIEW,
                       "index_patterns": [dict(f) for f in DEMO_ELASTIC_FEEDS]},
            "configured_secrets": [],
        }

    def activity_snapshot(self, *, mode: str = "seeded", **_: Any) -> dict[str, Any]:
        """A health row: a read-only store, searched and never polled. Static like the
        simulators outside live mode, ready in it."""
        return {
            "key": "elastic",
            "source_id": DEMO_ELASTIC_SOURCE_ID,
            "display_name": DEMO_ELASTIC_NAME,
            "source_type": "elasticsearch",
            "category": "siem",
            "ingest_mode": "pull",
            "kind": "pull",
            "protocol": DEMO_ELASTIC_PROTOCOL,
            "wire_format": DEMO_ELASTIC_FORMAT,
            "enabled": True,
            "healthy": True,
            "state": "ready" if mode == "live" else "static",
            "buffer_depth": self.events_total,
            "events_total": self.events_total,
            "alerts_total": self.alerts_total,
            "system_detections_total": 0,
            "last_event_millis": self.last_event_millis,
            "events_per_min": 0.0,
            "silent": False,
            "can_browse": True,
            "last_error": None,
            "demo": True,
        }
