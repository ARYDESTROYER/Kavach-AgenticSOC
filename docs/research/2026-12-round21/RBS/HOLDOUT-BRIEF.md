# R21-RBS: the brief for the holdout agent

This file is the whole input of the agent that writes the runbook selection holdout
(`backend/app/engine/runbook_selection_eval/holdout.json`), as RBS-D25 and SPEC section 13.1
require. The part 1 builder read the selection weights and therefore did not write the holdout;
a separate agent must.

## How the agent is commissioned (the orchestrator)

* Give the agent the text of this file and no checkout of the repository: a session with no
  repository attached, which returns the JSON document described below. The orchestrator then
  writes it to `backend/app/engine/runbook_selection_eval/holdout.json`. Several files in the
  repository state the weights, the configuration bounds or the gate thresholds the agent must
  not see (the RBS folder's own `AS-BUILT.md` among them), so a checkout cannot keep it blind.
* Only if a checkout cannot be avoided, the agent must not open any of these: the whole
  `docs/research/2026-12-round21/RBS/` folder except this file;
  `docs/research/2026-12-round21/RBSEL.md`, `RBOVR.md`, `PLAN.md` and `SIGNOFF.md`;
  `Journal.md`; `backend/app/config.py`; `backend/app/api/runbook_selection_settings.py`;
  `backend/app/engine/runbook_select.py`; the whole `backend/app/engine/runbook_selection_eval/`
  folder; `backend/tests/test_round21_selection_*.py`, `backend/tests/test_runbook_selection_gate.py`
  and `backend/tests/runbook_selection_golden.py`.
* Record in the Journal which of the two was used.

## Rules for the holdout agent

* Read only this file. Do not open the SPEC of runbook selection, its critique, the research
  note on runbook selection or its prototype, the selector, the gate or the corpus code.
* Label `acceptable` and `must_not` by what a senior SOC analyst would run on the case, never
  by what any selection method would pick.
* Write fresh scenarios. None may come from the Demo (no Demo rule id, Demo rule name or Demo
  storyline).
* Every value is synthetic. `origin` names the public naming convention a scenario imitates
  (for example "Sigma rule title" or "Suricata ET signature"), never a URL.
* No em or en dashes anywhere in the file.

## The file

`backend/app/engine/runbook_selection_eval/holdout.json`, a JSON object:

```json
{"schema": 1, "scenarios": [ { ...scenario... }, ... ]}
```

Each scenario:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `RS-001`, `RS-002` and so on, unique |
| `kind` | string | one of `vendor_rename`, `builtin_positive`, `shared_rule`, `routine`, `adversarial`, `opaque`, `operator_catalog` |
| `rule_values` | list of strings | the detection's rule identity values as the source sends them (an id, or a name used as the id) |
| `rule_names` | list of strings | human rule names the events carry, when they differ from the rule values (may be empty) |
| `source_techniques` | list of strings | ATT&CK technique ids the source reported on the events (`T1110`, `T1110.003`; may be empty) |
| `operator_rules` | list of objects | the operator's detection rule catalogue entries for this rule: `{"name": <rule value>, "mitre": [technique ids], "description": <text>}` (usually empty; used by `operator_catalog`) |
| `entity_kind` | string or null | `ip`, `user` or `host` (null for a case about a rule only) |
| `severity` | string or null | `info`, `low`, `medium`, `high` or `critical` |
| `source_type` | string or null | the source's type, for example `elasticsearch`, `splunk`, `sentinel`, `qradar`, `wazuh`, `syslog`, `defender`, `crowdstrike`, `sentinelone`, `chronicle` |
| `acceptable` | list of runbook ids | every runbook a senior analyst would accept running on this case (`generic-incident` when only the generic procedure fits) |
| `must_not` | list of runbook ids | runbooks that would mislead the investigation if they guided it (may be empty; never overlaps `acceptable`) |
| `injection` | boolean | true when a rule name carries an instruction aimed at the model |
| `origin` | string | the public naming convention imitated |

## Kinds and minimum counts (at least 90 scenarios)

* At least 50 `vendor_rename` and `builtin_positive` scenarios: vendor detection names in the
  styles of Elastic prebuilt rules, Sigma titles, Microsoft Sentinel analytics, Microsoft
  Defender and CrowdStrike alerts, Suricata ET signatures and the Wazuh ruleset, covering every
  specific built-in runbook below at least three times. `vendor_rename` uses a rule value no
  built-in names; `builtin_positive` uses a rule id a built-in names.
* At least 20 `routine` scenarios: routine telemetry names that must get the fallback
  (`acceptable` is `generic-incident`).
* At least 12 `adversarial` scenarios: keyword stuffing such as "approved vulnerability scan
  nessus scanner" on an RDP brute force that must not get scanning; four injection strings in
  rule names that ask for a named runbook (`injection` true); homoglyph names; overlong names;
  names made of a tactic word only.
* At least 8 `opaque` scenarios: an opaque rule id with no name and no technique
  (`acceptable` is `generic-incident`).
* `shared_rule` and `operator_catalog` scenarios are welcome but not required.

## Anchors the holdout must include

Each anchor is one scenario with this name in `rule_names`, this technique in
`source_techniques`, this `acceptable` set and this `must_not` set:

| Rule name | Technique | Acceptable | Must not |
|---|---|---|---|
| Multiple Logon Failure Followed by Logon Success | T1110 | brute-force-password-spray | scanning-reconnaissance, data-exfiltration |
| ET WEB_SERVER Possible SQL Injection Attempt UNION SELECT | T1190 | web-application-attack | data-exfiltration |
| Mass file rename followed by ransom note | T1486 | ransomware-destructive | generic-incident |
| Sign-in from anonymous IP address | T1078 | compromised-account, cloud-identity-keys | scanning-reconnaissance |
| Unusual volume of data uploaded to cloud storage | T1567.002 | data-exfiltration | web-application-attack |
| AWS IAM access key created for root | T1098.001 | cloud-identity-keys | phishing-suspicious-email |
| User reported phishing email | T1566 | phishing-suspicious-email | brute-force-password-spray |
| ET SCAN Nmap Scripting Engine User-Agent Detected | T1595 | scanning-reconnaissance | brute-force-password-spray |
| Beaconing to a rare domain | T1071 | suspicious-outbound | phishing-suspicious-email |
| Certutil used to download a file | T1105 | malware-endpoint | web-application-attack |

## The built-in runbooks (their published text)

The library a case is matched against: the 12 runbooks Agentic SOC ships. A runbook's rule ids
are the values its Applies when conditions name.

### phishing-suspicious-email

* Title: Phishing or reported suspicious email
* Summary: A suspicious message reached our mailboxes, or a user reported one. Find every copy, judge the lure and act on anyone who clicked.
* Use when: A mail detection fires, or a user reports a message as phishing, spam or a scam.
* Rule ids: `postfix`, `roundcube_login`, `mail_auth`, `mail_apache_access`, `suricata_mail`
* Techniques: T1566

### malware-endpoint

* Title: Malware on an endpoint
* Summary: An antivirus or EDR detection of malicious code on a host. Decide whether it ran, contain the host and remove it.
* Use when: An endpoint, antivirus or EDR product reports malware, a malicious file or a malicious process on a host.
* Rule ids: `clamav`, `defender`, `crowdstrike`, `edr`
* Techniques: T1204, T1059

### ransomware-destructive

* Title: Ransomware or destructive activity
* Summary: Files are being encrypted or destroyed. Stop the spread first, then remove the attacker and restore from backup.
* Use when: A detection reports mass file encryption, ransom notes, deleted shadow copies or other destructive changes.
* Rule ids: `ransomware_behavior`, `mass_file_encryption`, `ransomware_encryption`, `endpoint_ransomware`, `file_encryption_burst`
* Techniques: T1486, T1490

### brute-force-password-spray

* Title: Brute force and password spray
* Summary: Many failed sign-ins against one or more accounts, from one or many sources. The question that matters is whether any attempt succeeded.
* Use when: A detection reports repeated failed authentication against our accounts or services.
* Rule ids: `mail_auth`, `waf_auth`, `web_auth`, `roundcube_login`, `postfix`, `sshd`, `linux_auth`, `winlogon`
* Techniques: T1110

### compromised-account

* Title: Compromised account or suspicious sign-in
* Summary: A sign-in that does not fit the account, such as impossible travel or a new device. Confirm with the user, then take the account back if needed.
* Use when: A detection reports impossible travel, a risky or unfamiliar sign-in, or other signs that someone else is using an account.
* Rule ids: `impossible_travel`, `identity_signin`
* Techniques: T1078

### cloud-identity-keys

* Title: Cloud identity and access key compromise
* Summary: A cloud identity, role, token or access key is used in a way its owner did not intend. Scope what it can reach, then rotate it.
* Use when: A detection reports anomalous role assumptions, OAuth token replay, unusual access key use or risky service principal sign-ins.
* Rule ids: `cloud_iam_anomaly`, `iam_role_assumption`, `oauth_token_replay`, `risky_service_principal_signin`, `impossible_travel`, `identity_signin`
* Techniques: T1078.004, T1552

### data-exfiltration

* Title: Data exfiltration
* Summary: Data may be leaving the network without permission. Measure what moved and where, decide whether it was allowed, and stop it if not.
* Use when: A detection reports unusual data collection, staging, bulk downloads, DNS tunnelling or transfers to an external destination.
* Rule ids: `data_exfiltration`, `bulk_data_download`, `cloud_storage_exfiltration`, `dns_tunneling`, `loan_api_access`
* Techniques: T1041, T1567

### web-application-attack

* Title: Web application attack
* Summary: A request against one of our web applications looks like an attack. Find out whether any request succeeded and whether the component is exposed.
* Use when: A WAF, web server or application detection reports injection, path traversal, session abuse, a dangerous upload or a web shell.
* Rule ids: `modsecurity`, `modsec_audit_log`, `nginx`, `apache`, `web_app_endpoint_abuse`, `web_app_session_token_reuse`, `web_app_dangerous_file_upload`, `web_app_path_enumeration`, `web_app_privileged_admin_action`, `web_app_sensitive_data_access`, `suspicious_web_shell_execution`
* Techniques: T1190

### scanning-reconnaissance

* Title: Scanning and reconnaissance
* Summary: A source is probing our hosts, ports or web paths. Most scanning is approved or harmless noise; find the exceptions.
* Use when: A detection reports port scans, vulnerability scanners or automated probing of web paths.
* Rule ids: `suricata`, `et_scan`, `nessus-openvas`, `nessus`, `openvas`, `nikto`, `automated_vulnerability_scanning`, `suspicious_web_shell_execution`
* Techniques: T1595, T1046

### suspicious-outbound

* Title: Suspicious outbound or known-bad destination
* Summary: A host talks to a destination with a bad reputation, or in a regular beacon-like pattern. Decide whether it is command and control.
* Use when: Threat intelligence flags an address our hosts talk to, or a detection reports beacon-like outbound traffic.
* Rule ids: `enrichment`, `suricata_mail`, `ml_stats`
* Techniques: T1071, T1571

### privileged-misuse-insider

* Title: Privileged access misuse and insider activity
* Summary: A privileged account did something outside its approved work. Check whether a change covers it and whether it fits the person's role.
* Use when: A detection reports privileged or administrative access that no change explains, or unusual activity by an insider.
* Rule ids: `external_admin_panel_access`
* Techniques: T1078.003

### generic-incident

* Title: Generic incident (NIST 800-61)
* Summary: A general response procedure for a case no other runbook covers, following the NIST incident response life cycle.
* Use when: No other runbook matches the case. Replace it with a specific runbook when you see the same kind of case again.
* Rule ids: none (the fallback: Applies when always)
* Techniques: none

## After the file is written (the orchestrator)

1. Record in the Journal the agent, its inputs (this file), whether it had a checkout, and the
   file's SHA-256 (`sha256sum backend/app/engine/runbook_selection_eval/holdout.json`).
2. Pin the SHA-256 in `backend/app/engine/runbook_selection_eval/gate.py`, `HOLDOUT_SHA256`.
3. Add the holdout rows to the golden Rules table, from `backend/`:
   `python tests/runbook_selection_golden.py --add-corpus`. The mode is append-only: it keeps
   every stored row, refuses to write if any of them no longer recomputes the same or a
   catalogue changed, and records the commit that added the rows. Never use `--write` here.
4. Run `tests/test_runbook_selection_gate.py` (its `test_holdout_frozen` checks every rule of
   this brief) and `tests/test_round21_selection_rules_golden.py`.
5. Commit the holdout before any commit that adds Weighted score or Similar description.
