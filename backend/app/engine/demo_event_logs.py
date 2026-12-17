"""The Demo events corpus (Round 19 EVT SPEC 6, D25).

About 5,000 ECS documents over the 14 days before the Demo starts, added to the Demo
Elasticsearch source (``engine/demo_elastic.py``) after the Round 18 documents: routine
traffic by five-minute slot, and five storylines an analyst finds only by searching
(a password spray, DNS tunnelling, an Administrators change, a rare outbound port and a
scan of the web tier). Deterministic for ``(seed, now_millis)``, static, read only and
never polled into cases.

The estate is self-contained so no Round 18 value gains an event: workstations
``ws-0101`` to ``ws-0160`` (``10.40.1.1`` to ``10.40.1.60``), six servers in ``10.41.0.0/24``,
40 ``first.last`` users of ``corp.example``. No address is in ``198.51.100.0/24``, and the
routine traffic uses none of the storylines' outside addresses (``192.0.2.150``,
``192.0.2.200``, ``203.0.113.45``), so each storyline query counts only its own events.
Every value is synthetic and untrusted log data like any other (#9).
"""

from __future__ import annotations

import random
from datetime import UTC, datetime
from typing import Any

#: Routine traffic and storyline events, and the detections (``event.kind: alert``).
EVENTS_INDEX_PREFIX = "logs-demo-ecs-events-"
ALERTS_INDEX_PREFIX = "logs-demo-ecs-alerts-"

DAY_MS = 86_400_000
SLOT_MS = 300_000
SPAN_DAYS = 14

DOMAIN = "corp.example"
USERS: tuple[str, ...] = (
    "a.shah", "j.okafor", "m.ito", "r.alvarez", "l.becker", "s.nakamura", "t.oduya", "k.larsen",
    "p.moreau", "d.costa", "e.novak", "h.kim", "i.fischer", "n.haddad", "o.lindqvist", "v.rossi",
    "b.mensah", "c.dubois", "f.tanaka", "g.silva", "y.cohen", "w.nowak", "z.petrov", "q.adeyemi",
    "u.kowalski", "x.martin", "ab.reyes", "cd.ahmed", "ef.jensen", "gh.ivanova", "ij.murphy",
    "kl.yilmaz", "mn.santos", "op.wright", "qr.chen", "st.garcia", "uv.kaur", "wx.obrien",
    "yz.hughes", "aa.patel",
)
SERVERS: dict[str, str] = {
    "srv-vpn02": "10.41.0.10", "srv-dc03": "10.41.0.20", "srv-mail02": "10.41.0.25",
    "srv-web03": "10.41.0.30", "srv-file02": "10.41.0.40", "srv-dns02": "10.41.0.53",
}
#: The storylines' outside addresses (routine traffic never uses them).
SPRAY_IP = "192.0.2.150"
SCAN_IP = "192.0.2.200"
RARE_PORT_IP = "203.0.113.45"
RARE_PORT = 4444
TUNNEL_DOMAIN = "cdn-telemetry-sync.example"

_WORKSTATIONS: tuple[tuple[str, str], ...] = tuple((f"ws-01{n:02d}", f"10.40.1.{n}") for n in range(1, 61))
#: A workstation's usual user; the storylines pin two of them.
_OWNER_OVERRIDES = {"ws-0142": "m.ito", "ws-0117": "k.larsen"}

#: Routine outside destinations (TEST-NET ranges, none of the storylines' addresses).
_OUTSIDE = tuple(f"203.0.113.{n}" for n in range(100, 121)) + tuple(f"192.0.2.{n}" for n in range(10, 31))
_INTERNAL_DOMAINS = ("intranet.corp.example", "mail.corp.example", "files.corp.example",
                     "time.corp.example", "pkg.corp.example", "auth.idp.example", "cdn.static.example")
_WEB_PATHS = ("/", "/home", "/hr/leave", "/it/tickets", "/finance/reports", "/news", "/search", "/profile")
_PROCESSES = (
    ("chrome.exe", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"),
    ("outlook.exe", "C:\\Program Files\\Microsoft Office\\root\\Office16\\OUTLOOK.EXE"),
    ("teams.exe", None),
    ("excel.exe", None),
    ("notepad.exe", "C:\\Windows\\System32\\notepad.exe"),
    ("svchost.exe", "C:\\Windows\\System32\\svchost.exe"),
    ("cmd.exe", "C:\\Windows\\System32\\cmd.exe"),
    ("powershell.exe", "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"),
)
_FILES = (("budget-2027.xlsx", "xlsx"), ("minutes.docx", "docx"), ("roster.csv", "csv"),
          ("handbook.pdf", "pdf"), ("diagram.vsdx", "vsdx"), ("notes.txt", "txt"))
_DEPARTMENTS = ("finance", "hr", "it", "legal", "sales")
#: ``(kind, weight)``: the routine mix in percent.
_MIX = (("signin_ok", 22), ("signin_fail", 3), ("dns", 30), ("web", 18), ("process", 15), ("file", 7),
        ("fw_allow", 4), ("fw_deny", 1))
_DENY_PORTS = (23, 135, 139, 445, 1433, 3389, 5900, 8080)


def _owner(host: str) -> str:
    if host in _OWNER_OVERRIDES:
        return _OWNER_OVERRIDES[host]
    return USERS[(int(host[-2:]) - 1) % len(USERS)]


def _day_start(ms: int) -> int:
    return ms - ms % DAY_MS


class _Corpus:
    """Adds the documents through the Round 18 builder, so ids continue ``demo-es-NNNN``."""

    def __init__(self, builder: Any, rng: random.Random) -> None:
        self.b = builder
        self.rng = rng

    def event(self, ts: int, *, rule: str | None = None, **kwargs: Any) -> None:
        self.b.add(ts, rule=rule,
                   index_prefix=ALERTS_INDEX_PREFIX if rule else EVENTS_INDEX_PREFIX, **kwargs)

    # ----- routine traffic -----
    def routine(self, ts: int, kind: str) -> None:
        rng = self.rng
        name, ip = _WORKSTATIONS[rng.randrange(len(_WORKSTATIONS))]
        who = _owner(name)
        user_extra = {"user": {"domain": DOMAIN}}
        info = float(rng.randint(2, 6))
        low = float(rng.randint(10, 18))
        port = rng.randint(49_152, 65_000)
        if kind in ("signin_ok", "signin_fail"):
            ok = kind == "signin_ok"
            self.event(ts, module="windows", action="logged-in" if ok else "logon-failed",
                       outcome="success" if ok else "failure", severity=info if ok else low,
                       category=["authentication"], src=(ip, port), dst=(SERVERS["srv-dc03"], 88),
                       host=(name, ip), user=who,
                       message=f"{who} {'signed in' if ok else 'failed to sign in'} on {name}",
                       extra={**user_extra, "event": {"dataset": "windows.security", "type": ["start"],
                                                      "code": "4624" if ok else "4625"},
                              "host": {"os": {"family": "windows"}}})
        elif kind == "dns":
            qname = _INTERNAL_DOMAINS[rng.randrange(len(_INTERNAL_DOMAINS))]
            qtype = "AAAA" if rng.random() < 0.2 else "A"
            self.event(ts, module="dns", action="dns_query", outcome="success", severity=info,
                       category=["network"], src=(ip, port), dst=(SERVERS["srv-dns02"], 53), host=(name, ip),
                       message=f"DNS {qtype} query for {qname} answered",
                       extra={"event": {"dataset": "dns.log", "type": ["protocol"], "code": "dns-query"},
                              "dns": {"question": {"name": qname, "type": qtype}},
                              "network": {"transport": "udp", "protocol": "dns", "direction": "internal",
                                          "bytes": rng.randint(60, 240)}})
        elif kind == "web":
            path = _WEB_PATHS[rng.randrange(len(_WEB_PATHS))]
            method = "POST" if rng.random() < 0.15 else "GET"
            status = 304 if rng.random() < 0.1 else 200
            self.event(ts, module="nginx", action="request", outcome="success", severity=info,
                       category=["web"], src=(ip, port), dst=(SERVERS["srv-web03"], 443),
                       host=("srv-web03", SERVERS["srv-web03"]), user=who,
                       message=f"{method} {path} {status} for {who}",
                       extra={**user_extra, "event": {"dataset": "nginx.access", "type": ["access"],
                                                      "code": "http-request"},
                              "url": {"domain": "intranet.corp.example", "path": path},
                              "http": {"request": {"method": method}, "response": {"status_code": status}},
                              "network": {"transport": "tcp", "protocol": "https", "direction": "internal",
                                          "bytes": rng.randint(800, 64_000)}})
        elif kind == "process":
            proc, exe = _PROCESSES[rng.randrange(len(_PROCESSES))]
            process: dict[str, Any] = {"name": proc, "pid": rng.randint(1_000, 32_000),
                                       "parent": {"name": "explorer.exe"}}
            if exe:
                process["executable"] = exe
            self.event(ts, module="endpoint", action="start", outcome="success", severity=info,
                       category=["process"], host=(name, ip), user=who,
                       message=f"{proc} started by {who} on {name}",
                       extra={**user_extra, "event": {"dataset": "endpoint.process", "type": ["start"],
                                                      "code": "4688"},
                              "process": process, "host": {"os": {"family": "windows"}}})
        elif kind == "file":
            fname, ext = _FILES[rng.randrange(len(_FILES))]
            dept = _DEPARTMENTS[rng.randrange(len(_DEPARTMENTS))]
            self.event(ts, module="endpoint", action="access", outcome="success", severity=info,
                       category=["file"], src=(ip, None), host=("srv-file02", SERVERS["srv-file02"]), user=who,
                       message=f"{who} opened {fname} on srv-file02",
                       extra={**user_extra, "event": {"dataset": "endpoint.file", "type": ["access"],
                                                      "code": "4663"},
                              "file": {"path": f"D:\\shares\\{dept}\\{fname}", "name": fname, "extension": ext}})
        else:
            allow = kind == "fw_allow"
            outside = _OUTSIDE[rng.randrange(len(_OUTSIDE))]
            dport = 443 if allow else _DENY_PORTS[rng.randrange(len(_DENY_PORTS))]
            self.event(ts, module="firewall", action="allow" if allow else "deny",
                       outcome="success" if allow else "failure", severity=info if allow else low,
                       category=["network"], src=(ip, port), dst=(outside, dport),
                       message=f"{'Allowed' if allow else 'Denied'} {ip} to {outside}:{dport}",
                       extra={"event": {"dataset": "firewall.log",
                                        "type": ["allowed" if allow else "denied", "connection"],
                                        "code": "5156" if allow else "5157"},
                              "network": {"transport": "tcp", "direction": "outbound",
                                          "bytes": rng.randint(200, 9_000)}})

    def baseline(self, now_millis: int) -> int:
        """Routine traffic by five-minute slot over 14 days; every slot that ends in the
        last 24 hours holds at least one event; nothing is stamped at or after now."""
        rng = self.rng
        weights = [w for _k, w in _MIX]
        kinds = [k for k, _w in _MIX]
        first = (now_millis - SPAN_DAYS * DAY_MS) // SLOT_MS * SLOT_MS
        recent_from = now_millis - DAY_MS
        added = 0
        slot = first
        while slot < now_millis:
            end = slot + SLOT_MS
            day = datetime.fromtimestamp(slot / 1000.0, tz=UTC)
            business = day.weekday() < 5 and 8 <= day.hour < 18
            count = rng.choice((2, 3)) if business else (1 if rng.random() < 0.4 else 0)
            if count == 0 and recent_from < end <= now_millis:
                count = 1
            span = min(end, now_millis) - slot
            for _ in range(count):
                if span <= 0:
                    break
                ts = slot + rng.randrange(span)
                self.routine(ts, rng.choices(kinds, weights)[0])
                added += 1
            slot = end
        return added

    # ----- storylines -----
    def password_spray(self, now_millis: int) -> None:
        rng = self.rng
        start = _day_start(now_millis - 3 * DAY_MS) + (2 * 60 + 10) * 60_000
        vpn = ("srv-vpn02", SERVERS["srv-vpn02"])
        targets = list(USERS[:30])
        for i in range(180):
            who = targets[i % 30]
            ts = start + i * (20 * 60_000) // 180 + rng.randrange(3_000)
            self.event(ts, module="vpn", action="logon-failed", outcome="failure",
                       severity=float(rng.randint(10, 18)), category=["authentication"],
                       src=(SPRAY_IP, rng.randint(40_000, 60_000)), dst=(vpn[1], 443), host=vpn, user=who,
                       message=f"VPN sign-in failed for {who} from {SPRAY_IP}",
                       extra={"user": {"domain": DOMAIN},
                              "event": {"dataset": "vpn.auth", "type": ["start"], "code": "vpn-auth-fail"},
                              "network": {"transport": "tcp", "protocol": "https", "direction": "inbound"}})
        self.event(start + 21 * 60_000, module="vpn", action="logged-in", outcome="success", severity=30.0,
                   category=["authentication"], src=(SPRAY_IP, 51_515), dst=(vpn[1], 443), host=vpn,
                   user="j.okafor", message=f"VPN sign-in for j.okafor from {SPRAY_IP}",
                   extra={"user": {"domain": DOMAIN},
                          "event": {"dataset": "vpn.auth", "type": ["start"], "code": "vpn-auth-ok"},
                          "network": {"transport": "tcp", "protocol": "https", "direction": "inbound"}})
        self.event(start + 20 * 60_000, rule="Password spray against the VPN", module="vpn", action="detection",
                   outcome="unknown", severity=70.0, category=["intrusion_detection"],
                   src=(SPRAY_IP, None), dst=(vpn[1], 443), host=vpn,
                   message=f"180 failed VPN sign-ins for 30 users from {SPRAY_IP} in 20 minutes",
                   extra={"event": {"dataset": "detections"}})
        self.event(start + 22 * 60_000, rule="Sign-in after a password spray", module="vpn",
                   action="detection", outcome="success", severity=82.0, category=["intrusion_detection"],
                   src=(SPRAY_IP, None), dst=(vpn[1], 443), host=vpn, user="j.okafor",
                   message=f"j.okafor signed in from {SPRAY_IP} after a password spray",
                   extra={"user": {"domain": DOMAIN}, "event": {"dataset": "detections"}})

    def dns_tunnel(self, now_millis: int) -> None:
        rng = self.rng
        start = _day_start(now_millis - 2 * DAY_MS) + 14 * 3_600_000
        host = ("ws-0142", "10.40.1.42")
        for i in range(360):
            label = "".join(rng.choice("0123456789abcdef") for _ in range(16))
            qname = f"{label}.{TUNNEL_DOMAIN}"
            ts = start + i * 20_000 + rng.randrange(2_000)
            self.event(ts, module="dns", action="dns_query", outcome="success", severity=float(rng.randint(2, 6)),
                       category=["network"], src=(host[1], rng.randint(49_152, 65_000)),
                       dst=(SERVERS["srv-dns02"], 53), host=host, user="m.ito",
                       message=f"DNS TXT query for {qname} answered",
                       extra={"user": {"domain": DOMAIN},
                              "event": {"dataset": "dns.log", "type": ["protocol"], "code": "dns-query"},
                              "dns": {"question": {"name": qname, "type": "TXT"}},
                              "network": {"transport": "udp", "protocol": "dns", "direction": "internal",
                                          "bytes": rng.randint(180, 260)}})
        self.event(start + 2 * 3_600_000, rule="Possible DNS tunnelling", module="dns", action="detection",
                   outcome="unknown", severity=64.0, category=["intrusion_detection"], host=host, user="m.ito",
                   message=f"360 TXT queries for random names under {TUNNEL_DOMAIN} from ws-0142 in 2 hours",
                   extra={"user": {"domain": DOMAIN}, "event": {"dataset": "detections"},
                          "destination": {"domain": TUNNEL_DOMAIN}})

    def admins_changed(self, now_millis: int) -> None:
        start = _day_start(now_millis - 6 * DAY_MS) + (23 * 60 + 40) * 60_000
        dc = ("srv-dc03", SERVERS["srv-dc03"])
        for offset, code, action, message in (
            (0, "4720", "added-user-account", "r.alvarez created the account svc_tmp_7 on srv-dc03"),
            (95_000, "4732", "added-member-to-group",
             "r.alvarez added svc_tmp_7 to Administrators on srv-dc03"),
        ):
            self.event(start + offset, module="windows", action=action, outcome="success", severity=40.0,
                       category=["iam"], host=dc, user="r.alvarez", message=message,
                       extra={"user": {"domain": DOMAIN, "target": {"name": "svc_tmp_7"}},
                              "group": {"name": "Administrators"},
                              "event": {"dataset": "windows.security", "type": ["creation", "change"],
                                        "code": code}, "host": {"os": {"family": "windows"}}})
        self.event(start + 120_000, rule="Administrators group changed", module="windows", action="detection",
                   outcome="unknown", severity=76.0, category=["intrusion_detection"], host=dc, user="r.alvarez",
                   message="svc_tmp_7 was added to Administrators on srv-dc03",
                   extra={"user": {"domain": DOMAIN, "target": {"name": "svc_tmp_7"}},
                          "group": {"name": "Administrators"}, "event": {"dataset": "detections"}})

    def rare_port(self, now_millis: int) -> None:
        rng = self.rng
        start = _day_start(now_millis - 9 * DAY_MS) + (11 * 60 + 30) * 60_000
        host = ("ws-0117", "10.40.1.17")
        exe = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
        for i in range(12):
            self.event(start + i * 600_000 + rng.randrange(5_000), module="endpoint", action="connection",
                       outcome="success", severity=12.0, category=["network", "process"],
                       src=(host[1], rng.randint(49_152, 65_000)), dst=(RARE_PORT_IP, RARE_PORT), host=host,
                       user="k.larsen",
                       message=f"powershell.exe on ws-0117 connected to {RARE_PORT_IP}:{RARE_PORT}",
                       extra={"user": {"domain": DOMAIN},
                              "event": {"dataset": "endpoint.network", "type": ["connection"], "code": "3"},
                              "process": {"name": "powershell.exe", "executable": exe,
                                          "pid": 7_412, "parent": {"name": "cmd.exe"}},
                              "network": {"transport": "tcp", "direction": "outbound",
                                          "bytes": rng.randint(400, 2_000)},
                              "host": {"os": {"family": "windows"}}})

    def web_scan(self, now_millis: int) -> None:
        rng = self.rng
        start = _day_start(now_millis - 5 * DAY_MS) + (9 * 60 + 15) * 60_000
        web = ("srv-web03", SERVERS["srv-web03"])
        ports = sorted(rng.sample([p for p in range(1, 1025) if p not in (80, 443)], 80))
        for i, port in enumerate(ports):
            self.event(start + i * (15 * 60_000) // 80, module="firewall", action="deny", outcome="failure",
                       severity=float(rng.randint(10, 18)), category=["network"],
                       src=(SCAN_IP, rng.randint(40_000, 60_000)), dst=(web[1], port), host=web,
                       message=f"Denied {SCAN_IP} to srv-web03:{port}",
                       extra={"event": {"dataset": "firewall.log", "type": ["denied", "connection"],
                                        "code": "5157"},
                              "network": {"transport": "tcp", "direction": "inbound", "bytes": 60}})
        self.event(start + 15 * 60_000, rule="Port scan against the web tier", module="firewall",
                   action="detection", outcome="unknown", severity=25.0, category=["intrusion_detection"],
                   src=(SCAN_IP, None), dst=(web[1], None), host=web,
                   message=f"{SCAN_IP} probed 80 ports on srv-web03 in 15 minutes",
                   extra={"event": {"dataset": "detections"}})


def add_event_logs(builder: Any, seed: int, now_millis: int) -> int:
    """Add the events corpus to ``builder`` (the Round 18 ``_Builder``), after its
    documents. Returns how many documents were added."""
    before = len(builder.docs)
    corpus = _Corpus(builder, random.Random(f"{int(seed)}:demo-event-logs"))
    corpus.baseline(int(now_millis))
    corpus.password_spray(int(now_millis))
    corpus.dns_tunnel(int(now_millis))
    corpus.admins_changed(int(now_millis))
    corpus.rare_port(int(now_millis))
    corpus.web_scan(int(now_millis))
    return len(builder.docs) - before


# --------------------------------------------------------------------------- #
# Round 20 (ruling LOGS1-R9 (1)): the cross-source storyline
# --------------------------------------------------------------------------- #
#: How many event documents the cross-source storyline adds (the ruling asks for 4 to 8).
CROSS_SOURCE_EVENTS = 6
#: Minutes after the case's last event each document is stamped: inside the 15 minutes the
#: investigator's case window reads past the last event, and newer than the case's own rows.
_CROSS_SOURCE_OFFSETS_MIN = (2, 4, 5, 7, 9, 11)
#: The span after the case's last event the documents may take (the case window's tail).
_CROSS_SOURCE_SPAN_MS = 15 * 60_000


def _last_event(case: Any) -> int:
    stamps = list(getattr(case, "member_event_millis", None) or [])
    return int(max(stamps)) if stamps else int(getattr(case, "first_seen_millis", 0) or 0)


def cross_source_case(cases: Any, *, elastic_source_id: str, before_ms: int | None = None) -> Any | None:
    """The seeded case the cross-source storyline is about: the first by case number that asks a
    person to look (``NEEDS_HUMAN``), keyed on a user or a host that no other seeded case is about,
    and found on a source other than the Demo Elasticsearch source. With ``before_ms``, only a case
    whose documents would all be stamped before it (its last event 15 minutes earlier at least).
    ``None`` when no case fits."""
    counts: dict[tuple[str, str], int] = {}
    listed = [c for c in cases or () if getattr(c, "entity", None) is not None]
    for case in listed:
        key = (str(getattr(case.entity.type, "value", case.entity.type)), str(case.entity.value))
        counts[key] = counts.get(key, 0) + 1
    for case in sorted(listed, key=lambda c: str(getattr(c, "case_number", "") or "")):
        kind = str(getattr(case.entity.type, "value", case.entity.type))
        verdict = str(getattr(getattr(case, "verdict", None), "value", getattr(case, "verdict", "")) or "")
        last = _last_event(case)
        if (kind in ("user", "host") and verdict == "NEEDS_HUMAN" and counts[(kind, str(case.entity.value))] == 1
                and getattr(case, "source_id", None) not in (None, "", elastic_source_id) and last > 0
                and (before_ms is None or last + _CROSS_SOURCE_SPAN_MS <= before_ms)):
            return case
    return None


def add_cross_source_storyline(source: Any, cases: Any) -> str | None:
    """Add :data:`CROSS_SOURCE_EVENTS` event documents to the Demo Elasticsearch source that name
    the entity of :func:`cross_source_case`, stamped in its case window just after its last event,
    after every existing document (each keeps its id, timestamp and order; the new ids continue
    the ``demo-es-NNNN`` sequence). Only a case whose documents all fall more than a day before the
    source's own now is chosen, so they stay out of the day the Event activity cases read
    (``demo_event_activity``) and a later start finds the same documents. An investigation of that case reads them on a source other than
    the case's own, so its evidence can cite one there. Returns the case's id, or ``None`` when no
    case fits. Synthetic, untrusted log data like the rest of the corpus (#9); never polled."""
    from .demo_elastic import DEMO_ELASTIC_SOURCE_ID, _Builder

    now = int(getattr(source, "_now", 0) or 0)
    case = cross_source_case(cases, elastic_source_id=DEMO_ELASTIC_SOURCE_ID,
                             before_ms=(now - DAY_MS) if now else None)
    if case is None:
        return None
    last = _last_event(case)
    kind = str(getattr(case.entity.type, "value", case.entity.type))
    value = str(case.entity.value)
    # A host and addresses no other Demo document holds, so no other query's figures move.
    host = (value if kind == "host" else "fin-app01", "10.42.0.15")
    user = value if kind == "user" else "svc.backup"
    mail = ("10.42.0.25", 443)
    steps = (
        ("windows", "logged-in", "success", ["authentication"], f"{user} signed in on {host[0]}",
         {"event": {"dataset": "windows.security", "type": ["start"], "code": "4624"}}),
        ("endpoint", "start", "success", ["process"], f"powershell.exe started by {user} on {host[0]}",
         {"process": {"name": "powershell.exe", "parent": {"name": "explorer.exe"}}}),
        ("file", "access", "success", ["file"], f"{user} read finance-share/q4-close.xlsx on {host[0]}",
         {"file": {"name": "q4-close.xlsx", "extension": "xlsx"}}),
        ("file", "access", "success", ["file"], f"{user} read finance-share/payroll-export.csv on {host[0]}",
         {"file": {"name": "payroll-export.csv", "extension": "csv"}}),
        ("network", "connection", "success", ["network"], f"{host[0]} connected to {mail[0]}:443 for {user}",
         {"network": {"transport": "tcp", "direction": "internal"}}),
        ("windows", "logged-out", "success", ["authentication"], f"{user} signed out of {host[0]}",
         {"event": {"dataset": "windows.security", "type": ["end"], "code": "4634"}}),
    )
    builder = _Builder()
    for minutes, (module, action, outcome, category, message, extra) in zip(_CROSS_SOURCE_OFFSETS_MIN, steps):
        builder.add(last + minutes * 60_000, module=module, action=action, outcome=outcome, severity=4.0,
                    category=category, host=host, user=user, message=message,
                    src=(host[1], None), dst=mail if module == "network" else None,
                    extra={**extra, "user": {"domain": DOMAIN}}, index_prefix=EVENTS_INDEX_PREFIX)
    start = int(getattr(source, "events_total", 0) or 0)
    for n, (index, _old_id, doc) in enumerate(builder.docs, start=start + 1):
        source.client.add_log(index, doc, doc_id=f"demo-es-{n:04d}")
        source.client.set_log_field_types(index, {"@timestamp": "date"})
    source.note_added(builder.docs, builder.newest)
    return str(case.case_id)


__all__ = [
    "ALERTS_INDEX_PREFIX",
    "CROSS_SOURCE_EVENTS",
    "EVENTS_INDEX_PREFIX",
    "RARE_PORT",
    "RARE_PORT_IP",
    "SCAN_IP",
    "SERVERS",
    "SPRAY_IP",
    "TUNNEL_DOMAIN",
    "USERS",
    "add_cross_source_storyline",
    "add_event_logs",
    "cross_source_case",
]

