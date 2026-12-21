# Chat log querying: market research and a design for Agentic SOC (Elasticsearch first)

> **Pre-build research, kept as a record.** Written on 2026-12-08 before the Round 18 build. Where it differs from the specs and as-built notes in `docs/research/2026-12-round18/` (`chat-log-query/SPEC.md`, `case-summary/SPEC.md`, `ui-ux/FIXES.md`, `hunting/PLAN.md`), those are authoritative. Local paths, ports and the research agent's Journal entry were removed from this copy.

Date: 2026-12-08. Branch read: `claude/round18` at `d1533adc` (read only).
Scope: how security products let an analyst query logs by chat, ES|QL facts for Elasticsearch 8.19, how to let a model author a query safely, and a concrete recommendation.

## 1. Key findings

1. Every major vendor shows the generated query to the analyst and lets them edit or reopen it in the native search page. None hides it. Microsoft, Google, Sumo Logic and Palo Alto all put the query next to the answer with a way to run, edit or open it in the full query tool.
2. Free-form query generation is still wrong often. Elastic's own text-to-ES|QL benchmark (September 2026, 500 questions) measured 59.0% execution accuracy for the best model and 19.8% for the weakest one with schema only. Sumo Logic reports 0.97 accuracy for simple queries but 0.76 for complex ones. Free-form generation is a second line, not the primary path.
3. The vendors that work well ground the model in the real schema first. Microsoft's Threat Hunting Assistant lists the tables the user can access, inspects their schemas, then writes the query, and it "runs read-only queries". NL2KQL adds a parser-based "Query Refiner". NL2XQL validates "for compilability and correctness". Elastic's benchmark adds that schema alone is not enough: guessed values (for example a status string) cause silent wrong answers, so sample values must be shown too.
4. Elastic itself splits the problem in two. Agent Builder ships free-form tools (`generate_esql`, `execute_esql`) and also "ES|QL tools", which are predefined parameterized queries where the agent fills only typed `?param` values to "ensure syntax correctness and enforce critical business rules that an LLM might occasionally miss". That is the structured approach.
5. Agentic SOC already has the structured approach in chat (`search_logs`, `log_stats`), so the operator's ask ("investigate all logs from this IP") is mostly a coverage gap, not a missing feature. The biggest gap: `ip` only matches the configured source IP field, so traffic to the IP is missed.
6. ES|QL on 8.19 is usable for an optional second tool: GA since 8.14, default 1,000 rows, hard max 10,000, a Query DSL `filter` body parameter that can enforce time bounds outside the query text, `params` placeholders against injection, an async API with a cancelling delete, and a `LIMIT 0` dry run that returns syntax and unknown-column errors without data. ES|QL does not exist on OpenSearch or Wazuh, so the structured tool stays the portable path.

## 2. What Agentic SOC already has (baseline)

- Chat already reads logs through two structured tools, `search_logs` and `log_stats`. Both go through the connector layer on the read-only key and hand the model aggregates, counts, top values and at most five sample rows; the full table and the native query are artifacts the model never receives (`backend/app/agents/chat_tools/logs.py:1-13`).
- The model fills typed fields only: `ip`, `user`, `host`, `rule`, `severity_gte`, `contains`, a time window, a source (`backend/app/agents/chat_tools/logs.py:156-168`). `size` defaults to 50 and is capped at 200 (`backend/app/agents/chat_tools/logs.py:191-193`). The tool needs `sources:read` (`backend/app/agents/chat_tools/logs.py:849-860`).
- The source-neutral shape is `StructuredQuery`, whose docstring says "The LLM never emits raw DSL" (`backend/app/connectors/base.py:108-125`). The connector returns a `QueryRendering` with the native query, language, data view and the fields a free-text search actually covered (`backend/app/connectors/base.py:128-143`).
- The Elasticsearch connector compiles `ip`, `user`, `host`, `rule` to `term` filters on one configured field each (`backend/app/connectors/elastic.py:1268-1277`). For `ip` that field is `source_ip_field`, default `source.ip` (`backend/app/connectors/elastic.py:851-856`). `contains` is a lenient `multi_match` over the evidence field list (`backend/app/connectors/elastic.py:1290-1312`). The default window is `now-24h` (`backend/app/connectors/elastic.py:1329`). `track_total_hits` is set only for a Logs-page filter query (`backend/app/connectors/elastic.py:1343-1347`), and chat recounts a capped total separately (`backend/app/agents/chat_tools/logs.py:20-24`).
- The read-only client is a separate `AsyncElasticsearch` built from `ES_API_KEY` with `request_timeout` (`backend/app/es/client.py:69-80`); `es_request_timeout` defaults to 30 seconds (`backend/app/config.py:102`). Log reads go through `search_logs` on that client only (`backend/app/es/client.py:130-139`). The documented read-only role grants `read` and `view_index_metadata` on `all-logs-*` (`DEPLOY.md:935-937`). That is already enough for `_field_caps` and for ES|QL (see section 5).
- Each log tool call writes an `ES_QUERY` audit row (`backend/app/agents/chat_tools/registry.py:62-63`, `backend/app/agents/chat_tools/registry.py:443-444`). One chat lookup may take 45 seconds by default (`backend/app/config.py:2177-2179`).
- The answer block schema already knows ES|QL: `QueryLanguage` includes `"esql"` (`backend/app/agents/blocks.py:186`), and `QueryBlock` carries the language, the query (up to 4,000 characters), the source name and hits (`backend/app/agents/blocks.py:115`, `backend/app/agents/blocks.py:1671-1676`). `_query_language` already maps `esql` (`backend/app/agents/chat_tools/logs.py:705-711`).

Gaps against "investigate all logs from this IP":

- G1. Direction. `ip` matches only the source IP field (`backend/app/connectors/elastic.py:1271`). Events where the IP is the destination, or appears in ECS `related.ip` ("All of the IPs seen on your event", type `ip`, [ECS related fields](https://www.elastic.co/docs/reference/ecs/ecs-related)), are missed unless the model happens to use `contains`. A repository search finds no use of `related.ip`.
- G2. No CIDR. Elasticsearch `term` on an `ip` field accepts CIDR such as `192.168.0.0/16` ([ip field type, 8.19](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/ip.html)), but the input is a free string of up to 128 characters with no IP validation (`backend/app/agents/chat_tools/logs.py:157`). A non-IP value on an `ip` field fails the whole search.
- G3. No field discovery. Nothing in the backend calls `_field_caps` (repository search), so the model cannot filter on fields outside the six fixed keys and cannot learn which fields exist.
- G4. No entity profile. Answering "investigate this IP" well needs first and last seen, a timeline, counterparts, ports, users, hosts, rules and outcomes in one step. Today that takes several `log_stats` calls chosen by the model.
- G5. Short default window. 24 hours (`backend/app/connectors/elastic.py:1329`) is too short for "all logs from this IP"; the window grammar already supports longer windows.

## 3. Market survey

### 3.1 Elastic AI Assistant for Security (deprecated in favour of Agent Builder)

- Generation: a "Query" quick prompt generates ES|QL from a goal; "The agent has access to index names and field metadata from your cluster" ([AI Assistant docs](https://www.elastic.co/docs/solutions/security/ai/ai-assistant)). Older versions needed an ES|QL knowledge base (RAG); without it the assistant "will not be able to answer questions about ES|QL" ([8.13 docs](https://www.elastic.co/guide/en/security/8.13/security-assistant.html)).
- Shown and editable: the query appears in the answer; an "Add to timeline" button appears "for particular queries" ([AI Assistant docs](https://www.elastic.co/docs/solutions/security/ai/ai-assistant)). The 8.19 ES|QL page frames the assistant as a helper to write, customize and troubleshoot queries, not an executor ([8.19 docs](https://www.elastic.co/guide/en/security/8.19/esql-queries-assistant.html)).
- Safety: field allow-list and anonymization; allowed fields set to anonymize "are included, but with their values obfuscated (replaced by placeholders)"; "Always cross-verify AI-generated advice for accuracy" ([AI Assistant docs](https://www.elastic.co/docs/solutions/security/ai/ai-assistant)). Elastic's older guidance (seen in a search result, not fetched) says generated ES|QL "might require additional validation" ([8.x docs](https://www.elastic.co/guide/en/security/current/esql-queries-assistant.html)).
- Status: "AI Assistant for Security has been deprecated. Use Elastic Agent Builder instead" ([AI Assistant docs](https://www.elastic.co/docs/solutions/security/ai/ai-assistant)).

### 3.2 Elastic Attack Discovery

- Not a query tool; it reads alerts, not raw logs. "By default, Attack Discovery analyzes up to 100 alerts from the last 24 hours"; sending more than the model can handle "may result in an error" ([8.19 docs](https://www.elastic.co/guide/en/security/8.19/attack-discovery.html)).
- Results: each discovery groups related alerts into an attack narrative with a title, summary, alert count, ATT&CK mapping and implicated users and hosts ([current docs](https://www.elastic.co/docs/solutions/security/ai/attack-discovery)).
- Pivots: hover an entity to add it to Timeline or copy the field and value; "View in AI Assistant", "Add to case", "Investigate in timeline"; same anonymization settings as the assistant; schedules ([8.19 docs](https://www.elastic.co/guide/en/security/8.19/attack-discovery.html)).
- Lesson for us: entity pivots from an AI summary into a query view are expected; the hover pivot "field and value" is the unit.

### 3.3 Elastic Agent Builder and the Elastic MCP servers

- Availability: generally available since 9.3, preview in 9.2 ([tools overview](https://www.elastic.co/docs/explore-analyze/ai-features/agent-builder/tools)); the MCP endpoint `{KIBANA_URL}/api/agent_builder/mcp` was added in 9.2.0 and needs `agentBuilder:read` ([MCP server docs](https://www.elastic.co/docs/solutions/search/agent-builder/mcp-server)). It is not available on an 8.19 stack, our compatibility target.
- Built-in tools ([reference](https://www.elastic.co/docs/explore-analyze/ai-features/agent-builder/tools/builtin-tools-reference)): `platform.core.search` (chooses Query DSL or ES|QL), `generate_esql`, `execute_esql` (an optional Query DSL `filter` narrows input before the query runs), `get_index_mapping`, `list_indices` (only what the user can access), `get_document_by_id`, `index_explorer` (finds indices and mappings from natural language). Query tools exclude frozen tier data by default. Security tools include `security.alerts`, entity analytics, risk scores and threat hunting leads; mutating tools "require confirmation". `execute_api` "asks for confirmation before operations that change or delete data".
- Custom ES|QL tools: a fixed query with `?parameter_name` placeholders; the agent supplies values only; typed parameters (string, integer, float, boolean, date, array from 9.4); best practice "Set reasonable limits"; the purpose is to "ensure syntax correctness and enforce critical business rules that an LLM might occasionally miss" ([ES|QL tools](https://www.elastic.co/docs/explore-analyze/ai-features/agent-builder/tools/esql-tools)).
- Known issues: "context length exceeded" when "tools return large responses"; frozen data searches "are slow and can cause tool calls to time out"; SQL input routed to `execute_esql` fails with parsing errors; a mid-size model "can produce invalid ES|QL", workaround is a stronger reasoning model ([limitations](https://www.elastic.co/docs/solutions/search/agent-builder/limitations-known-issues)).
- Elastic's standalone MCP server (`elastic/mcp-server-elasticsearch`): tools `list_indices`, `get_mappings`, `search` (Query DSL), `esql`, `get_shards`; supports 8.x and 9.x; now "deprecated and will only receive critical security updates", superseded by the Agent Builder endpoint; advises API keys with "minimal required permissions" and read-only access where possible ([GitHub](https://github.com/elastic/mcp-server-elasticsearch)).

### 3.4 Microsoft Security Copilot: Defender advanced hunting and Sentinel

- Two modes: "Query only" (query assistant: "KQL query with explanation") and "Rich insights" (Threat Hunting Assistant: answers, KQL, results, insights) ([Copilot in advanced hunting](https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-security-copilot)).
- Generation and grounding: the assistant "Lists the tables you have access to", "Inspects the schema of the tables that look relevant", then selects and joins tables. "Discovery follows your own permissions" and "It runs read-only queries and can't run commands that change data or configuration" (same page).
- Shown and editable: the query is shown with "See the logic behind the query"; "Run query" runs it; "Add to editor" places it in the editor "where you can edit it before running"; feedback "Looks right / Needs improvement / Inappropriate" ([query assistant](https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-security-copilot-query-assistant)).
- Results: in Rich insights the KQL "is generated and run automatically", results go to the normal results pane, with "Observations" (highlights and a pie, timeline or bar chart), contextual insights, follow-up question suggestions and action suggestions that open the "Take actions" wizard prefilled; it "evaluates the results it gets back and adjusts its approach" ([Threat Hunting Assistant](https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-security-copilot-threat-hunting-assistant)).
- Cost guards are the platform's: 30 days of data by default, 100,000 rows per query, a 10 minute timeout, a 64 MB result size, and CPU quotas per tenant per 15 minutes with blocking at 100% ([advanced hunting overview](https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-overview)). A query resources report shows who ran what and how heavy it was ([query resources report](https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-limits)).
- Sentinel: the "Natural language to KQL for Microsoft Sentinel (Preview)" plugin "generates and runs KQL hunting queries"; "Not all Microsoft Sentinel tables are currently supported"; a default workspace improves accuracy ([Sentinel and Copilot](https://learn.microsoft.com/en-us/azure/sentinel/sentinel-security-copilot)).
- Technique (NL2KQL): a Schema Refiner narrows the schema, a Few-shot Selector retrieves examples by similarity, and a Query Refiner uses the KQL parser to repair errors recursively; "the output may not always be perfect" ([Microsoft blog](https://techcommunity.microsoft.com/blog/securitycopilotblog/empowering-security-copilot-with-nl2kql-transforming-natural-language-into-insig/4388930), [arXiv 2404.02933](https://arxiv.org/abs/2404.02933)).

### 3.5 Splunk AI Assistant for SPL

- Write SPL, Explain SPL, Optimize, Q&A; conversational refinement ([About](https://help.splunk.com/en/splunk-enterprise/search/splunk-ai-assistant/1.4.0/about-splunk-ai-assistant-for-spl/about-splunk-ai-assistant-for-spl)).
- It does not run the query: "The SPL generated by the assistant requires a separate step to Open in Search" (same page). The analyst always sees and owns the SPL.
- Grounding: opt-in, admin-only Personalization uses index, sourcetype, field names and past searches; it respects role-based access; metadata is collected by scheduled `tstats` saved searches, which "can be expensive" ([Personalization](https://help.splunk.com/en/splunk-enterprise/search/splunk-ai-assistant/1.1.1/use-splunk-ai-assistant-for-spl/personalization-in-splunk-ai-assistant-for-spl)).
- Lesson: a metadata cache must be bounded; field discovery has a cost of its own.

### 3.6 Google SecOps: Gemini natural language search

- Generation: an English prompt in the Gemini pane or the search bar becomes a UDM search in YARA-L 2.0 syntax ([Generate search queries with Gemini](https://docs.cloud.google.com/chronicle/docs/investigation/generate-udm-search-queries-gemini)).
- Shown and editable: the user reviews and edits the query; "Run Search" becomes available only when "the query expression is valid"; a time term such as "yesterday" sets the time picker; "Sorry, no valid query could be generated" when it cannot (same page).
- Results: after the search, "Gemini produces a results summary along with suggested actions"; follow-ups refine, for example unique domains in a result set (same page).
- Platform limits: result presets 1k, 30k (default), 100k, 1M; 365 days for UDM searches, 90 days for STATS and joins ([UDM search](https://docs.cloud.google.com/chronicle/docs/investigation/udm-search)).

### 3.7 CrowdStrike Charlotte AI (Falcon, Next-Gen SIEM on LogScale)

- Public detail is thin. The user guide lists "Query Falcon platform data in plain language (... build advanced search scripts ...)" and a "Hunt Agent" that auto-summarizes results from hunting queries, plus "role-based permissions, transparent audit logs, and bounded autonomy" ([user guide PDF](https://www.crowdstrike.com/content/dam/crowdstrike/marketing/en-us/documents/pdfs/guides/CrowdStrike-Charlotte-AI-User-Guide.pdf)).
- A query translation agent turns Splunk queries into Falcon CQL, and a search analysis agent works on event data in natural language with Next-Gen SIEM ([agentic workforce page](https://www.crowdstrike.com/en-us/platform/charlotte-ai/agentic-security-workforce/), [Mission Ready Agents data sheet](https://www.crowdstrike.com/content/dam/crowdstrike/marketing/en-us/documents/pdfs/data-sheets/Charlotte-AI-Mission-Ready-Agents.pdf)).
- Usage is metered in credits from a shared pool, and administrators decide who may use it ([user guide PDF](https://www.crowdstrike.com/content/dam/crowdstrike/marketing/en-us/documents/pdfs/guides/CrowdStrike-Charlotte-AI-User-Guide.pdf)). I found no public primary documentation on query visibility or row limits; treat those as unknown.

### 3.8 Cortex XSIAM (XQL)

- Generation: a hidden `TextToXQL` action "translates your intent into valid XQL"; running needs a separate `Cortex - Run XQL Query` action; without it "the agent cannot run queries" ([Agentic Assistant chat](https://cortex-docs.paloaltonetworks.com/cortex-xsiam/detect-investigate-and-respond-to-threats/agentic-assistant-chat/create-and-run-xql-queries-with-agentic-assistant-chat.md)).
- Shown and editable: the agent "displays the generated XQL query"; it "will execute automatically or wait for manual confirmation"; result previews in the chat; a query link pivots to the full Query Builder (same page).
- Permissions: generation only knows system datasets; the run action "can only execute if you have the necessary permissions for the dataset" (same page).
- Technique (NL2XQL): classify into tables and event types, select candidate fields, plan a pseudo-query, implement steps, then validate "for compilability and correctness"; evaluated by experts, compilability and Jaccard similarity, and LLM-as-judge ([Palo Alto blog](https://www.paloaltonetworks.com/blog/security-operations/nl2xql-turning-natural-language-into-powerful-cybersecurity-querying)).

### 3.9 Sumo Logic Mo Copilot (now Mobot)

- Copilot was renamed Mobot in September 2025 ([release note](https://help-opensource.sumologic.com/release-notes-service/2025/09/11/mobot-copilot)). Query refinements apply "a timeslice", render a chart, and the user can open the query in Log Search, change the time range or edit the query logic ([Mobot docs, via search result; the page did not render for fetching](https://www.sumologic.com/help/docs/search/mobot/)).
- Accuracy (vendor-reported): weighted accuracy 0.97 simple, 0.81 moderate, 0.76 complex on 5,000+ labelled translations; "the system creates a Sumo Logic logs query and executes it like other log queries" ([Sumo Logic and Bedrock blog](https://sumologic.com/blog/copilot-amazon-bedrock)).
- Guards: 10 prompts per user per day per org; "your log content is not read or stored by the model"; it uses schema and field samples; log scans are charged like user searches; 60 days of history ([Mobot FAQ](https://www.sumologic.com/help/docs/dojo-ai/mobot/faq/)).

### 3.10 Open source

- Community Elasticsearch MCP server (`cr7258/elasticsearch-mcp-server`): exposes write tools (`index_document`, `delete_by_query`, `delete_index`) and a `general_api_request`; a `DISABLE_HIGH_RISK_OPERATIONS` switch hides them ([GitHub](https://github.com/cr7258/elasticsearch-mcp-server)). Lesson: read-only must be enforced by the credential, not by hiding tools.
- LangChain `ElasticsearchDatabaseChain`: the model writes Query DSL from a prompt, parsed as JSON, with `include_indices` and `ignore_indices`; the reference lists no validation step and no security note ([LangChain reference](https://reference.langchain.com/python/langchain-classic/chains/elasticsearch_database/base/ElasticsearchDatabaseChain)). This is the unsafe pattern our `StructuredQuery` already avoids.

### 3.11 Comparison matrix

| Product | Query generated how | Shown / editable | Runs automatically | Grounding | Result to analyst | Guards documented |
|---|---|---|---|---|---|---|
| Elastic AI Assistant | LLM writes ES\|QL | Shown; Add to timeline | No (assistant) | index names, field metadata, KB | answer text | field allow-list, anonymization |
| Elastic Agent Builder | `generate_esql` or fixed `?param` ES\|QL tools | tool calls visible in chat | Yes | `get_index_mapping`, `index_explorer` | tables, visualizations | frozen tier off, confirmations for writes, user privileges |
| MS Threat Hunting Assistant | LLM KQL after table and schema discovery | Shown, logic explained, editor | Yes in Rich insights | lists tables, reads schemas | answer, results pane, charts, follow-ups | read-only, user permissions, platform quotas |
| MS query assistant | NL2KQL with parser repair | Shown; Run or Add to editor | On click | schema refiner, few-shot | normal results | quotas |
| Splunk AI Assistant | LLM SPL | Shown; Open in Search | No | opt-in metadata | none in assistant | RBAC on metadata |
| Google SecOps Gemini | LLM YARA-L UDM | Shown, editable, valid-only Run | On click | UDM | summary, suggested actions | valid-query gate |
| Cortex XSIAM | `TextToXQL` then Run action | Shown; pivot to Query Builder | Optional confirmation | system datasets | previews in chat | dataset permissions |
| Sumo Logic Mobot | LLM Sumo query | Show or open in Log Search | Yes | schema, field samples | charts, refinements | 10 prompts per day, scans billed |
| CrowdStrike Charlotte | LLM CQL (detail not public) | not documented | not documented | not documented | Hunt Agent summaries | RBAC, audit logs, credits |

## 4. Cross-cutting lessons and failure modes

- Hallucinated or guessed values are the silent failure. Elastic's benchmark: queries "run cleanly but return nothing because the model invented a value"; dates stored as strings cause 17% to 24% of wrong results; "About half of failures produce precise Elasticsearch errors that a single retry with the error text may fix. The rest fail silently and need data-aware context" ([text-to-ES|QL benchmark](https://www.elastic.co/search-labs/blog/text-to-esql-benchmark)).
- SQL habits: models write single quotes and `=` which ES|QL rejects; a weaker model lost 236 of 500 base queries this way; a short syntax card helped more than a full reference (same source).
- Joins: `LOOKUP JOIN` needs the same field name on both sides; this was the largest failure class, and counts after a one-to-many join measure the wrong entity (same source). For us: do not allow joins in the first ES|QL release.
- Wrong table or index: Microsoft solves this by listing what the user can access and reading schemas first ([Copilot in advanced hunting](https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-security-copilot)); Cortex restricts generation to system datasets ([Cortex docs](https://cortex-docs.paloaltonetworks.com/cortex-xsiam/detect-investigate-and-respond-to-threats/agentic-assistant-chat/create-and-run-xql-queries-with-agentic-assistant-chat.md)). We avoid it by never letting the model choose the index: the source's data view is fixed by configuration.
- Context blow-up and timeouts: Agent Builder's top known issue is "context length exceeded" from large tool responses, and frozen data searches time out ([limitations](https://www.elastic.co/docs/solutions/search/agent-builder/limitations-known-issues)). Our aggregate-then-summarise rule (#7) and five sample rows already prevent the first.
- Read-only must be structural. OWASP LLM06 Excessive Agency lists "Minimize extension functionality" (read-only), "Avoid open-ended extensions", "Minimize permissions", "Execute extensions in user context" and "Complete mediation" (enforce in the downstream system, not in the model) ([OWASP LLM06:2025](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/)).
- Everyone shows the query. The query is the audit trail the analyst can verify and reuse.

## 5. ES|QL on Elasticsearch 8.19: facts that matter

- Availability: GA since 8.14 ([Elastic 8.14 announcement](https://www.elastic.co/blog/whats-new-elastic-8-14-0)). 8.19 and 9.1 made cross-cluster ES|QL and `LOOKUP JOIN` GA and turned on partial results by default; `COMPLETION` and `FORK` are 9.1 only ([8.19 and 9.1 blog](https://www.elastic.co/search-labs/blog/esql-elasticsearch-8-19-9-1)).
- Commands in 8.19: source `FROM`, `ROW`, `SHOW`; processing `CHANGE_POINT` (technical preview, platinum), `DISSECT`, `DROP`, `ENRICH`, `EVAL`, `GROK`, `KEEP`, `LIMIT`, `LOOKUP JOIN`, `MV_EXPAND` (technical preview), `RENAME`, `SAMPLE` (technical preview), `SORT`, `STATS`, `WHERE` ([8.19 commands](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-commands.html)). Full-text functions `MATCH`, `MATCH_PHRASE`, `QSTR`, `KQL` and IP functions `CIDR_MATCH`, `IP_PREFIX` exist in 8.19 ([8.19 functions](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-functions-operators.html)).
- Row limits: "By default, an ES|QL query returns up to 1,000 rows"; maximum 10,000 "even with a higher LIMIT"; dynamic settings `esql.query.result_truncation_default_size` and `esql.query.result_truncation_max_size`; the limit applies to output rows, the query still runs over the full data set ([8.19 limitations](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-limitations.html), [LIMIT](https://www.elastic.co/docs/reference/query-languages/esql/commands/limit)). A row cap is therefore not a cost cap; the time bound is.
- Field type issues ([8.19 limitations](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-limitations.html)): unsupported types include `flattened`, `nested`, `binary`, range types, `dense_vector`; querying one returns an error, nested fields are not returned; a field with different types across indices "must be explicitly converted"; `text` fields are matched against the `keyword` subfield or `_source`, case-sensitive and whole-string for non-full-text queries; normalizers and `ignore_above` are not applied; multivalued fields make most functions return `null`; dates are UTC only; all shards must be active or the query fails with "Search rejected due to missing shards"; a `STATS ... BY keyword1, keyword2` bug in 8.16.0 to 8.17.8 and 8.18.0 to 8.18.6 can return wrong results.
- API ([8.19 _query API](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-query-api.html), [REST guide](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-rest.html)): `POST /_query` with `query`, `params`, `columnar`, `locale`, `profile`; response `columns`, `values`, `is_partial`; `allow_partial_results` defaults to true. The `filter` body parameter takes Query DSL "to filter the set of documents that an ES|QL query runs on". `params` with `?`, `?1` or `?name` placeholders: "To avoid any attempts of hacking or code injection, extract the values in a separate list of parameters." Kibana uses the same pattern: its time picker is applied as an extra filter on top of an ES|QL query, and `?_tstart` and `?_tend` bind a custom time field ([Use ES|QL in Kibana](https://www.elastic.co/docs/explore-analyze/query-filter/languages/esql-kibana), [Elastic forum thread](https://discuss.elastic.co/t/time-picker-in-es-ql-query-esql/390631)).
- Async and cancellation: `POST /_query/async` with `wait_for_completion_timeout` (default 1 second), `keep_on_completion` (default false), `keep_alive` (default 5 days) ([async API](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-async-query-api.html)); the delete API: "If the query is still running, the query will be cancelled", allowed for the submitting user ([async delete](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-async-query-delete-api.html)).
- Privileges: ES|QL needs the `read` index privilege on what it searches ([8.19 _query API](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-query-api.html)). `_field_caps` needs `view_index_metadata`, `read` or `manage` ([8.19 field caps](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/search-field-caps.html)). Our documented read-only role (`read`, `view_index_metadata` on `all-logs-*`, `DEPLOY.md:935-937`) covers both. Remote clusters need `cross_cluster_search`, `remote_indices` with `read_cross_cluster`, and `remote_cluster` for remote enrich ([ES|QL across clusters](https://www.elastic.co/docs/reference/query-languages/esql/esql-cross-clusters)); our key has none, so a `cluster:index` target fails closed, but the validator should still reject it with a clear message.
- Field discovery: `GET <data view>/_field_caps?fields=*` returns per field the type family, `searchable`, `aggregatable`, and per-index lists when indices disagree (a type conflict); `filters=-metadata,-nested,-multifield`, `types=`, `include_unmapped`, `include_empty_fields`, and a body `index_filter` (for example a time range) to skip indices with no matching data ([8.19 field caps](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/search-field-caps.html)).
- Validation without data: Elastic's detection-rules CI appends `| LIMIT 0` and sends the query to `_query`; errors come back "prioritizing syntax errors, then unknown column errors" ([Elastic Security Labs](https://www.elastic.co/security-labs/streamlining-esql-query-and-rule-validation)).
- Parsers: Elastic publishes an ES|QL AST, parser and printer for TypeScript (`@elastic/esql`, [package listing](https://www.pkgstats.com/pkg:@elastic/esql)); the Python client has an ES|QL query builder that sends untrusted values as `params` ([Python ES|QL builder](https://www.elastic.co/docs/reference/elasticsearch/clients/python/esql-query-builder)). Third-party Python parsers exist on PyPI ([esql-py](https://pypi.org/project/esql-py/)) but are unofficial. No new dependency is needed for the design below: a strict tokenizer plus the server's own `LIMIT 0` check is enough for an allow-list.
- Portability: ES|QL is Elasticsearch only. OpenSearch offers SQL and PPL through a separate plugin ([OpenSearch SQL and PPL](https://docs.opensearch.org/3.2/search-plugins/sql/index)), and the Wazuh dashboard uses OpenSearch syntax for indexer data ([Wazuh docs](https://documentation.wazuh.com/4.8/user-manual/wazuh-dashboard/queries.html)). The structured tool must remain the path for those sources.

## 6. Letting a model author ES|QL safely (pipeline)

Order matters: every step is code, never model judgment.

1. Gate. Offer the tool only for an Elasticsearch source whose cluster reports 8.14 or later, only to a caller with the grant, and only when the setting is on.
2. Tokenize. Split on `|` outside quoted strings and triple-quoted strings; reject comments (`//`, `/* */`) to keep the printed query equal to the executed one; reject more than N pipes (for example 12) and more than 2,000 characters.
3. Allow-list commands. First command must be `FROM`. Then only `WHERE`, `EVAL`, `STATS`, `KEEP`, `DROP`, `RENAME`, `SORT`, `LIMIT`, `DISSECT`, `GROK`, `MV_EXPAND`. Reject `ROW`, `SHOW`, `ENRICH` (enrich policies and remote enrich), `LOOKUP JOIN` (largest failure class, and reads a second index), `CHANGE_POINT` (platinum), `SAMPLE`, and anything unknown, which covers 9.x `COMPLETION`, `FORK`, `RERANK` if the cluster is upgraded. `COMPLETION` calls a model inside Elasticsearch and would bypass the one gateway (#6).
4. Rewrite the source. Replace the `FROM` target with the source's configured data view (`prefs.data_view_pattern`), whatever the model wrote. Reject `:` (remote cluster), a leading `.` or `-` (system indices, exclusions), `METADATA` fields other than `_index` and `_id`.
5. Enforce time. Send the window as the `filter` body parameter, `{"range": {<time_field>: {"gte": from, "lte": to, "format": "epoch_millis"}}}`. The query text cannot widen it. Cap the window (for example 90 days by default, a setting).
6. Clamp rows. Remove the model's trailing `LIMIT` and append `| LIMIT n` with n at most 500 for a table page; a `STATS` query keeps its own grouping but still gets the clamp. The server's 10,000 maximum is the backstop.
7. Check fields. Resolve every identifier the tokenizer can see against the cached `_field_caps` of the data view; unknown fields and fields of unsupported types (`flattened`, `nested`) fail before the request with "Field X does not exist in <source>; did you mean Y". Type conflicts across indices produce a hint to convert with `TO_IP`, `TO_STRING`.
8. Dry run. Send `<query> | LIMIT 0` with the same `filter` on the read-only client. Syntax and unknown-column errors come back without data.
9. Repair once. If the dry run fails, give the model the Elasticsearch error text once (the benchmark says about half of errors are fixable this way). A second failure ends the tool call with the error shown to the analyst.
10. Execute with a deadline. `POST /_query/async` with `wait_for_completion_timeout` equal to the remaining tool budget, `keep_on_completion: false`, `keep_alive: 1m`; on timeout or Stop, `DELETE /_query/async/<id>` to cancel. Report `is_partial`.
11. Shape the result. The analyst gets the full table (columns and values). The model gets the column names, row count, `is_partial`, per-column top values or the `STATS` rows up to a small cap, and at most five sample rows, all inside the untrusted fence (#7, #9).
12. Audit. One `ES_QUERY` row with the exact executed text, the `filter`, the source id, the row count, `took`, `is_partial`, the caller, and whether the query came from the model, a repair, or an analyst edit (#2).

## 7. Structured tool versus validated ES|QL

| Dimension | Structured tool (model fills typed params, code builds DSL) | Validated ES\|QL (model writes text, code checks and bounds it) |
|---|---|---|
| Correctness | High; fields are configured, values validated (IP, CIDR, numbers) | 20% to 59% execution accuracy in Elastic's benchmark; silent wrong answers from guessed values |
| Expressiveness | Fixed filters plus aggregations we chose | Arbitrary filters, `EVAL`, `STATS ... BY`, `DISSECT`, `GROK` |
| Portability | Every pull connector (Elastic, OpenSearch, Wazuh, Demo) | Elasticsearch 8.14+ only |
| Security | No query language reaches Elasticsearch from the model; injection surface is values only | Needs allow-list, rewriting, dry run; injection surface is the language |
| Cost control | Code sets size, aggregations and window | Row cap is not a cost cap; window filter is the real bound |
| Explainability | Rendered KQL or DSL shown; "Open in Logs" exact | Query is the explanation; analyst can edit and rerun |
| Latency | One request per tool, plus a recount when capped | Dry run plus run (two requests), plus an optional repair |
| Tests | Deterministic, fake ES covers it | Fake ES cannot execute ES\|QL; needs contract tests and a real-cluster lane |

The market agrees with this split: Elastic Agent Builder ships parameterized ES|QL tools for reliability and free-form ES|QL for reach ([ES|QL tools](https://www.elastic.co/docs/explore-analyze/ai-features/agent-builder/tools/esql-tools)); Microsoft keeps "Query only" and "Rich insights" apart ([Copilot in advanced hunting](https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-security-copilot)).

## 8. Recommendation for Agentic SOC

### 8.1 Phase 1 (build first): structured pivot tools

1. Fix direction in the existing filter. Add `ip_role: "source" | "destination" | "any"` to `_LogFilters` (default `any` in chat) and a configured `destination_ip_field` (default `destination.ip`) beside `source_ip_field`. `any` compiles to a `bool.should` of `term` filters on the source field, the destination field and `related.ip` when `_field_caps` says it exists, `minimum_should_match: 1`. Render the KQL as `(source.ip : "x" or destination.ip : "x" or related.ip : "x")` so "Open in Logs" stays exact. Validate the value with Python `ipaddress` (address or CIDR) before any request; a hostname goes to `host` or `contains` instead. Do the same `role` for `user` (`user.name`, `related.user`) and `host` (`host.name`, `related.hosts`) later.
2. Add `investigate_entity(kind, value, window?, source_id?)` (kind: ip, user, host, hash, domain). One `size: 0` request with `track_total_hits: true` and aggregations: min and max of the time field (first and last seen), a `date_histogram`, terms on the counterpart IP field, destination port, user, host, rule, `event.action`, `event.outcome`, `event.category`, and a cardinality of counterparts; plus one `size: 20` newest-first request for the table. Default window 7 days for this tool, longer on request, through the existing window grammar. The model receives the aggregates and five sample rows only (#7). Reuse `fan_out` for several sources.
3. Add `describe_fields(source_id?, pattern?)` backed by `_field_caps` on the read-only client, cached per source for 10 minutes, filtered with `-metadata,-nested,-multifield`, with an `index_filter` on the time window. It returns names, type family, aggregatable, and conflicts; for a small number of keyword fields it can add top values from a `terms` aggregation, which addresses the benchmark's guessed-value failure.
4. Add a typed `field_filters` list to `search_logs` and `log_stats`: `{field, op, value}` with `op` in `eq`, `in`, `prefix`, `exists`, `range`, `cidr`; every field checked against `describe_fields`; at most 5 filters; code builds `term`, `terms`, `prefix`, `exists`, `range`. This lets the model reach any mapped field without writing a query language.
5. Keep all of it on the connector path and `StructuredQuery`, so OpenSearch and Wazuh gain the same tools.

### 8.2 Phase 2 (optional, behind a switch): `run_esql`

- Elasticsearch sources on 8.14 or later only, off by default for 0.3, an administrator switch under Settings, Chat assistant, and its own permission (for example `logs:esql`). The tool description tells the model to prefer the structured tools and use ES|QL only for what they cannot express (`EVAL`, `STATS ... BY` on arbitrary fields, `DISSECT`, `GROK`).
- Pipeline exactly as section 6: allow-list, `FROM` rewritten to the data view, time via `filter`, `LIMIT` clamped, field check against `_field_caps`, `LIMIT 0` dry run, one repair, async run with cancel, aggregate-only to the model, audited.
- No new dependency: the tokenizer is a few dozen lines of Python; the server's dry run is the authority on syntax.
- Curated templates as a middle step: a small library of parameterized ES|QL pivots (`?ip`, `?start`, `?end` sent as `params`) such as "connections by destination port per hour" mirrors Agent Builder's custom ES|QL tools and is the safest way to add ES|QL power.

### 8.3 What the analyst sees

- A step chip with the plain words: "Searched logs: 10.1.2.3 as source or destination, last 7 days, 2 sources". The native query (KQL rendering, DSL or ES|QL) in a collapsed `QueryBlock` with Copy and "Open in Logs" (and "Open in Discover" when a Kibana URL is configured).
- An entity card for `investigate_entity`: exact count or "at least 10,000", first and last seen, a sparkline, top counterparts, ports, users, hosts, rules, outcomes, each value a pivot chip (Ask AI, Open in Logs, Add to case), and the table of newest rows with paging.
- A coverage line: sources read, timeouts, partial shards (`is_partial`), the window, the row cap.
- For ES|QL: the executed query (after rewriting) with a "Checked" line that names the bounds ("read only, data view all-logs-*, last 7 days, at most 500 rows"), an "Edit and run" box that sends the analyst's text through the same validator, and the Elasticsearch error text when it fails.
- Follow-up chips from the existing anchored follow-ups: "Only failed logins", "Show destinations", "Extend to 30 days", "Add to case".

### 8.4 Guardrails (all enforced in code)

1. The read-only key only (#1); its role limits indices; complete mediation is in Elasticsearch, not in the model (OWASP LLM06).
2. The model never chooses an index; the source's data view is fixed; remote cluster syntax, system indices and exclusions are rejected.
3. Time bounds are always injected: DSL `range` for the structured tools, the `filter` body parameter for ES|QL; a configurable maximum window.
4. Row bounds: five sample rows to the model, a paged table for the analyst, ES|QL `LIMIT` clamped to 500 per page, server maximum 10,000.
5. Value validation: IP and CIDR parsed, numbers typed, field names checked against `_field_caps`, string lengths capped.
6. ES|QL command allow-list; no `ENRICH`, `LOOKUP JOIN`, `ROW`, `SHOW`, `CHANGE_POINT`, `SAMPLE`, or unknown commands (which covers `COMPLETION`, #6).
7. Deadlines and cancellation: the chat tool budget (45 seconds by default), per-source timeouts, async ES|QL with a cancelling delete on timeout or Stop; a per-turn cap on log queries.
8. Untrusted data: every returned value is fenced (#9); aggregates only to the model (#7).
9. Audit every executed query with its exact text, bounds, source, counts, partial flag and who asked (#2).
10. RBAC: `sources:read` for the structured tools as today; a separate grant for ES|QL.

### 8.5 Acceptance checks for the build

- "Investigate all logs from 10.1.2.3" returns events where the IP is source, destination or in `related.ip`, with an exact count and the rendered query that reproduces it in Logs.
- A CIDR (`10.1.0.0/16`) works; a hostname given as `ip` is refused before any request.
- An unknown field in `field_filters` or ES|QL fails with a suggestion, never a shard error.
- An ES|QL `FROM .security-*`, `FROM remote:logs-*`, `| ENRICH`, `| LOOKUP JOIN`, or a window wider than the maximum is refused; the executed text always shows the rewritten `FROM` and clamped `LIMIT`; the window is enforced even if the model writes its own `WHERE @timestamp` clause.
- Stop during an ES|QL run cancels the async query.
- Every executed query has one audit row.

### 8.6 Open questions for the spec

- Should `investigate_entity` default to 7 or 30 days, and should the window cap differ per role?
- Should the ES|QL switch default on for clusters on 8.14 or later once the acceptance lane on a real cluster exists? (#10 asks for sane defaults; the accuracy data argues for off until then.)
- The fake Elasticsearch client cannot run ES|QL; the ES|QL tool needs a contract test against a real 8.19 cluster in CI, which the sandbox cannot run (images are blocked).

## 9. Sources

Elastic
- AI Assistant for Security: https://www.elastic.co/docs/solutions/security/ai/ai-assistant
- AI Assistant 8.13: https://www.elastic.co/guide/en/security/8.13/security-assistant.html
- ES|QL with AI Assistant 8.19: https://www.elastic.co/guide/en/security/8.19/esql-queries-assistant.html
- Attack Discovery 8.19: https://www.elastic.co/guide/en/security/8.19/attack-discovery.html
- Attack Discovery current: https://www.elastic.co/docs/solutions/security/ai/attack-discovery
- Agent Builder tools: https://www.elastic.co/docs/explore-analyze/ai-features/agent-builder/tools
- Agent Builder built-in tools: https://www.elastic.co/docs/explore-analyze/ai-features/agent-builder/tools/builtin-tools-reference
- Agent Builder ES|QL tools: https://www.elastic.co/docs/explore-analyze/ai-features/agent-builder/tools/esql-tools
- Agent Builder MCP server: https://www.elastic.co/docs/solutions/search/agent-builder/mcp-server
- Agent Builder limitations: https://www.elastic.co/docs/solutions/search/agent-builder/limitations-known-issues
- Elastic MCP server (deprecated): https://github.com/elastic/mcp-server-elasticsearch
- Text-to-ES|QL benchmark: https://www.elastic.co/search-labs/blog/text-to-esql-benchmark
- ES|QL 8.14 GA: https://www.elastic.co/blog/whats-new-elastic-8-14-0
- ES|QL 8.19 and 9.1: https://www.elastic.co/search-labs/blog/esql-elasticsearch-8-19-9-1
- ES|QL limitations 8.19: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-limitations.html
- ES|QL LIMIT: https://www.elastic.co/docs/reference/query-languages/esql/commands/limit
- ES|QL commands 8.19: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-commands.html
- ES|QL functions 8.19: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-functions-operators.html
- ES|QL query API 8.19: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-query-api.html
- ES|QL REST guide 8.19: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-rest.html
- ES|QL async API 8.19: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-async-query-api.html
- ES|QL async delete 8.19: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/esql-async-query-delete-api.html
- ES|QL across clusters: https://www.elastic.co/docs/reference/query-languages/esql/esql-cross-clusters
- ES|QL in Kibana: https://www.elastic.co/docs/explore-analyze/query-filter/languages/esql-kibana
- Field capabilities 8.19: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/search-field-caps.html
- ip field type 8.19: https://www.elastic.co/guide/en/elasticsearch/reference/8.19/ip.html
- ECS related fields: https://www.elastic.co/docs/reference/ecs/ecs-related
- ES|QL validation in CI: https://www.elastic.co/security-labs/streamlining-esql-query-and-rule-validation
- Python ES|QL query builder: https://www.elastic.co/docs/reference/elasticsearch/clients/python/esql-query-builder
- `@elastic/esql` listing: https://www.pkgstats.com/pkg:@elastic/esql

Microsoft
- Copilot in advanced hunting: https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-security-copilot
- Query assistant: https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-security-copilot-query-assistant
- Threat Hunting Assistant: https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-security-copilot-threat-hunting-assistant
- Advanced hunting overview and quotas: https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-overview
- Query resources report: https://learn.microsoft.com/en-us/defender-xdr/advanced-hunting-limits
- Sentinel and Security Copilot: https://learn.microsoft.com/en-us/azure/sentinel/sentinel-security-copilot
- NL2KQL blog: https://techcommunity.microsoft.com/blog/securitycopilotblog/empowering-security-copilot-with-nl2kql-transforming-natural-language-into-insig/4388930
- NL2KQL paper: https://arxiv.org/abs/2404.02933

Splunk
- About the AI Assistant for SPL: https://help.splunk.com/en/splunk-enterprise/search/splunk-ai-assistant/1.4.0/about-splunk-ai-assistant-for-spl/about-splunk-ai-assistant-for-spl
- Personalization: https://help.splunk.com/en/splunk-enterprise/search/splunk-ai-assistant/1.1.1/use-splunk-ai-assistant-for-spl/personalization-in-splunk-ai-assistant-for-spl

Google
- Gemini UDM search: https://docs.cloud.google.com/chronicle/docs/investigation/generate-udm-search-queries-gemini
- UDM search: https://docs.cloud.google.com/chronicle/docs/investigation/udm-search

CrowdStrike
- Charlotte AI user guide: https://www.crowdstrike.com/content/dam/crowdstrike/marketing/en-us/documents/pdfs/guides/CrowdStrike-Charlotte-AI-User-Guide.pdf
- Agentic security workforce: https://www.crowdstrike.com/en-us/platform/charlotte-ai/agentic-security-workforce/
- Mission Ready Agents data sheet: https://www.crowdstrike.com/content/dam/crowdstrike/marketing/en-us/documents/pdfs/data-sheets/Charlotte-AI-Mission-Ready-Agents.pdf

Palo Alto Networks
- XQL in Agentic Assistant chat: https://cortex-docs.paloaltonetworks.com/cortex-xsiam/detect-investigate-and-respond-to-threats/agentic-assistant-chat/create-and-run-xql-queries-with-agentic-assistant-chat.md
- NL2XQL: https://www.paloaltonetworks.com/blog/security-operations/nl2xql-turning-natural-language-into-powerful-cybersecurity-querying

Sumo Logic
- Mobot rename: https://help-opensource.sumologic.com/release-notes-service/2025/09/11/mobot-copilot
- Mobot docs: https://www.sumologic.com/help/docs/search/mobot/
- Mobot FAQ: https://www.sumologic.com/help/docs/dojo-ai/mobot/faq/
- Mo Copilot on Bedrock: https://sumologic.com/blog/copilot-amazon-bedrock

Open source and standards
- Community Elasticsearch MCP server: https://github.com/cr7258/elasticsearch-mcp-server
- LangChain ElasticsearchDatabaseChain: https://reference.langchain.com/python/langchain-classic/chains/elasticsearch_database/base/ElasticsearchDatabaseChain
- esql-py (unofficial parser): https://pypi.org/project/esql-py/
- OpenSearch SQL and PPL: https://docs.opensearch.org/3.2/search-plugins/sql/index
- Wazuh dashboard queries: https://documentation.wazuh.com/4.8/user-manual/wazuh-dashboard/queries.html
- OWASP LLM06:2025 Excessive Agency: https://genai.owasp.org/llmrisk/llm062025-excessive-agency/
