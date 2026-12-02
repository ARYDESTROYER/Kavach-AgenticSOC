---
title: Authentication
description: Configure local authentication, sessions, MFA, and OIDC SSO in Agentic SOC 0.2.
---

# Authentication

Agentic SOC supports local password authentication, signed sessions, TOTP MFA, recovery
codes, and OIDC sign-in. Authentication is **disabled by default** for compatibility
with isolated development and evaluation setups. Enable it before shared use.

## Enable authentication

At minimum, configure:

```dotenv
TLSOC_AUTH_ENABLED=true
TLSOC_AUTH_JWT_SECRET=<stable-random-secret-of-at-least-32-bytes>
TLSOC_AUTH_COOKIE_SECURE=true
```

`TLSOC_AUTH_COOKIE_SECURE=true` requires HTTPS. Keep the JWT secret stable across
restarts; changing or losing it invalidates existing sessions. Never commit it.

An empty user store may seed the documented demonstration administrator unless the
backend variable `AUTH_SEED_ADMIN=false` is set. The reference Compose files do not
expose a prefixed mapping for this advanced bootstrap switch, so add the unprefixed
variable explicitly to the backend service when disabling it. Do not retain
demonstration credentials in a real environment. Prefer the first-admin setup flow or
supply controlled bootstrap credentials, then rotate them immediately.

## Sessions

Access tokens carry a session identifier and token version. The session store applies
idle, absolute and revocation checks. No sign-in issues a refresh token: a session
lasts until its access token expires, within the idle and absolute limits, and then
the person signs in again. `POST /api/auth/refresh` stays for older clients and is
marked deprecated: every call answers `401` with code `session_invalid`. Users can inspect and revoke their sessions;
administrators can inspect the organization session registry and revoke sessions for
another user.

Changing your own password signs out your other sessions (the current one stays). An
administrator's password reset signs the account out everywhere. An account an
administrator creates or resets must change its temporary password before anything
else; until then every other request answers `403` with code
`password_change_required`. The seeded demonstration administrator is not flagged.

Ten wrong second-factor codes in a row, at sign-in or at a fresh sign-in, lock
second-factor checks for the account for 5 minutes, doubling for each further run up to
an hour. An administrator who turns MFA
off for the account also clears the lock, so the person can enrol again. Turning MFA
off and enrolling a new authenticator both need a recent sign-in, and an enrolled
account turns MFA off with a current code before it enrols a new one.

Use short access lifetimes appropriate to the environment. Session continuity also
depends on the selected state store and a stable JWT secret.

A sign-in without **Remember me** uses a browser-session cookie: it usually ends when
the browser closes, and the server's idle and absolute limits apply in any case. Its
token lasts `AUTH_TOKEN_HOURS` (default 12 hours; a value above 144 hours is reduced to
144, for bearer-token API clients too).

When a session ends on its own, the sign-in page says why, without stating how long the
session lasted:

- after a period of inactivity: "For your security, you were signed out after a period
  of inactivity. Sign in to continue.";
- when it was ended from another device or by an administrator: "This session was ended
  from another device or by an administrator. Sign in to continue.";
- when all of the account's sessions were signed out: "All of your sessions were signed
  out. Sign in to continue.";
- when the session reached its time limit, or for any other reason: "For your security,
  you were signed out. Sign in to continue."

A remembered session that ran out while the browser was closed shows the time-limit
notice once on this device. The server still reports the limit (`lifetime_seconds` on
`GET /api/auth/me`); the console does not show it.

## Remember me

The sign-in page offers **Remember me**. The row shows only its label, with no duration.
When Remember me is turned off, or the connection is insecure, the row stays visible and
disabled with its one-line reason. Checking it shows a warning first ("Stay signed in on
this device?", with **Cancel** focused): anyone who uses this browser can open the
console as that user, without a password, until they sign out or the session ends, so it
belongs only on a device they trust. The warning states no duration; the limits below are
yours to set. After **Keep me signed in**:

- the session survives browser restarts for the remembered duration (6, 12, or 24
  hours; 24 by default and at most), and never longer than the **Absolute lifetime**;
- the standard **Idle timeout** still applies, unless the administrator sets a separate
  inactivity limit for remembered devices;
- the username is remembered on this device, and the browser's own password manager may
  offer to save the password. Agentic SOC never stores the password. **Use a different
  account** on the sign-in page, or **Forget this device** under **Settings → Account →
  Sessions & activity**, removes the remembered username;
- two-factor authentication is still required at every sign-in, and sensitive actions
  still ask for the password (and, with two-factor, the code).

Administrators configure it in the **Remember me** group of the session policy under
**Settings → Security & access → Single sign-on & policy**: turn it off, choose how long
devices stay signed in, add a separate inactivity limit, list roles that are never
remembered, and, only when secure cookies are off, allow it on plain HTTP (not
recommended). Changes apply to live sessions on their next request.

Remember me needs HTTPS with `AUTH_COOKIE_SECURE=true`, unless an administrator allowed
it on plain HTTP (`session_policy.remember_me.allow_insecure_http`, not recommended).
Until secure cookies are on, and while that setting is off, the checkbox is shown
disabled with the reason, except on a direct request from the server itself. It is
hidden only when authentication is disabled. A remembered session shows a
**Remembered** badge and its expiry under **Settings → Account → Sessions & activity**
and in the administrator's session list.

See [Security hardening](../operations/security.md#session-lifetimes) for the full
session-lifetime table, the transport rules for reverse proxies, and the documented
deviations from NIST SP 800-63B-4.

## MFA

TOTP setup returns a secret and recovery codes once. Store recovery codes outside the
application. Confirmation is required before MFA becomes active. Disabling MFA is a
sensitive operation and requires the authenticated account flow.

At sign-in, an account with MFA gets the **Enter your code** step after its password: one
code field drawn as two groups of three boxes, which accepts a typed, pasted or autofilled
code (`autocomplete="one-time-code"`; spaces and a dash are dropped) and checks it as soon
as it is complete. **Use a recovery code instead** takes a single-use recovery code
(`XXXX-XXXX`; case, spaces and the dash do not matter), and **Change account** discards the
pending sign-in and returns to the username step. TOTP codes come from the authenticator
app, so the step never offers to resend one. The confirmation step of MFA setup, in
Settings and in the required setup at sign-in, uses the same code field with as many boxes
as the enrollment's `digits` (6 by default). The sign-in code step itself always draws six
boxes, because the sign-in page cannot read `mfa.digits`; keep the default of 6 unless
every account can use a recovery code (see
[Known limitations](../releases/known-limitations.md)).

A sensitive action (an export, a reset, the role-based access switch, turning two-factor
off and the like) asks for a fresh sign-in in the **Confirm your identity** dialog. For an
account with two-factor sign-in, that dialog asks for the code too, with the same six
boxes, and the server checks it under the sign-in rules: a current authenticator code,
which cannot be used twice, or a single-use recovery code (**Use a recovery code
instead**), which is then spent. A wrong code says "That code is not correct. Try again."
and counts toward the same lock as sign-in; while the lock holds the dialog says "Too many
wrong codes. Wait a few minutes, then try again." An account without two-factor sees only
the password field (`POST /api/auth/reauth`; see the
[API reference](../reference/api.md)).

Agentic SOC obfuscates stored TOTP secrets with `MFA_OBFUSCATION_KEY`, or derives a key from
the JWT secret when no dedicated key is supplied. For a durable deployment, configure
a separate stable key and include it in secret backup procedures.

## OIDC SSO

Agentic SOC includes Google, Microsoft, and generic OIDC provider shapes. Configure provider
metadata as organization preferences and supply each client secret through the secret
tier. Register the callback URL ending in `/api/auth/sso/callback` at the identity
provider. The sign-in page shows one **Sign in with** button per enabled provider, named
by its display name; a Google or Microsoft provider without one reads "Sign in with
Google" or "Sign in with Microsoft", never its internal id, and a long name wraps onto a
second line.

The callback validates browser-bound state. Email-based linking requires a verified
email and does not attach an SSO identity to a local-credential account merely because
the email strings match. A verified email links only to an account of the same provider
that has no subject yet; an account of another provider, or one already bound to a
different subject, is refused, so an existing subject is never re-bound by email.
**Allowed domains** checks the hosted domain of a Google identity, and for every other
identity the domain of its verified email; an unverified email gives no domain. A group
mapping never changes the role of a stored Super admin. Test sign-in and account-linking
behavior with a non-admin identity before rollout.

Only a stored Super admin who signed in recently can change single sign-on: adding,
removing or editing a provider, turning SSO on or off, or setting a provider's client
secret. Anyone else sees the settings read-only, with "Only a Super admin can change
single sign-on." The default role and each group mapping must be one of the built-in
roles; a custom role name is refused when you save. To give an SSO user custom-role
grants, add the custom role to their account after they first sign in.

Runtime SSO secrets entered through the UI are memory-only. Supply them through the
deployment environment when restart persistence is required.

## Public routes and middleware

The setup status, login, the deprecated refresh route, SSO initiation/callback,
liveness, readiness, and branding bootstrap surfaces have narrowly scoped public
behavior. The `/api` router
otherwise applies authentication centrally, and routes check permissions for reads as
well as writes: since version 0.2 every read asks for the grant of the data it returns
(see [Read grants on every read](../reference/permissions.md#read-grants-on-every-read)).

Security headers are enabled by default. Rate limiting is optional. The current CSRF
middleware requires clients to echo the expected token; the web UI does not complete
that exchange automatically in version 0.2, so do not enable CSRF without validating
the client flow.

See [Users and RBAC](users-rbac.md) and [Security hardening](../operations/security.md).
