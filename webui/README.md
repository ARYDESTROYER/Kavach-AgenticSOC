# Agentic SOC Console (`webui/`)

A self-hosted single-page app (Vite + React 18 + TypeScript + Tailwind CSS +
shadcn-style primitives on Radix UI, **not** `@elastic/eui`) for the
vendor-agnostic Agentic SOC API. This **is** the primary UI (the
legacy Kibana plugin is archived, see [`../archive/README.md`](../archive/README.md)):
the browser talks to the FastAPI backend **directly**, with no Kibana and no
in-Kibana proxy in the loop.

## What's here

- **First-run setup** (`src/soc/pages/Wizard.tsx`): four steps, Choose your workspace,
  Connect data sources, Connect an AI runtime, and Review and launch. The sources step uses
  the same Add a source flow as the Sources page (`src/soc/sources/add/`): pick a connector
  from `GET /api/connectors`, fill in the form its manifest describes, run Test connection,
  then save (the source and its secret values in one write to `POST /api/sources`; secrets
  are never echoed back). The AI runtime step takes Anthropic, OpenAI and embedding keys;
  other providers' keys are added later in Settings, and the model for each role on the
  Models page. Without a key the default models can call, the AI agent investigates nothing:
  new cases wait for a person as Needs human review. Review and launch reads "Ready for live
  triage" only when an enabled source exists and the default models can be called
  (`ai_runtime_ready` from `GET /api/setup/status`). The wizard opens by itself while setup
  is not complete, and Settings can run it again.
- **Sources** (`src/soc/pages/Sources.tsx`): every source with its status, newest event and
  last test. Each source opens its own page (`src/soc/sources/SourcePage.tsx`) with its
  overview, configuration, Test connection, events, feeds, fields and history.
- **Settings** (`src/soc/pages/Settings.tsx` and `src/soc/pages/settings/*`): the
  preferences in a data-driven section registry, write-only secrets, Health, and "Re-run
  setup wizard".
- **The rest of the Console**: the Cyber Defence Center and the Dashboards library,
  Standup, Cases and Case Manager, Campaigns, Logs, Chat, Entity investigation, Reports,
  Hunts, Approvals, the Knowledge corpus, Runbooks, Operator memory, Agent personas,
  Metrics, Team activity, Agent effectiveness, Cost, Models, Baseline, Jobs, Inbox, What's
  new, Audit log, Auto-tuning, Users, Roles and the Help Center.

`src/soc/registry.tsx` (`FEATURES[]`) is the single source of truth for navigation: it
derives the navigation rail, the router and the command palette from one typed table,
gated per feature by role-based access.

Connector forms are driven by each connector's manifest (`auth_fields` and
`config_fields`), so any source the backend advertises can be configured without code for
that connector in the Console.

## Authentication

Login, 6-role RBAC (+ operator-defined custom roles), MFA (TOTP), and OIDC SSO
are **built into this app**, not something you bring yourself. Auth is
**default OFF** (the no-auth "everyone is super_admin" mode is the out-of-the-box
experience); set `TLSOC_AUTH_ENABLED=true` on the backend to turn on the login
screen and enforce RBAC. See `SECURITY.md` for the full model.

## Develop

```bash
cd webui
npm install
npm run dev          # serves on http://localhost:5173, proxies /api -> :8088
```

Point the dev proxy at a different backend with `BACKEND_URL`:

```bash
BACKEND_URL=http://my-backend:8088 npm run dev
```

Run the backend in another terminal:

```bash
cd ../backend && . .venv/bin/activate && uvicorn app.main:app --port 8088
```

## Build

```bash
cd webui
npm run build        # the Help Center bundle, then tsc --noEmit and vite build into dist/
npm run typecheck    # type check only
npm run preview      # preview the production build
```

The build emits a static `dist/` you can serve from any web server behind a
reverse proxy that forwards `/api` to the FastAPI backend.

## Test

```bash
cd webui
npm run test:strict   # unit/component tests; rejects stderr and captured console output
npm run lint -- --max-warnings=0
```

`npm run build` + `npm run test:strict` + zero-warning lint must all be clean before a
commit touching `webui/` (see `AGENTS.md` §7/§8).

## Production (Docker)

The container path bundles the build + an nginx that serves the SPA and
reverse-proxies the API: the browser only ever calls **relative** `/api/*` paths,
so it never needs to know the backend's address (no CORS, no Kibana proxy):

- **`webui/Dockerfile`**, multi-stage: `node:22-alpine` runs `npm ci` +
  `npm run build`, then `nginx:1.27-alpine` serves `dist/`.
- **`webui/nginx.conf`**: `location /api/` proxies to `http://tlsoc-backend:8088`
  (300s timeouts for long LLM investigations; a separate unbuffered
  `location /api/events` handles the live SSE stream); everything else falls back
  to `index.html` (SPA routing); hashed assets are long-cached, while
  `/release.json` and `/index.html` use no-store semantics.

The build emits `/release.json` with the immutable Console version, channel, commit,
and build time. On a supported, bootstrapped PostgreSQL Compose deployment, the top
bar may offer a newer Stable candidate. Mutable branch observation is discovery only:
confirmation stays blocked until the private update supervisor verifies the signed
release plan, digest-pinned images, compatibility, backup capacity, and local runtime
preconditions. Known unsaved drafts also block confirmation. The browser submits only
opaque release, preflight, and idempotency identifiers; it never receives Docker
authority, registry credentials, host paths, commands, Compose fragments, or image
references.

The supervisor owns pull, verified backup, backend/Web replacement, readiness and
identity checks, durable progress, and automatic in-flight rollback. After success,
the Console rechecks the manifest, backend identity/readiness, and `/index.html`
before reloading the current hash route. A compatibility fallback still activates a
healthy coherent pair that an external deployment system already installed. See
[`docs/operations/upgrades.md`](../docs/operations/upgrades.md) for the one-time
pre-supervisor/source-built to v0.2.1 bootstrap, the Console update from a bootstrapped
0.2.0, supported topology, lifecycle wrapper,
and post-success image-only rollback boundary.

The immutable `v0.1.10` and `v0.1.11` tags are superseded, non-installable
failed-publication records and must never be used for bootstrap. Version 0.1.12
completed the signed/public release but is bootstrap-blocked by its asymmetric
legacy installed-identity comparison and is also unsupported. Version 0.2.1 is actionable only after
its own complete signed/public release evidence, canonical acceptance and supervisor
preflight verify.

The supported single-container supervisor cannot retain the previous Web container's
hashed assets: it force-recreates the service, so open tabs can briefly miss an old
lazy-loaded chunk before they accept the new release. Save drafts before updating and
reload on a chunk miss. Production sites that require uninterrupted old-asset serving
must use an operator-owned retained-artifact or blue-green deployment outside the
one-click profile.

The agnostic stack builds and runs this image as the `tlsoc-webui` service and
publishes it on **:8080**:

```bash
# from the repo root
./scripts/agentic-soc-compose.sh up -d --build
# then open http://localhost:8080
```

In production, terminate TLS at a reverse proxy in front of nginx. Application
auth (login/RBAC/MFA/SSO) is built in and optional (see above); see `SECURITY.md`
for the full threat model and hardening notes.

## Design system

The console shares one look end to end; reuse it rather than re-rolling styles:

- **Tokens**: `src/styles/theme.css`, CSS custom properties (dual light/dark),
  consumed through Tailwind. Semantic colours (severity/status/verdict) come from
  `src/soc/components/palette.ts`.
- **Primitives**: `src/ui/*`, shadcn-style wrappers over Radix UI (`button`,
  `card`, `dialog`, `select`, `tabs`, `table`, `tooltip`, `sheet`, …). Wrap them,
  don't fork them.
- **Cross-cutting catalog**: `src/design-system/*`, the public `LoadingState` /
  `LoadingGlyph` / `LoadingBar` feedback grammar, original theme-adaptive
  `SourceMark` assets, and the JSON-serializable `DESIGN_SYSTEM_CATALOG`. Import these from
  `@/design-system`; do not create page-local blocking loaders or source marks.
- **SOC-domain components**: `src/soc/components/*`, among them `PageContainer`,
  `PageHeader`, `KpiTile`/`StatCard`, `DataTable`, `EmptyState`, `RiskGauge`,
  `Can` (the RBAC guard), `ChatPanel`, and more.

The catalog is a future MCP/tooling input only; version 0.2.2 does not claim or ship
a design-system MCP server. See `docs/development/design-system.md` and `AGENTS.md`
§8 for the full contract.

## Notes

- No Kibana / `@kbn/*` imports: this is a fully standalone npm project, so new
  dependencies are a deliberate decision, not a constraint imposed by a host
  plugin (unlike the archived Kibana plugin).
- Theming: `src/soc/theme.tsx` (`ThemeProvider`/`useTheme`) drives Tailwind's
  dark-mode class + the CSS-variable tokens; a header toggle switches
  light/dark/system at runtime.
- The typed API client (`src/lib/api.ts`) centralizes error handling: non-2xx
  responses become `ApiError` carrying the backend's `detail`.
