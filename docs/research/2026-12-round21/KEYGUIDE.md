# KEYGUIDE: screenshot guides for "where do I find this key"

> Copied into the repository from the Round 21 research area. Screenshots were taken in the
> seeded Demo and are not kept in the repository, except the curated ones under `img/`;
> a screenshot name below names the original capture. Research scripts and prototypes stayed
> outside the repository.

Round 21 research, item 5 of the operator's list: "In log sources addition in certain places ie where it
says 'Where to find api key' also add screen shotted guides."

Worked read-only on the Testing tree at `dfbcd6bf` (Agentic SOC 0.2.1 candidate) and the shared seeded Demo
of that tree. Nothing in the repository was edited. The screenshots are indexed in
section 13; one is kept under `img/`.

## 0. Summary

* The Console tells people where to find a credential in **seven places**: the Add a source flow and the
  source page's Configuration tab (one shared Connection section), the setup wizard's Data sources and AI
  runtime steps, the Enrichment provider sheet, Settings > Secret keys, Alerting & notifications channel
  cards, and the Single sign-on provider card. Only two of them say more than a sentence: the Elasticsearch
  "How to create a read-only key" disclosure and the enrichment sheet's "How to set up" list. None has a
  picture.
* Walking those places in the Demo found **17 problems**, five of them more important than the missing
  pictures: two different key snippets shown side by side on the Elasticsearch form (one mints
  `tlsoc_*` names in the customer's cluster), the Elasticsearch-only snippet shown for OpenSearch and Wazuh
  (which cannot be read at all yet), the curated per-connector `setup_help` guides no longer rendered
  anywhere since Round 19, abuse.ch providers described as keyless although abuse.ch now requires an
  Auth-Key, and a Microsoft Teams channel that still targets Office 365 Connectors, which Microsoft retired
  in May 2026. Fix these before adding pictures, or the pictures will illustrate wrong instructions.
* **Lawful images.** Real vendor console screenshots are the vendor's copyrighted UI. Microsoft explicitly
  forbids placing screenshots of its products in your own product's interface and forbids cropping them;
  Google allows unaltered instructional screenshots of some surfaces only; Elastic publishes no permission.
  Shipping vendor screenshots inside the Console is therefore not an option, and in the Help Center only
  after legal review, vendor by vendor.
* **Recommendation:** original **schematic step frames** (option a), generated deterministically from guide
  data as light and dark SVG files of about 1 KB gzipped each, plus **screenshots of our own Console** for the
  "paste it here" step (option b, the existing screenshot pipeline), plus one **official vendor link** per
  guide (option c). Real vendor screenshots (option d) stay out of the Console and are deferred for the Help
  Center. A prototype of three Elasticsearch frames rendered in both themes is in
  `20-prototype-schematic-{light,dark}.png` (the light one is
  [img/keyguide-schematic-prototype-light.png](img/keyguide-schematic-prototype-light.png)).
* **Budget:** zero bytes in the entry chunk (enforced by the existing first-paint test), one lazy chunk of
  roughly 6 to 10 KB gzipped for the guide panel and its data, images served as same-origin Help Center files
  through `docsAssetUrl` exactly as What's new figures already are. About 3 MB added to the 28 MB Help Center
  bundle for the first twenty guides.
* **Component:** a "Where do I find this?" trigger directly under the credential field (not at the bottom
  of the form) that expands in place into a numbered text list with a figure stepper, a Copy button on code,
  an official link, a lightbox for zoom, and a "Verified on" stamp. The steps are always text; the figure is
  supplementary.
* **First guides** (section 9, each checked against current official documentation): Elasticsearch
  read-only key, Elastic Cloud Hosted endpoint and key, the webhook receiver token and sender, VirusTotal,
  AbuseIPDB, abuse.ch Auth-Key, GreyNoise, OpenAI and Anthropic keys, Microsoft Entra and Google SSO, Azure
  Event Hubs, Splunk HEC (after a product decision), and OpenSearch and Wazuh indexer roles (written now,
  published when their read path lands).

## 1. Method and state changes

1. Searched the Console and backend for every credential hint: connector manifests (`help`, `help_link`,
   `help_code`, `setup_help`), enrichment manifests (`setup_steps`, `example`, `docs_url`), the Notifications
   `CHANNEL_META`, the Security page's SSO fields, Settings > Secret keys, and the wizard steps.
2. Dumped all 19 connector manifests and 38 enrichment manifests from the running Demo backend (read only).
3. Captured every surface in the Demo with Playwright at 1440 x 900, device scale 2.
4. Checked each vendor step against the vendor's current official documentation (section 14).
5. Built a small prototype of the recommended schematic frames and measured its size.

**State changes on the shared Demo:** sign-ins as the seeded Admin (one by API, several by browser), which
add sessions and sign-in audit rows; page views only. In every capturing browser, every non-GET API request
except sign-in was aborted in the browser before it reached the server, so no source, channel, SSO provider,
key or setting was saved. To reach the Add a source flow, which Demo Mode hides, the capture browser
rewrote two GET answers **in that browser only** (`/api/demo/status` read as off, and the `demo` flag of
each listed source read as false). The server was never told anything different. This is a research
technique, not something for the screenshot pipeline (section 10).

## 2. Inventory: every place that tells people where to find a credential

| # | Surface | Code | What it says today | Gaps | Shots |
|---|---|---|---|---|---|
| 1 | Add a source, Connect step (Elasticsearch, OpenSearch, Wazuh) | `webui/src/soc/sources/sections/ConnectionSection.tsx` (`READ_ONLY_KEY_HELP`), `fields.tsx`, `HelpTip.tsx` (`ConnectorFieldHelp`), manifests in `backend/app/connectors/{elastic,opensearch,wazuh}.py` | Inline field help; a (?) popover with the manifest `help_code` snippet and a "Learn more" link; a "How to create a read-only key" disclosure at the bottom of the form with a Dev Tools request | Disclosure below the fold, one-line JSON, no Copy, no Kibana UI path, no Elastic Cloud, wrong snippet for OpenSearch and Wazuh, conflicting snippet in the popover (F1 to F5) | 02, 03, 03b, 04, 05-opensearch-*, 05-wazuh-* |
| 2 | Add a source, Configure step (push receivers, queues, object stores) | same section; manifests in `backend/app/connectors/receivers/*.py` | Webhook and HEC: the token's `help_code` shows a header; S3: "Leave blank to use the host's IAM role" with an AWS IAM link; Kafka: a broker link | Event Hubs, Pub/Sub, RabbitMQ, Redis, MQTT, NATS, Kinesis, SQS have no hint at all; receivers do not say the token is one you create; HEC path mismatch (F3, F9 to F11) | 05-webhook-*, 05-hec-*, 05-s3-*, 05-kafka-connect, 05-azure_event_hub-connect, 05-syslog-* |
| 3 | Source page > Configuration (saved source) | same `ConnectionSection` | Same as #1; Demo sources read-only | Same as #1 | 07 |
| 4 | Setup wizard: Data sources and AI runtime | `webui/src/soc/sources/add/WizardSourceFlow.tsx` (shares `AddSourceSteps`), `webui/src/soc/pages/wizard/RuntimeReviewSteps.tsx` | Data sources: as #1. AI runtime: "Default runtime for GPT-5.6 Luna ..."; nothing about where to get an OpenAI or Anthropic key | No key location, no "shown once" warning (F13) | repo `docs/assets/screenshots/install-04b-connect.webp`, `install-05-setup-ai-runtime.webp` (the wizard was not relaunched on the shared Demo) |
| 5 | Settings > Integrations > Enrichment, provider sheet | `webui/src/soc/components/EnrichmentProvidersEditor.tsx` (`ProviderSheet`), manifests in `backend/app/enrichment/providers/*.py` | "How to set up" ordered list, free tier, example, "Provider docs" link, key field with a one-line hint | Text only; abuse.ch steps wrong; VirusTotal licence caveat missing (F6, F7) | 08, 09-enrichment-* |
| 6 | Settings > Secret keys | `webui/src/soc/pages/settings/keys.tsx` | One line per key ("Optional alternate runtime for Claude models.") | No location for any key; AbuseIPDB and VirusTotal duplicated with the enrichment sheet (F13) | 10 |
| 7 | Models > Providers | `webui/src/soc/pages/Models.tsx` (`ProvidersGrid`) | Configured or Not set; points to Settings > Secret keys | No guidance | 11 |
| 8 | Alerting & notifications, channel card | `webui/src/soc/components/NotificationsEditor.tsx` (`CHANNEL_META`) | A (?) "Secret help" popover per channel type, plus notes for Resend and SES | Teams copy describes a retired mechanism (F8); no pictures | 13, 15, 16-channel-resend, 16-channel-resend-help |
| 9 | Single sign-on & policy, provider card | `webui/src/soc/pages/Security.tsx` | "The OIDC client ID your identity provider issued."; Callback URL with Copy | No location for Client ID, tenant or secret; no "shown once" (F12) | 14, 17, 17b |

The backend also carries a curated Markdown `setup_help` for every connector
(`backend/app/connectors/base.py`, with generated defaults from `registry.py::_default_setup_help`), but the
Console only declares the field (`webui/src/lib/types.ts`) and renders it nowhere (F3).

## 3. Findings

Severity is about what a person following the hint would experience. Each has the file to change.

| Id | Severity | Finding | Evidence | Where |
|---|---|---|---|---|
| F1 | High | The Elasticsearch Connect step shows **two different key requests at once**: the API key (?) popover (manifest `help_code`) names the key `tlsoc-readonly` with role `tlsoc_ro` on `all-logs-*`; the "How to create a read-only key" disclosure names it `agentic-soc-read` with role `agentic_soc_read` on `logs-*`. The popover's version mints compatibility-prefixed names in the customer's own cluster, which the naming contract forbids. | shot 04 | `backend/app/connectors/elastic.py` manifest `es_api_key.help_code`; `webui/src/soc/sources/sections/ConnectionSection.tsx` |
| F2 | High | OpenSearch and Wazuh show the Elasticsearch-only `POST /_security/api_key` disclosure, because `manifestIsElasticFamily` keys on the `es_url` field. Their own field help says HTTP basic auth (`user:password`) works, but the driver sends an Elasticsearch `ApiKey` header and Test connection answers "this backend reads Elasticsearch only" (D37). Three contradictory messages on one form. | shot 05-opensearch-connect | `webui/src/soc/sources/draft.ts`, `backend/app/connectors/{opensearch,wazuh}.py`, `backend/app/engine/source_test.py` (`not_elasticsearch`), `docs/sources/pull.md` |
| F3 | Medium | The per-connector `setup_help` guides (19 manifests) are not rendered anywhere since Round 19 retired the SourceEditor. Eight queue and object-store connectors now show no hint at all (Event Hubs shows two bare fields, "Connection string" and "Event Hub name"). | shot 05-azure_event_hub-connect | `webui/src/lib/types.ts` (declared only) |
| F4 | Medium | The disclosure sits at the bottom of the Connect step, under the CA certificate and the TLS switch, out of view at 1440 x 900; its request is one monospaced line in muted text without a Copy button; the popover's code block is clipped on the right ("privil"). | shots 02, 03, 04 | `ConnectionSection.tsx`, `HelpTip.tsx` |
| F5 | Low | Each field's help appears twice: as the inline description and again in the (?) popover. | shot 04 | `fields.tsx` (`description={f.help}` and `ConnectorFieldHelp`) |
| F6 | High | abuse.ch: the ThreatFox and MalwareBazaar API pages now say you **must** send an `Auth-Key`, and abuse.ch announced authentication mandatory from 30 June 2025. The URLhaus, ThreatFox and MalwareBazaar manifests say "keyless, ships enabled" and treat the key as optional rate relief. Lookups can fail while the sheet says nothing is needed. | sources 14.3 | `backend/app/enrichment/providers/abusech.py` |
| F7 | Medium | VirusTotal ships enabled and tells people to "copy the free public API key". VirusTotal's terms: the Public API cannot be used in commercial products or services, nor in business workflows that do not contribute new files. A guide must say this and point business users to Premium. | sources 14.3 | `backend/app/enrichment/providers/virustotal.py` |
| F8 | High | Microsoft Teams channel: the copy asks for "A Teams channel Incoming Webhook URL" and the backend posts a legacy `MessageCard`. Microsoft retired Office 365 Connectors in Teams (Incoming Webhook included) between 18 and 22 May 2026 (MC1181996); the replacement is a Workflows webhook taking Adaptive Cards. Deliveries from new and old configurations likely fail. Needs a live-tenant check and a product change, not a guide. | sources 14.5 | `backend/app/notifications/webhook.py` (`TeamsChannel`), `NotificationsEditor.tsx` |
| F9 | Medium | Splunk HEC receiver: stock HEC clients post to fixed paths (Fluent Bit's `splunk` output to `/services/collector/event`; a universal forwarder's `[httpout]` appends its own path), while Agentic SOC serves `POST /api/ingest/<source-id>`. The HEC manifest's `setup_help` is the webhook's text ("Connect a Webhook (HTTP push)") and its token example shows `Authorization: Bearer`. A guide cannot fix the path: decide between a HEC-compatible alias route and documenting generic HTTP outputs or a proxy rewrite. | sources 14.4 | `backend/app/connectors/receivers/webhook.py` (`HECReceiver`), `backend/app/api/routes.py` (`/ingest/{source_id}`) |
| F10 | Low | Webhook and HEC show a "URL path" field defaulting to `/webhook` that no code reads; the real address is `/api/ingest/<source-id>`, shown only after save. | shot 05-webhook-connect | `webhook.py` config field `path` |
| F11 | Low | Receiver tokens are chosen by the operator, but nothing says so and there is no "Generate a token" button; people look for a vendor page that does not exist. | shot 05-webhook-connect | `fields.tsx` |
| F12 | Medium | SSO: no hint where the Client ID, tenant and secret come from, nor that Entra shows the secret Value once (copy Value, not Secret ID) and Google shows a new client secret once since June 2025. | shot 17 | `webui/src/soc/pages/Security.tsx` |
| F13 | Medium | Settings > Secret keys and the wizard's AI runtime step say nothing about where to get OpenAI or Anthropic keys; AbuseIPDB and VirusTotal keys are editable both here and in the enrichment sheet, with different help. | shots 10, wizard repo shot | `keys.tsx`, `RuntimeReviewSteps.tsx` |
| F14 | Low | Elastic Cloud traps a guide must steer around: Kibana's Help > Connection details > API key shortcut creates a key with the user's own privileges (an admin's key is refused by the D9 check, `422 source_key_too_powerful`); Elastic Cloud API keys (organisation keys) are not Elasticsearch API keys; a Cloud ID is not an endpoint URL. | sources 14.1 | guide content |
| F15 | Low | A Help Center example host uses the compatibility prefix (`tlsoc.example.com`). | `docs/sources/http-syslog.md` | docs |
| F16 | Low | The AWS "Access key id" (?) popover covers the "Session token" label beneath it. | shot 05-s3-help-1 | `HelpTip.tsx` placement |
| F17 | Low | AbuseIPDB key link goes to `/account/api`; the current docs name `/account/api/keys`. | sources 14.3 | `backend/app/enrichment/providers/abuseipdb.py` |

## 4. What images are possible and lawful

### 4.1 The legal picture (not legal advice; the maintainer should confirm)

* A vendor console's interface is the vendor's copyrighted work, and the vendor's name and logo are
  trademarks. Taking a screenshot does not transfer rights; whether an inclusion is permitted depends on the
  vendor's published permission, the licence of any documentation it comes from, and local fair use or fair
  dealing law, which differ by country.
* **Microsoft** publishes conditions for screenshots in documentation, and two of them rule out the Console:
  "Don't place screenshots in your own product's user interface" and "Don't crop out or reuse parts of a
  screenshot"; it also requires the line "Used with permission from Microsoft." (sources 14.6).
* **Google** says unaltered screenshots of some surfaces (the homepage and search results) may be used for
  instructional purposes without asking, with no superimposed graphics; the guidance is written around
  Search and print, not the Cloud console, so numbered callouts drawn on a Google Cloud screenshot are not
  clearly covered (sources 14.6).
* **Elastic** publishes no screenshot permission that this research could find; Kibana is a registered mark.
* **Documentation licences** differ: the OpenSearch documentation site is Apache-2.0, which would allow
  reuse with attribution, but whether its images carry the same licence was not confirmed; Wazuh's
  documentation licence could not be confirmed (GitHub access to those repositories is not enabled for this
  session).
* Copying images from vendor documentation is excluded by the brief and by the above.
* **Our own Console** is Apache-2.0 (Round 16), so screenshots of it are ours to ship.
* **Original illustrations** that depict a vendor screen schematically, with factual menu names in plain
  text and no vendor artwork or logos, are our own work. They must stay abstract (a window, a menu list, a
  form), not traced copies of a vendor layout, and be labelled as schematic.

### 4.2 Options assessed

| Option | What | Lawful | Faithful | Theme | Size | Maintenance | Air-gapped | Verdict |
|---|---|---|---|---|---|---|---|---|
| a | Original illustrated step frames (SVG), vendor screen drawn schematically, numbered callouts | Yes (own work, no logos) | Medium: shows where, not exactly what | Both, generated | About 1 KB gzip per frame | Edit data, regenerate; review each release | Works | **Use**, generated from data (4.3) |
| b | Screenshots of our own Console where the key is pasted or the address is copied | Yes (Apache-2.0) | Exact | Both, captured | 40 to 120 KB WebP per crop | Existing pipeline retakes them | Works | **Use** for the destination step and receiver addresses |
| c | Links to official vendor docs with deep anchors | Yes | Exact and current | n/a | 0 | Link rot; anchors change | Fails offline | **Use** on every guide, never the only content |
| d | Real vendor screenshots captured on a maintainer machine with accounts | Vendor by vendor; Microsoft forbids in-product use | Exact for one version and one theme | One theme (the vendor's) | 100 to 250 KB each | Retake per vendor release; needs accounts and licences | Works | **Not in the Console.** Help Center only, later, after legal review, with per-image licence notes |
| e | Hot-linking vendor documentation images | No (and it leaks the viewer to the vendor's CDN) | Exact | n/a | 0 | Breaks silently | Fails | **Never** |

### 4.3 Why generated schematic frames

A hand-drawn SVG per step would drift in style and is costly to keep in two themes. Generating frames from
a small data description (a window with a path, an optional menu with one highlighted item, form rows,
code, notes, buttons, numbered callouts) gives one visual grammar for every vendor, two themes for free,
exact control of contrast, and a diff-able source: when a vendor renames a menu, one line of data changes
and the generator rewrites both files.

The prototype (a `frames.py` script in the research area, not for the repository as is) produced three
Elasticsearch frames: 2,248, 2,848 and 1,778 bytes, **858 to 1,067 bytes gzipped** each, light and dark
([img/keyguide-schematic-prototype-light.png](img/keyguide-schematic-prototype-light.png), `...-dark.png`). Lessons from the prototype for the real
generator:

* Size the frame height to its content; a fixed 420 px height left empty bands.
* Set `xml:space="preserve"` (or `white-space: pre`) on code lines; the prototype lost its JSON indentation.
* An SVG loaded through `<img>` cannot use the page's web fonts, so lay text out with generous widths and a
  system font stack, and never depend on measured text width for a callout position.
* Keep the "Schematic, not a screenshot" mark small in a corner, and give every frame `<title>` and `<desc>`.
* Read the palette from `webui/src/styles/theme.css` at generation time and check the callout colour against
  both backgrounds with the existing contrast gate, so a token change regenerates the frames.

## 5. Recommendation

1. Fix F1, F2, F3, F6, F8 and F9 first (section 11, work items). Pictures must not illustrate wrong steps.
2. Add **guide data** for each credential (section 8), with a verified-on stamp and an official link.
3. Generate **schematic frames** (option a) and the Help Center pages from that data with one deterministic
   stdlib script with `--check` in CI.
4. Capture **our own Console** crops (option b) for the last step of each guide ("paste it here", "copy this
   address") through the existing `scripts/screenshots/` pipeline, in both themes.
5. Render guides in the Console with one lazy component placed directly under the credential field
   (section 7).
6. Do not ship vendor screenshots (option d) in this round. If the maintainer later wants real screenshots
   in the Help Center, add a local-only "vendor" scene to the pipeline with per-image licence notes, and only
   for vendors whose terms allow it after legal review.

## 6. Image budget

| Where | What | Estimate | Rule |
|---|---|---|---|
| Entry chunk | nothing | **0 B** | The guide trigger is a few hundred bytes inside components that are already lazy (the Add source flow, source page, Settings sections, the provider sheet). Add `soc/key-guides/` to the modules the first-paint test refuses in the entry (`webui/src/soc/__tests__/bundle-first-paint.test.ts`). |
| Lazy chunk `key-guides` | the panel, stepper, lightbox wiring and the generated guide JSON for about 20 guides | 6 to 10 KB gzip | Loaded on the first "Where do I find this?" click, through `React.lazy`. |
| Console JS chunks | images | **0 B** | Never `import` an image: Vite inlines imported assets under 4 KB as base64 into the importing chunk. Images are same-origin Help Center files through `docsAssetUrl`, as `webui/src/soc/whats-new/ReleaseFigure.tsx` already does. |
| Help Center bundle (28 MB today) | schematic SVG frames | 20 guides x 3 frames x 2 themes = 120 files x 2 to 3 KB, about 0.3 MB | At most 16 KB per SVG, checked by the generator. |
| Help Center bundle | our own Console crops (option b) | 20 guides x 2 themes x 40 to 80 KB WebP, about 2 to 3 MB | The pipeline's existing 250,000 B cap per file; a featured crop of the field region, not a full page. |
| Total added | | under 3.5 MB (about 12%) | A generator cap: 600 KB per guide, 4 MB for all guides. |

## 7. Component proposal

### 7.1 Placement

| Surface | Trigger | Panel |
|---|---|---|
| Add a source, Connect or Configure step, and source page Configuration | A text button **Where do I find this?** directly under the credential field (replacing the bottom `<details>`), and a **Show the steps** link inside the field's (?) popover | Expands in place under the field, full width of the form column. No nested sheet inside the modal task sheet. |
| Setup wizard, Data sources | Same, through the shared `AddSourceSteps` | Same |
| Setup wizard, AI runtime; Settings > Secret keys | A small **Where do I find this?** link under each key's description | Inline under the row (rows are narrow; a `SideSheet` of kind `inspector` is the fallback below 640 px wide) |
| Enrichment provider sheet | The guide replaces the "How to set up" list when the provider has one; otherwise the current list stays | Inline in the sheet |
| Notifications channel card | Under the secret field | Inline |
| SSO provider card | Beside Client ID, and a figure of where the Callback URL goes in the identity provider | Inline |

### 7.2 Anatomy

* Header: the guide's title, then "Verified on 22 Dec 2026 against Kibana 9" (from data) in muted text.
* The steps as a numbered `<ol>` of plain text, always present. Code is a block with **Copy**.
  Warnings ("Shown once", "Not for commercial use") are a `Callout` of the warning tone.
* The figure for the selected step: `Step 2 of 4`, **Previous** and **Next**, and the step list items are
  buttons that select a step. On phone width the stepper is replaced by each figure under its own step.
* The figure is a `<figure>` with an enlarge button and a Radix `Dialog` lightbox, the `ReleaseFigure`
  pattern: width and height attributes from the file so nothing shifts, eager for the first figure, lazy
  after, and a missing file collapses to the caption.
* Footer: the official link with the publisher's name ("Elastic documentation") and an external-link icon,
  and **Open in Help Center** for the same guide.
* An optional **Generate a token** button on receiver token fields (F11), using `crypto.getRandomValues`
  (32 bytes, base64url), filling the field once, never stored by the Console beyond the existing write-only
  secret path.

### 7.3 Interaction, motion and loading

* The expand is a height transition of 150 ms with CSS only (no `motion` import), none under reduced motion.
* Changing steps crossfades the figure in 120 ms; the figure box keeps its aspect ratio so the layout never
  moves; focus stays on the Next button.
* While the lazy chunk loads, a fixed-height skeleton the size of the panel's first step holds the place
  (the existing delayed loading grammar).

### 7.4 Accessibility

* The text steps carry everything; a figure never holds information the text lacks.
* Every figure has alt text written for intent ("The API keys page with Create API key at the top right of
  the list"), and the SVG files carry the same `<title>` and `<desc>`.
* Callout numbers match lettered points in the step text ("1 Name, 2 Privileges, 3 Create"); colour is never
  the only cue.
* The trigger has `aria-expanded` and `aria-controls`; the step position is announced politely
  ("Step 2 of 4"); Previous and Next are buttons; the lightbox returns focus to its trigger.
* Figure text renders at 11 px or more at the panel's display width (the REL-D32 rule the screenshot
  pipeline already enforces); callout colours pass the contrast gate in both themes.

### 7.5 Theme and zoom

* Two files per frame (`-light.svg`, `-dark.svg`) chosen with `useTheme()`, like `ReleaseFigure`. In the Help
  Center, MkDocs Material's `#only-light` and `#only-dark` suffixes, already used by What's new.
* SVG stays crisp at any zoom; the lightbox opens up to 96 vw by 75 dvh; our own Console crops are 2x WebP.

## 8. Data model

### 8.1 Shape

```ts
interface KeyGuide {
  id: string;                       // "elasticsearch-read-key"
  applies_to: Array<{ kind: 'source' | 'enrichment' | 'model' | 'notification' | 'sso'; id: string }>;
                                    // source_type, provider name, secret key name, channel type, OIDC preset
  title: string;                    // "Create a read-only Elasticsearch API key"
  verified: { on: string; against: string };   // "2026-12-22", "Kibana 9 and the Elastic API keys page"
  status: 'ready' | 'held';         // held: written, not shown (OpenSearch and Wazuh until their read path lands)
  warnings?: string[];              // "The key is shown once."
  steps: GuideStep[];               // at most 8
  links: Array<{ label: string; href: string; publisher: string }>;  // official https documentation only
}
interface GuideStep {
  text: string;                     // plain text; `code` spans only; at most 600 characters
  code?: { language: 'json' | 'bash' | 'yaml' | 'text'; body: string };
  figure?:
    | { kind: 'schematic'; frame: string; alt: string }      // generated: docs/assets/guides/<id>/<frame>-{light,dark}.svg
    | { kind: 'console'; shot: string; alt: string };        // a scripts/screenshots manifest id, both themes
}
```

### 8.2 Where it lives and how it flows

* Source of truth: `backend/app/guides/keys/<id>.toml`, package data like `backend/app/hunts/library/*.toml`,
  validated by a loader (no `<`, no raw URLs in text, links only `https` to an allowlist of vendor
  documentation hosts, length limits, every `applies_to` id exists in a manifest).
* Generator `scripts/build_key_guides.py` (stdlib, deterministic, `--check` in CI like
  `build_release_notes.py` and `build_hunt_usecases.py`) writes:
  1. `docs/assets/guides/<id>/<frame>-{light,dark}.svg` from the schematic descriptions;
  2. `docs/sources/keys/<id>.md` (or one page per category) for the Help Center;
  3. `webui/src/soc/key-guides/guides.gen.json` for the lazy chunk.
* No API change is needed: the Console maps a field to its guide by `applies_to`. Enrichment manifests keep
  `setup_steps` as the fallback; a backend test asserts that a provider with a guide and its `setup_steps`
  name the same page.
* Chat's product answers pick the new Help Center pages up through `scripts/build_app_knowledge.py`, so
  "where do I find my VirusTotal key" is answered at $0 from the same text.
* Plugin connectors (entry points) keep their `setup_help`; the Console renders `setup_help` as plain text
  for any connector without a guide, which also fixes F3.

## 9. Guides to create first

Steps were checked against the official documentation in section 14 on 22 December 2026. Menu names that
vary by vendor version are marked "verify at capture". Each guide ends with the same step: paste the value
into Agentic SOC and run Test connection (an option b screenshot).

### P1. Elasticsearch: a read-only API key (any self-managed or hosted cluster)

1. Sign in to Kibana as a user who may create API keys (cluster privilege `manage_own_api_key` or
   `manage_api_key`) and who can itself read the log indices: a key's privileges are the intersection of the
   role you give it and the creating user's own privileges. [14.1]
2. Open the API keys page (Stack Management, Security, API keys; or type "API keys" in the search) and choose
   **Create API key**. [14.1]
3. Name it `agentic-soc-read`, keep the type **User API key**, and set an expiry if your policy needs one
   (keys never expire by default). [14.1]
4. Set the privileges yourself (Kibana 8: switch on **Control security privileges**; newer releases: choose
   custom privileges; verify at capture) and paste:
   `{"agentic_soc_read": {"cluster": [], "indices": [{"names": ["logs-*"], "privileges": ["read", "view_index_metadata"]}]}}`,
   changing `logs-*` to your patterns. Agentic SOC needs nothing else; cluster `monitor` is optional.
5. Choose **Create API key** and copy the **Encoded** value at once: it is shown only once. It is the
   base64 of `id:api_key`, which Agentic SOC sends as `Authorization: ApiKey <encoded>`. [14.1]
6. Alternative for any version: run the same body as `POST /_security/api_key` in Dev Tools and copy
   `encoded` from the answer. [14.1]
7. Paste into **API key (read-only)**, then **Test connection**; Identity and Privileges confirm the key, and
   a key with more access is refused (`422 source_key_too_powerful`).

Figures: three schematic frames (prototype done) and one Console crop of the key field.

### P1. Elastic Cloud Hosted: endpoint and key

1. In the Elastic Cloud console open the deployment, **Manage**, then under **Application endpoints** choose
   **Elasticsearch** and copy the **Direct endpoint**; or in Kibana open Help, **Connection details**,
   **Endpoints**. That URL is the **Elasticsearch URL**; a public certificate needs no CA. [14.1]
2. Do not paste a **Cloud ID**: it is for Beats and Logstash; Agentic SOC needs the endpoint URL. [14.1]
3. Create the key in the deployment's Kibana as in P1. Do not use the Connection details **API key**
   shortcut: it creates a key with your own privileges (and a 90-day expiry), which Agentic SOC refuses for
   an administrator. [14.1, F14]
4. Do not use an **Elastic Cloud API key** from the organisation settings: it manages the Cloud
   organisation and cannot read a hosted deployment's Elasticsearch. [14.1]

Serverless projects use their own project API keys and were not tested with Agentic SOC; leave them out of
the first guide.

### P1. Webhook receiver: your own token and your sender

1. A webhook token is a secret **you create**; no vendor issues it. Use **Generate a token** (7.2) or
   `openssl rand -base64 32`.
2. Choose Authentication **bearer**, paste the token, and save the source.
3. Copy the **Address** the saved source shows (`/api/ingest/<source-id>` on this Console's origin).
   (Console crop.)
4. Point the sender at it with `Authorization: Bearer <token>`: for example Fluent Bit's `http` output with a
   `header Authorization Bearer <token>` line, Logstash's `http` output, or Vector's `http` sink (exact
   snippets to be validated against each tool's current reference before publishing). HMAC senders sign the
   exact body with the shared secret in the signature header.
5. Open the source's Test tab: the receiver checks show the first delivery.

### P1. Enrichment: VirusTotal

1. Sign in to VirusTotal and open your API key page (`virustotal.com/gui/my-apikey`). [14.3]
2. Copy the key and paste it into the VirusTotal sheet's key field.
3. Warning to show: the Public API allows 4 requests a minute and 500 a day, and **may not be used in
   commercial products or services, or in business workflows that do not contribute new files**; a business
   SOC needs the Premium API. [14.3, F7]

### P1. Enrichment: AbuseIPDB

1. Create a free account and open **API keys** (`abuseipdb.com/account/api/keys`). [14.3]
2. Create a key and copy it (sent as the `Key` header). The free Individual plan allows 1,000 checks a day,
   reset at midnight UTC. [14.3]

### P1. Enrichment: abuse.ch Auth-Key (URLhaus, ThreatFox, MalwareBazaar), after F6

1. Sign in at `auth.abuse.ch` with an X, LinkedIn, Google or GitHub account. [14.3]
2. Connect at least one more sign-in provider as a backup, then **Save profile**. [14.3]
3. In the **Optional** section, generate an **Auth-Key** and copy it. One key serves URLhaus, ThreatFox and
   MalwareBazaar, sent as the `Auth-Key` header. [14.3]

### P1. Enrichment: GreyNoise Community

1. Create a free account and open the account's API key page (`viz.greynoise.io/account/api-key`), then
   **View API Key**. [14.3]
2. Copy the key (sent as the `key` header). Free accounts get 50 searches a week shared between the
   Community API and the Visualizer; confirm the current figure on the page. [14.3]

### P1. AI runtime: OpenAI and Anthropic keys (wizard, Secret keys)

* OpenAI: in the API platform, choose the project, open **API keys**, **Create new secret key**; choose
  **Restricted** permissions if your policy asks for least privilege; copy it at once, it cannot be viewed
  again. [14.2]
* Anthropic: in the Claude Console open **Settings**, **API keys** (`platform.claude.com/settings/keys`),
  **Create key**, name it and choose its expiry (fixed after creation); the full key is shown once. Admin keys
  cannot call the Claude API. [14.2]

### P2. Microsoft Entra ID SSO

1. In the Microsoft Entra admin center (at least Application Developer), **Entra ID**, **App registrations**,
   **New registration**; name it, choose **Single tenant only** unless you need more, and add a **Web**
   redirect URI equal to Agentic SOC's **Callback URL** (Console crop). [14.5]
2. On **Overview**, copy the **Application (client) ID** into **Client ID** and the **Directory (tenant) ID**
   into **Tenant**. [14.5]
3. **Certificates & secrets**, **Client secrets**, **New client secret**, choose an expiry (24 months at most,
   under 12 recommended), **Add**, and copy the **Value** (not the Secret ID): it is never shown again.
   [14.5]

### P2. Google SSO

1. In the Google Auth Platform, **Clients**, **Create client**, type **Web application**. [14.5]
2. Under **Authorized redirect URIs** add Agentic SOC's Callback URL (HTTPS, no wildcards). [14.5]
3. **Create**, then copy the Client ID and the client secret at once: since June 2025 a new client's full
   secret is shown only at creation. Changes can take minutes to hours to apply. [14.5]

### P2. Azure Event Hubs connection string

1. In the Azure portal open the Event Hubs namespace, then **Event Hubs** under **Entities**, and the event hub
   Agentic SOC reads. [14.4]
2. **Shared access policies**, add a policy with **Listen** only (an event hub has no default policy; avoid
   the namespace's `RootManageSharedAccessKey`, which can manage everything). [14.4]
3. Select the policy and copy **Connection string-primary key**; it ends with `EntityPath=<event hub>`.
   [14.4]

### P2. Splunk HEC receiver (after the F9 decision)

Write after the product decision. If Agentic SOC adds a HEC-compatible path, the guide becomes "set the HEC
token in your forwarder's output" (Fluent Bit `splunk` output `splunk_token`, universal forwarder
`[httpout]` `httpEventCollectorToken` and `uri`, host and port only). [14.4] If not, the guide must say to
use a generic HTTP output (webhook guide) or a reverse-proxy rewrite.

### P2, held. OpenSearch read-only role and user (publish when the read path lands, F2)

1. OpenSearch Dashboards, **Security**, **Roles**, **Create role** named `agentic-soc-read`: cluster
   permission `cluster_composite_ops_ro`, index pattern `logs-*`, index permission `read` (covers search,
   get, field mappings and resolve index). [14.1]
2. **Security**, **Internal users**, **Create internal user**. [14.1]
3. **Roles**, `agentic-soc-read`, **Mapped users**, **Manage mapping**, add the user, **Map**. [14.1]
4. Never use `all_access` or an administrator. The connector must first learn basic authentication; today
   the credential field is sent as an Elasticsearch API key.

### P2, held. Wazuh indexer read-only user (publish with OpenSearch)

1. Wazuh dashboard, menu, **Indexer management**, **Security**, **Internal users**, **Create internal user**.
   [14.1]
2. **Roles**, create a role on `wazuh-alerts-*` with `read`, or use the indexer's built-in read role for
   alerts where your version has it (verify at capture); map the user under **Mapped users**,
   **Manage mapping**. Do not map it to `kibana_user`. [14.1]
3. The URL is the **indexer** (port 9200 by default), not the dashboard.

### P3 (after P1 and P2)

Kafka SASL credentials, AWS S3, SQS and Kinesis IAM read policies, Google Cloud Pub/Sub service accounts,
urlscan.io, Shodan, CrowdSec, OTX, Resend, Amazon SES SMTP credentials, Slack incoming webhooks and the
Microsoft Teams Workflows webhook (after F8). These were not verified against vendor documentation in this
pass.

## 10. Process and maintenance

* **Verified-on stamp.** Each guide records the date and what it was checked against; the generator warns
  (does not fail) when a guide is over 180 days old, and the release checklist re-verifies stale guides.
* **Links.** A maintainer script (`scripts/check_guide_links.py`, network, not in CI because CI egress is
  restricted) reports broken official links before a release.
* **Our own Console crops.** Add targets to `scripts/screenshots/manifest.json` in the **fresh** scene (Demo
  Mode hides Add a source, so the demo scene cannot take them), reusing its numbered callouts, privacy scan
  and WebP limits. Never use the browser-side rewriting this research used.
* **Vendor screenshots (later, optional).** A separate, local-only "vendor" scene in the pipeline, never in
  CI, never in the Console, one licence note per image, after legal review vendor by vendor.
* **Records.** The guides are a user-facing change: a What's new entry with screenshots, the Help Center
  pages, the console map and the knowledge corpus regenerated, per the Round 16 process rule.

## 11. Work items in order

1. F1: one snippet everywhere (`agentic-soc-read`, the patterns entered), generated from one constant; the
   manifest `help_code` stops minting `tlsoc_*` names. Small.
2. F2: OpenSearch and Wazuh show their own (held) guide or an honest "Reading this backend is not supported
   yet" line, not the Elasticsearch snippet; their field help stops promising basic auth until the connector
   supports it. Small.
3. F6: abuse.ch providers need the Auth-Key (off until a key is present, or a clear "needs key" state);
   check against the live API first. Medium.
4. F8: Teams channel moves to Workflows webhooks with Adaptive Cards; verify on a live tenant. Medium.
5. F9 and F10: decide the HEC path (alias route or documented proxy) and remove or wire the unused URL path
   field. Medium.
6. F3: render `setup_help` as plain text for connectors without a guide. Small.
7. Guide data loader, generator with `--check`, Help Center pages, CI step. Medium.
8. `key-guides` lazy component, the trigger in the seven surfaces, entry-chunk guard, tests. Medium.
9. P1 guides with frames and Console crops; P2 guides; records. Medium.
10. F4, F5, F11 to F17 polish (move the disclosure up, Copy buttons, no doubled help, Generate a token, SSO
    and AI key hints, popover placement, the docs host, the AbuseIPDB link). Small.

## 12. The 12 non-negotiables

* #1: every guide steers to the least privilege (`read` and `view_index_metadata`, a Listen-only policy, a
  read-only role), names the superuser and `kibana_system` as never, and the D9 key check stays the gate.
* #2, #3, #4, #5, #7: untouched; guides are static text and images; viewing them changes no record.
* #6: no model call. Chat answers from the regenerated Help Center corpus at $0.
* #8: untouched.
* #9: guide text is fixed, trusted UI copy, validated at load (no markup) and rendered as plain text; nothing
  log-derived enters a guide.
* #10: defaults unchanged; F6 may turn abuse.ch providers off until a key exists, which is the honest
  default.
* #11 and #12: no new storage of any kind (static files only), no new index, table or KV namespace, no new
  npm dependency (the component uses existing primitives; the generator is Python stdlib). Demo Mode works at
  $0: guides are static and appear in the enrichment, notification and SSO surfaces even in Demo.

## 13. Screenshots (2880 x 1800 unless noted)

| File | Shows |
|---|---|
| 01-add-source-picker.png | Add a source, Choose a connector |
| 02-elastic-connect.png | Elasticsearch Connect step: the disclosure is cut off at the bottom |
| 03-elastic-readonly-key-disclosure.png, 03b-...-crop.png | The disclosure opened: one-line JSON, no Copy |
| 04-elastic-key-field-popover.png | F1: the popover's `tlsoc-readonly` snippet and the disclosure's `agentic-soc-read` snippet at once; code clipped |
| 05-opensearch-connect.png, 05-opensearch-help-1.png | F2: OpenSearch with the Elasticsearch disclosure and basic-auth help |
| 05-wazuh-connect.png, 05-wazuh-help-1.png | Same for Wazuh |
| 05-webhook-connect.png, 05-webhook-help-1.png, 05-webhook-help-2.png | Receiver token, HMAC secret, the unused URL path field |
| 05-hec-connect.png, 05-hec-help-1.png, 05-hec-help-2.png | HEC with the webhook's Bearer example |
| 05-syslog-connect.png, 05-syslog-help-0.png | Syslog TLS fields |
| 05-s3-connect.png, 05-s3-help-1.png | S3: the IAM role hint; F16 popover overlap |
| 05-kafka-connect.png | Kafka SASL fields |
| 05-azure_event_hub-connect.png | F3: no hint at all |
| 06-sources-list.png | Sources in Demo Mode (no Add source) |
| 07-source-page-configuration.png | Saved Demo source, Configuration tab |
| 08-enrichment-list.png | Enrichment section |
| 09-enrichment-virustotal.png, -abuseipdb, -greynoise, -urlhaus | Provider sheets with "How to set up" |
| 10-settings-secret-keys.png | Secret keys: no locations |
| 11-models-providers.png | Models > Providers |
| 13-notifications.png, 15-add-channel.png, 16-channel-resend.png, 16-channel-resend-help.png | Notification channels and secret help |
| 14-security-sso.png, 17-sso-microsoft.png, 17b-sso-callback.png | SSO posture and a Microsoft provider card (not saved) |
| 20-prototype-schematic-light.png, 20-prototype-schematic-dark.png | The recommended schematic frames, prototype, both themes |

The wizard's AI runtime and Connect steps are in the repository already:
`docs/assets/screenshots/install-05-setup-ai-runtime.webp` and `install-04b-connect.webp`.

## 14. Sources

### 14.1 Log sources

* Elastic, Elasticsearch API keys (Kibana creation paths, privileges, expiry):
  https://www.elastic.co/docs/deploy-manage/api-keys/elasticsearch-api-keys
* Elastic, Create an API key (request body, `manage_own_api_key`, `encoded` = base64 of `id:api_key`, the
  intersection rule): https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-security-create-api-key
* Elastic, API key types (Elasticsearch, Serverless project, Elastic Cloud):
  https://www.elastic.co/docs/deploy-manage/api-keys
* Elastic, Get your Elasticsearch endpoint and API key; Find connection details:
  https://www.elastic.co/docs/solutions/search/set-up/api-key-and-endpoints ,
  https://www.elastic.co/docs/solutions/search/search-connection-details
* OpenSearch, Defining users and roles: https://docs.opensearch.org/latest/security/access-control/users-roles/
* OpenSearch, Default action groups: https://docs.opensearch.org/latest/security/access-control/default-action-groups/
* Wazuh, "Wazuh RBAC: how to create and map internal users" and indexer security (found through search;
  the page bodies were not fetched, so the Wazuh steps are marked "verify at capture"):
  https://documentation.wazuh.com/current/user-manual/kibana-app/wazuh-rbac.html ,
  https://documentation.wazuh.com/current/user-manual/wazuh-indexer/security.html ,
  https://wazuh.github.io/wazuh-indexer-plugins/ref/security/access-control.html

### 14.2 AI providers

* OpenAI, Assign API key permissions: https://help.openai.com/en/articles/8867743-assign-api-key-permissions
* Anthropic, Get an API key; API keys: https://platform.claude.com/docs/en/get-api-key ,
  https://platform.claude.com/docs/en/manage-claude/api-keys.md

### 14.3 Enrichment

* abuse.ch, Community First (authentication mandatory from 30 June 2025; how to get an Auth-Key):
  https://abuse.ch/blog/community-first/
* ThreatFox API ("you need to obtain an Auth-Key first"): https://threatfox.abuse.ch/api/
* MalwareBazaar API ("you must include the HTTP header Auth-Key"): https://bazaar.abuse.ch/api/
* URLhaus API: https://urlhaus.abuse.ch/api/
* VirusTotal, API overview and key page: https://docs.virustotal.com/reference/overview
* VirusTotal, Public vs Premium API (limits; no commercial use): https://docs.virustotal.com/reference/public-vs-premium-api
* AbuseIPDB, API documentation: https://docs.abuseipdb.com/
* GreyNoise, Getting started; Using the Community API; Authentication:
  https://docs.greynoise.io/docs/getting-started.md , https://docs.greynoise.io/docs/using-the-greynoise-community-api ,
  https://docs.greynoise.io/docs/authentication
* IPinfo, Developers (Lite endpoint, token location): https://ipinfo.io/developers

### 14.4 Push and queue senders

* Fluent Bit, Splunk output: https://docs.fluentbit.io/manual/pipeline/outputs/splunk
* Splunk, Configure forwarding with outputs.conf (`[httpout]`):
  https://help.splunk.com/en/splunk-enterprise/forward-and-process-data/universal-forwarder-manual/10.6/forward-data/configure-forwarding-with-outputs.conf
* Microsoft, Get an Event Hubs connection string: https://learn.microsoft.com/en-us/azure/event-hubs/event-hubs-get-connection-string

### 14.5 Identity and notifications

* Microsoft, Register an app in Microsoft Entra ID: https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app
* Microsoft, Add and manage app credentials: https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials
* Google, Manage OAuth clients (Create client, redirect URIs, secret shown once):
  https://support.google.com/cloud/answer/15549257
* Microsoft, Retirement of Office 365 connectors within Microsoft Teams:
  https://devblogs.microsoft.com/microsoft365dev/retirement-of-office-365-connectors-within-microsoft-teams/
* Microsoft 365 Message Center MC1181996 (final timeline, 18 to 22 May 2026): https://mc.merill.net/message/MC1181996

### 14.6 Image permissions

* Microsoft, Use of Microsoft copyrighted content (screenshots: no use in your own product's UI, no
  cropping, "Used with permission from Microsoft."):
  https://www.microsoft.com/en-us/legal/intellectualproperty/permissions/default
* Google, Permissions for Google brand features and screenshots: https://about.google/brand-resource-center/guidance/ ,
  https://about.google/brand-resource-center/products-and-services/search-guidelines/
* Elastic, documentation style guide (screenshots are costly to maintain in rapid releases):
  https://www.elastic.co/docs/contribute-docs/style-guide/ui-writing

## 15. Open questions for the maintainer

1. F9: should Agentic SOC serve a HEC-compatible path (for example `/services/collector/event` mapped to a
   HEC source), or should the HEC guide document generic HTTP outputs and a proxy rewrite?
2. F6: turn the three abuse.ch providers off until an Auth-Key exists, or keep them on and show "Needs key"?
3. F8: can someone with a Microsoft 365 tenant confirm the Teams channel no longer delivers, before the
   Workflows rework is scheduled?
4. Is a legal review of vendor screenshots wanted at all, or should the Help Center stay schematic-only?
5. Guide data in the backend package (recommended, for validation and chat knowledge) or under `docs/`?
