---
title: Install Agentic SOC
description: Start the recommended Agentic SOC 0.2 evaluation stack and verify its public health checks.
---

# Install Agentic SOC

This guide applies to **Agentic SOC 0.2** and is for operators installing the recommended
self-contained evaluation stack. It runs PostgreSQL with pgvector, Redis, the Agentic SOC
API, and the nginx-served Agentic SOC Console. Your SIEM or event source remains separate
and read-only.

The install takes six steps: check out the source, prepare `.env`, start the stack, verify
the health checks, open the Console, and (when you are done) stop the stack. First-run
setup in the Console follows in [First-run setup](first-run.md).

## What the stack contains

`deploy/docker-compose.agnostic.yml` starts five containers on one Docker host. Only
ports `8080` (the Console) and `8088` (the API) are published to the host. Select the
diagram to open it full size.

<figure markdown="span">
[![Agentic SOC reference Compose deployment on one Docker host: a browser reaches tlsoc-webui (nginx) on published port 8080, which proxies /api to tlsoc-backend on port 8088 (also published for API clients and push senders). The backend uses tlsoc-postgres with the tlsoc-pgdata volume and tlsoc-redis, neither published, and connects out read-only to security sources, model providers and enrichment. The agentic-soc-updater supervisor alone mounts the Docker socket, talks to the backend over a private control.sock volume, and fetches signed releases only for an approved update.](../assets/architecture/deployment-light.svg#only-light) ](../assets/architecture/deployment-light.svg)
[![Agentic SOC reference Compose deployment on one Docker host: a browser reaches tlsoc-webui (nginx) on published port 8080, which proxies /api to tlsoc-backend on port 8088 (also published for API clients and push senders). The backend uses tlsoc-postgres with the tlsoc-pgdata volume and tlsoc-redis, neither published, and connects out read-only to security sources, model providers and enrichment. The agentic-soc-updater supervisor alone mounts the Docker socket, talks to the backend over a private control.sock volume, and fetches signed releases only for an approved update.](../assets/architecture/deployment-dark.svg#only-dark) ](../assets/architecture/deployment-dark.svg)
<figcaption>The reference Compose deployment.</figcaption>
</figure>

| Container | What it does |
| --- | --- |
| `tlsoc-webui` | nginx serves the Console and the bundled Help Center on port `8080` and proxies `/api/` to the backend. |
| `tlsoc-backend` | The FastAPI application: API, connectors, receivers, engines, and agents. It is also published on port `8088` for API clients and HTTP push senders. |
| `tlsoc-postgres` | PostgreSQL with pgvector. It holds the application state on the named volume `tlsoc-pgdata`. Not published. Files produced by background jobs, such as export downloads, stay inside the backend container and are lost when that container is replaced; see [Background jobs](../operations/background-jobs.md#downloadable-artifacts). |
| `tlsoc-redis` | The enrichment and deduplication cache, with no persistence. Not published. |
| `agentic-soc-updater` | The private update supervisor. It is the only container that mounts the Docker socket, and it applies only signed releases that an administrator approves. |

Receiver ports such as syslog `1514` bind inside the backend container. Publish only the
ones you configure. The container names keep their compatibility identifiers.

## Prerequisites

- Docker Engine or Docker Desktop
- Docker Compose v2 (`docker compose`, not the legacy `docker-compose`)
- Git, Bash, and Python 3 on the host: `scripts/agentic-soc-compose.sh` uses Bash and
  Python 3
- outbound network access for the image builds (base images and the Python and npm
  package registries) and for your model provider
- enough local capacity for five containers, three local image builds, and the state
  volume
- an OpenAI key for real investigations (fresh installs assign OpenAI GPT-5.6 Luna to
  every completion role), or an Anthropic key or a reachable OpenAI-compatible model if
  you will reassign the roles after setup
- a least-privilege credential if you plan to add a pull source

The deterministic demo does not require a provider key. See [Run the demo](demo.md)
when infrastructure and external model calls are not part of your evaluation.

## 1. Check out version 0.2

After its complete signed publication and canonical runtime acceptance succeed, use
the immutable `v0.2.1` Stable tag. Use `Testing` only for an explicitly unreleased
evaluation.

=== "Stable 0.2.1 (after acceptance)"

    ```bash
    git clone https://github.com/ARYDESTROYER/Kavach-AgenticSOC.git
    cd Kavach-AgenticSOC
    git checkout v0.2.1
    ```

=== "Testing (unreleased preview)"

    ```bash
    git clone --branch Testing https://github.com/ARYDESTROYER/Kavach-AgenticSOC.git
    cd Kavach-AgenticSOC
    ```

Keep a full clone (no `--depth 1`). The one-time updater bootstrap
(`scripts/bootstrap-updater.sh`) checks that the release tag's commit is contained in
`origin/main`, which a shallow single-branch clone does not have.

Accepted Stable source is on `main`. Pulling `main` gives you the current accepted
Stable source, not the next Testing candidate. A plain clone lands on the repository's
default branch, so check out `main` or the release tag explicitly (see
[Release channels](../releases/channels.md)). Repository protections
and required checks must still be verified independently. Do not create or move a
release tag locally.

Use `v0.2.1` only when its canonical GitHub Release, plan signature, public image
digests, and canonical PostgreSQL Compose runtime acceptance all verify. Otherwise use a
previously verified Stable release, or Testing only for an explicitly unreleased
evaluation.

??? note "Tags that are not installation sources (v0.1.4 to v0.1.12)"

    These immutable tags are publication records. They must never be used as
    installation sources.

    - `v0.1.4` and `v0.1.5`: their publication attempts stopped before a canonical
      signed plan and public GitHub Release existed.
    - `v0.1.6`, `v0.1.7`, and `v0.1.8`: these publications have signed, public
      artifacts but failed canonical bootstrap acceptance at different portability
      boundaries.
    - `v0.1.9`: the publication built, signed, and anonymously proved all three images,
      but its constrained supervisor could not traverse the runner-owned verification
      directory, and no GitHub Release or installable plan was published.
    - `v0.1.10`: the workflow timed out while its Web Console builder ran under target
      emulation. It has no installable GitHub Release or canonical signed plan.
    - `v0.1.11`: the workflow built, signed, anonymously proved, and verified all three
      images and the plan, but failed during post-verification cleanup before its
      canonical Release or assets were published.
    - `v0.1.12`: the release completed the entire signed, public publication, but
      canonical v0.1.1 bootstrap failed closed before application mutation because
      matching absent legacy state-schema labels were normalized asymmetrically.

??? note "What the 0.2.1 build carries"

    Version 0.2.1 changes no state schema, updater protocol, signed-plan schema, process
    privilege or frozen-base bytes, and keeps the `ARYDESTROYER/Kavach-AgenticSOC` update
    repository. Its updater moves to version 0.2.1, so a deployment bootstrapped on 0.2.0
    updates from the Console's **Update v0.2.1**, which also replaces the installed
    supervisor; a deployment still on v0.1.1 bootstraps once from the exact `v0.2.1` tag.
    It adds three key-value namespaces (`runbook_trials`, `source_tests` and `hunts`) and no
    SQL migration, index or table. See [Agentic SOC 0.2.1](../releases/0.2.1.md).

    It keeps what 0.2.0 brought: the writable updater trust cache and least-privilege
    verification assets, and only architecture-neutral Console builder work on
    BuildKit's native platform. The final nginx runtime remains target-platform-specific.
    It also restores the runner-owned verification fixture to private mode only after
    verifier exit, and folds in the never-tagged 0.1.13 legacy bootstrap correction. It
    changes no schema, protocol, privilege or frozen-base bytes. It does change the
    publisher identity: the repository is now `ARYDESTROYER/Kavach-AgenticSOC`, so set
    `AGENTIC_SOC_UPDATE_REPOSITORY=ARYDESTROYER/Kavach-AgenticSOC` in `.env` before you
    bootstrap. The project is licensed under Apache-2.0.

## 2. Prepare configuration

Run every command in this guide from the repository root.

```bash
cp .env.example .env
```

At minimum, set a database password and stable authentication secret. Enable the
built-in authentication layer for any shared evaluation:

```dotenv
TLSOC_PG_PASSWORD=<random-database-password>
TLSOC_AUTH_ENABLED=true
TLSOC_AUTH_JWT_SECRET=<stable-random-secret-at-least-32-bytes>

# Optional: an environment fallback administrator (see "Choose how the first
# administrator is created" below).
TLSOC_AUTH_ADMIN_USERNAME=admin
TLSOC_AUTH_ADMIN_PASSWORD=

# Fresh installs assign OpenAI GPT-5.6 Luna to every completion role, so set the
# OpenAI key. To use Anthropic or a local model instead, set its key (or register the
# model under Analytics → Models) and reassign the roles in Settings → General → Models.
TLSOC_ANTHROPIC_API_KEY=
TLSOC_OPENAI_API_KEY=
```

Generate random values with `openssl rand -hex 32`. Never commit `.env`.

What each variable does:

- `TLSOC_PG_PASSWORD`: always required. The PostgreSQL password; Compose refuses to
  start without it.
- `TLSOC_AUTH_ENABLED`: set `true` for any shared evaluation. Turns on sign-in, MFA,
  SSO, and sessions. Role enforcement is a separate setting, off by default (see
  [Choose how the first administrator is created](#choose-how-the-first-administrator-is-created)).
  The `.env.example` default is `false`.
- `TLSOC_AUTH_JWT_SECRET`: needed with authentication. The session signing key, 32
  bytes or more. Keep it stable: when it is blank, every session ends on each backend
  restart.
- `TLSOC_AUTH_ADMIN_USERNAME`: optional. The username of an environment fallback
  `super_admin`.
- `TLSOC_AUTH_ADMIN_PASSWORD`: optional. That administrator's password, hashed in
  memory at startup and never stored.
- `TLSOC_OPENAI_API_KEY`: recommended. The provider for the fresh-install GPT-5.6 Luna
  role defaults and embeddings.
- `TLSOC_ANTHROPIC_API_KEY`: optional. An alternate provider. Change the role
  assignments in **Settings → General → Models** to use it.
- `TLSOC_AUTH_COOKIE_SECURE`: set `true` when TLS terminates in front of the Console,
  so the session cookie is HTTPS-only.

Without a model provider key the Console still runs, but no investigation can call a
model: each cluster sent to investigation becomes a **Needs human** case whose
recommended action names the missing key, and nothing is closed automatically. The `$0`
mock model is used only by Demo Mode.

Leave `AGENTIC_SOC_UPDATE_REPOSITORY` at the value `.env.example` ships unless you
publish signed releases from your own fork. It names the repository whose signed
releases the update supervisor trusts, which is a separate identity from the clone URL.

### Choose how the first administrator is created

With authentication turned on (`TLSOC_AUTH_ENABLED=true`) and an empty user store, the
first screen at `http://localhost:8080` depends on the administrator password
(`TLSOC_AUTH_ADMIN_PASSWORD`) in `.env`:

| Administrator password | First screen |
| --- | --- |
| Set | **Create your admin account**. You create a named administrator in the browser. The environment administrator also works as a fallback sign-in. |
| Blank | The sign-in screen. The backend seeds the demonstration administrator `Admin` / `Admin@123`, and the sign-in page shows a hint with those credentials. Replace that account right after you launch setup, as [First-run setup](first-run.md#1-secure-the-administrator-account) describes. |
| Authentication off | No sign-in. The setup wizard opens directly. Use this only on an isolated workstation. |

For a shared deployment, set `TLSOC_AUTH_ADMIN_PASSWORD` to a unique value so the
demonstration account is never created, and choose a different username for your named
administrator. This needs no change to the Compose file, whose exact hash supervised
updates check. For other bootstrap options, see
[Authentication](../administration/authentication.md).

Role-based access is off by default. With authentication on and role-based access off,
every signed-in account is treated as Super admin, whatever role it was given; the
Console shows "Off: everyone is Super admin" under
**Settings → Security & access → Single sign-on & policy**. A Super admin turns it on
in **Settings → Security & access → Roles & permissions** with **Turn on role-based
access** (the Posture row's **Manage** opens it), or with `PUT /api/rbac`. See
[Turn on role-based access](../administration/users-rbac.md#turn-on-role-based-access).

If you put a TLS proxy in front of the Console, let it accept request bodies of at least
5 MiB (in nginx, `client_max_body_size 5m;`): a runbook draft save or import is one
request of up to 5 MiB and a case screenshot one of up to 3 MiB, and the default nginx
limit of 1 MiB refuses them with HTTP 413. The bundled Console proxy already allows them
on those paths.

!!! warning "Secrets entered later in the UI"

    In Agentic SOC 0.2, runtime-entered source, notification, SSO, and local-model secret
    values live in process memory. They must be re-entered after a backend restart.
    Environment or an external deployment secret mechanism is the durable boot-time
    path.

## 3. Validate and start

```bash
./scripts/agentic-soc-compose.sh config --quiet
./scripts/agentic-soc-compose.sh up --detach --build
./scripts/agentic-soc-compose.sh ps
```

What to expect:

1. `config --quiet` prints nothing when the Compose file and `.env` are valid. A
   missing `TLSOC_PG_PASSWORD` stops it with an error that names that variable.
2. `up --detach --build` builds three local images (the backend, the Console with its
   Help Center, and the update supervisor) and starts the stack. The first build
   downloads base images and packages, so it takes longer than later starts.
3. `ps` lists `tlsoc-postgres`, `tlsoc-redis`, `tlsoc-backend`, `tlsoc-webui`, and
   `agentic-soc-updater`. The Console container starts only after the backend reports
   healthy.

Open `http://localhost:8080` for a workstation evaluation. Terminate TLS at a trusted
ingress and set secure cookies before exposing the deployment beyond a trusted
network.

## 4. Verify the API

```bash
curl --fail http://localhost:8080/api/health/live
curl --fail http://localhost:8080/api/health/ready
curl --fail http://localhost:8080/api/health/build-info
```

- **Live** confirms the API process is running.
- **Ready** confirms the configured application-state store can serve requests. An
  unavailable dependency returns HTTP `503`.
- **Build info** reports the product version and build metadata without secrets.

??? example "Sample responses"

    These responses come from a 0.2.1 backend that keeps its state in memory, shown at the
    documented address (`127.0.0.1:8088`). Each is pretty-printed with `python3 -m json.tool`;
    `commit_sha` and `build_time` differ for every build:

    ```text
    $ curl -s http://127.0.0.1:8088/api/health/live | python3 -m json.tool
    {
        "status": "ok",
        "service": "tlsoc-agentic-triage",
        "version": "0.2.1"
    }

    $ curl -s http://127.0.0.1:8088/api/health/ready | python3 -m json.tool
    {
        "status": "ready",
        "ready": true,
        "version": "0.2.1",
        "store_type": "InMemoryESClient",
        "checks": {
            "state_store": true
        }
    }

    $ curl -s http://127.0.0.1:8088/api/health/build-info | python3 -m json.tool
    {
        "service": "tlsoc-agentic-triage",
        "version": "0.2.1",
        "release_channel": "testing",
        "commit_sha": "8b1a2d2c8a891ca5e701785c57d966a88460f5de",
        "build_time": "2026-12-16T11:04:29+00:00",
        "state_backend": "elasticsearch",
        "ocsf_version": "1.4.0",
        "provenance_complete": true,
        "provenance_missing": [],
        "provenance_advisories": []
    }
    ```

    On the reference Compose stack, readiness reports `"store_type": "PostgresStateStore"`
    and build info reports `"state_backend": "postgres"`, with your own commit and build
    time. `"service": "tlsoc-agentic-triage"` is a compatibility identifier.

Open **Help Center** from the bottom of the Console rail, select **Browse all guides**,
and confirm the browser stays on this deployment at `/docs/0.2/`. That bundled Help
Center matches the installed application and remains usable without access to GitHub
or the public docs site.

<figure markdown="span">
[![Bundled Help Center home page with the Matched to this app note, which names the documentation line and the running version, above a table of guides by goal.](../assets/screenshots/help-center.webp) ](../assets/screenshots/help-center.webp)
<figcaption>The bundled Help Center, served by the Console at /docs/0.2/.</figcaption>
</figure>

If readiness fails, inspect the backend service logs and use the
[troubleshooting guide](../operations/troubleshooting.md):

```bash
./scripts/agentic-soc-compose.sh logs tlsoc-backend
```

## 5. Open the Console

Open `http://localhost:8080`. The first screen is the one your `.env` selected in
[Choose how the first administrator is created](#choose-how-the-first-administrator-is-created).
Create or sign in as the administrator, then complete the four-stage setup wizard:
**Workspace**, **Data sources**, **AI runtime**, and **Review & launch**.
[First-run setup](first-run.md) walks through every screen.

A fresh install opens the Console in the dark theme, the organization default. Each user
can change it under **Settings → Account → Appearance**.

The header may show **Enable updates** until the update supervisor's one-time host setup
is done. See [Upgrades](../operations/upgrades.md).

## 6. Stop the stack

```bash
./scripts/agentic-soc-compose.sh down
```

The named PostgreSQL volume remains. Adding `--volumes` removes application state
and is destructive.

## Common install problems

| Symptom | What to check |
| --- | --- |
| `config` fails and names `TLSOC_PG_PASSWORD` | Set `TLSOC_PG_PASSWORD` in `.env`. |
| The wrapper says `.env` is missing | Run `cp .env.example .env` in the repository root. |
| `/api/health/ready` returns HTTP `503` | The application-state store is not usable. Check `tlsoc-postgres` with `ps` and read the backend logs. |
| The Console shows **Can't verify setup state** | The Console could not read the setup status. Select **Retry** once the backend is ready. |
| Every sign-in ends when the backend restarts | Set a stable `TLSOC_AUTH_JWT_SECRET` and start the stack again. |

## Next steps

- [Complete first-run setup](first-run.md)
- [Create your first case](first-case.md)
- [Choose a source](../sources/support-matrix.md)
- [Harden the deployment](../operations/security.md)
