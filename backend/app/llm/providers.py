"""Provider implementations behind a uniform interface.

The gateway is the only caller. Providers never touch Elasticsearch, never write
the usage ledger, and never make policy decisions — they only turn a request into
text + token counts. This keeps the swap-in seam (LiteLLM/vLLM) trivial.

Live text (chat revamp SPEC §6.3): ``complete_stream`` is the streaming twin of
``complete``. It delivers text deltas to an ``on_text`` callback as they arrive and
still returns ONE :class:`CompletionResult`, so the gateway meters a streamed call
exactly like a blocking one (one UsageDoc, #6). Only OpenAI/OpenAI-compatible and
Anthropic stream for real; every other provider inherits the default (blocking
``complete`` followed by one ``on_text`` call with the whole text).
"""

from __future__ import annotations

import asyncio
import contextvars
import json
import logging
import random
import re
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any, AsyncIterator, Awaitable, Callable

import httpx

logger = logging.getLogger("tlsoc.llm.providers")


# --------------------------------------------------------------------------- #
# Error classification + retry/backoff (Feature 9). A provider call can fail for
# reasons that are RETRYABLE (a 429 rate-limit, a 5xx, a timeout, a transient
# transport error) or PERMANENT (a 4xx auth/validation error). We classify the
# httpx error and retry only the transient class with capped exponential backoff +
# jitter, so the gateway sees a clean exception either way (it still writes the ONE
# error usage row + raises GatewayError on final failure — #6 is untouched).
# --------------------------------------------------------------------------- #
#: Hard ceiling on how long a provider-supplied ``Retry-After`` may make us wait.
#:
#: ``Retry-After`` is PROVIDER-CONTROLLED input that we would otherwise use directly as
#: a sleep duration, so it is clamped like any other untrusted value: a hostile or
#: buggy ``Retry-After: 86400`` must not be able to park an ingest worker for a day.
#: The clamp doubles as the signal that separates a burst from a wall — see
#: :func:`with_retry`. 60s is the common upper bound of per-minute rate-limit windows
#: published by the major inference APIs; anything beyond it is a longer quota window
#: than a live investigation can usefully wait out.
#:
#: It bounds the WHOLE call, not each sleep. Clamping only the individual sleep leaves
#: the total at ``(attempts - 1) x 60s``: an ordinary ``Retry-After: 60`` would then park
#: one ``gateway.complete()`` for 120s at the default 3 attempts — the entire default
#: ``caps.timeout_seconds`` — so a single rate-limited router call would consume the
#: whole case budget, and an interactive chat turn would block for two minutes.
RETRY_AFTER_MAX_SECONDS = 60.0

#: Attempts actually made by the innermost :func:`with_retry` on the current task.
#:
#: A task-local rather than a return value: threading an attempt count through every
#: provider's response plumbing would touch every call site for one ledger column.
#: ``ContextVar`` is copied per asyncio Task, so two concurrent gateway calls cannot
#: read each other's count, and a single task always reads the call it just awaited.
_ATTEMPTS: contextvars.ContextVar[int] = contextvars.ContextVar(
    "tlsoc_provider_attempts", default=1
)


def reset_attempt_count() -> None:
    """Arm the attempt counter before a provider call."""
    _ATTEMPTS.set(1)


def last_attempt_count() -> int:
    """Attempts made by the most recent provider call on this task (>= 1)."""
    try:
        return max(1, int(_ATTEMPTS.get(1)))
    except Exception:  # noqa: BLE001 — a ledger column must never break a call
        return 1


async def _then_stage(prior_attempts: int, stage: Awaitable[Any]) -> Any:
    """Await a FALLBACK stage of one logical provider call (Flex → standard, a
    compatible server's stream retry, the blocking fallback) so the ledger's
    ``attempts`` counts every HTTP request the call made.

    Each :func:`with_retry` restarts the task-local count at 1, so without this a call
    that sent three requests across three stages was ledgered as one attempt. Only the
    COUNT is carried; the retry provenance stamped on a raised error stays the final
    stage's, because that is what the failure classification is about.

    The counter is zeroed first so a stage that fails before sending anything adds
    nothing (rather than re-counting the previous stage's requests)."""
    prior = max(1, int(prior_attempts))
    _ATTEMPTS.set(0)
    try:
        return await stage
    finally:
        try:
            made = max(0, int(_ATTEMPTS.get(0)))
        except Exception:  # noqa: BLE001 — a ledger column must never break a call
            made = 0
        _ATTEMPTS.set(prior + made)


def parse_retry_after(value: Any, *, now: "datetime | None" = None) -> float | None:
    """Parse an RFC 9110 §10.2.3 ``Retry-After`` into seconds, or ``None``.

    Both forms are accepted: ``delta-seconds`` (an integer) and an HTTP-date. The
    result is a raw, UNCLAMPED hint — the caller decides what it is willing to wait
    (see :data:`RETRY_AFTER_MAX_SECONDS`). Total by construction: any unparseable or
    hostile value yields ``None`` rather than an exception or a nonsense duration.
    """
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    try:
        return max(0.0, float(int(text)))
    except (TypeError, ValueError):
        pass
    try:
        parsed = parsedate_to_datetime(text)
    except (TypeError, ValueError, IndexError):
        return None
    if parsed is None:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    reference = now or datetime.now(timezone.utc)
    return max(0.0, (parsed - reference).total_seconds())


class ProviderError(RuntimeError):
    """A provider-call failure carrying whether it is retryable + an HTTP status.

    ``retry_after`` is the provider's own (unclamped) hint in seconds when it sent one.

    Retry PROVENANCE — ``attempts`` and ``retry_spent`` — is deliberately NOT set in
    ``__init__``. :func:`with_retry` stamps it on the instance it re-raises, so the
    presence of the attribute means "this error came out of a bounded retry budget"
    and its absence means "no retry budget was involved". The gateway's classifier
    relies on that distinction to decide whether an HTTP 429 is an exhausted quota or
    an un-retried burst, and a default in ``__init__`` would erase it.
    """

    def __init__(self, message: str, *, retryable: bool, status: int | None = None,
                 retry_after: float | None = None) -> None:
        super().__init__(message)
        self.retryable = retryable
        self.status = status
        self.retry_after = retry_after


class StreamInterrupted(ProviderError):
    """A streamed completion failed AFTER its first text delta reached the caller.

    Never retryable: the caller has already shown part of an answer, and a retry would
    produce a second, different answer behind it (and bill the input twice). The
    gateway maps it to the closed-vocabulary failure class ``stream_interrupted``.
    The message is our own literal; the underlying cause is kept on ``__cause__``.
    """

    def __init__(self, message: str = "model stream interrupted after the first delta") -> None:
        super().__init__(message, retryable=False)


#: The callback type a streamed completion delivers text deltas to.
OnText = Callable[[str], Awaitable[None]]


@dataclass
class StreamProgress:
    """What a streamed call has observed so far, for cancellation accounting.

    The gateway arms one per streamed call (:func:`begin_stream_progress`) and its text
    sink counts every delta it relays; a provider that learns the billed input early
    (Anthropic's ``message_start``) reports it through :func:`note_stream_input_usage`.
    If the caller cancels mid-stream the gateway ledgers these numbers instead of 0/0
    (SPEC §6.3): the provider bills a request that was issued, waited-for or not.
    """

    received_chars: int = 0
    prompt_tokens: int | None = None
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    #: The ContextVar token from arming this tracker, so ending it restores whatever
    #: was armed before (see :func:`end_stream_progress`). Not part of the observation.
    _token: Any = field(default=None, init=False, repr=False, compare=False)


#: Task-local, like :data:`_ATTEMPTS`: concurrent gateway calls run as separate tasks
#: with copied contexts, so they can never observe each other's progress.
_STREAM_PROGRESS: contextvars.ContextVar[StreamProgress | None] = contextvars.ContextVar(
    "tlsoc_stream_progress", default=None
)


def begin_stream_progress() -> StreamProgress:
    """Arm a fresh :class:`StreamProgress` for the streamed call about to start.

    Pair it with ``end_stream_progress(progress)``: the tracker remembers the token of
    the value it replaced, so calls nest correctly."""
    progress = StreamProgress()
    progress._token = _STREAM_PROGRESS.set(progress)
    return progress


def end_stream_progress(progress: StreamProgress | None = None) -> None:
    """Disarm ``progress`` so a later call in the same task never reports into a
    finished stream's record.

    It RESETS to the value armed before ``progress`` rather than to ``None``: a
    streamed gateway call made inside another streamed call's ``on_text`` (same task)
    must hand the outer call its own tracker back, or the outer provider's later
    usage reports would be dropped. Without a usable token (none given, or one minted
    in another context) it falls back to clearing the tracker."""
    token = getattr(progress, "_token", None)
    if token is not None:
        progress._token = None  # a token can be used once
        try:
            _STREAM_PROGRESS.reset(token)
            return
        except (ValueError, RuntimeError):
            pass
    _STREAM_PROGRESS.set(None)


def current_stream_progress() -> StreamProgress | None:
    return _STREAM_PROGRESS.get()


def note_stream_input_usage(
    prompt_tokens: Any, cache_read_tokens: Any = 0, cache_write_tokens: Any = 0
) -> None:
    """Report the provider's billed input count as soon as it is known. Best-effort and
    total: a malformed count is ignored (the gateway then falls back to chars/4)."""
    progress = _STREAM_PROGRESS.get()
    if progress is None:
        return
    try:
        if prompt_tokens is not None:
            progress.prompt_tokens = max(0, int(prompt_tokens))
        progress.cache_read_tokens = max(0, int(cache_read_tokens or 0))
        progress.cache_write_tokens = max(0, int(cache_write_tokens or 0))
    except (TypeError, ValueError):
        return


def classify_http_error(exc: Exception) -> ProviderError:
    """Map an httpx exception to a :class:`ProviderError` with a retryable flag.

    Retryable: connect/read timeouts, transport errors, HTTP 408/409/429 and any 5xx.
    Permanent: every other 4xx (auth/validation) — retrying would just waste budget."""
    if isinstance(exc, httpx.TimeoutException):
        return ProviderError(f"timeout: {exc}", retryable=True)
    if isinstance(exc, httpx.HTTPStatusError):
        status = exc.response.status_code
        retryable = status in (408, 409, 429) or status >= 500
        # Surface a SHORT body excerpt for the operator's test view (plain text;
        # the gateway/route fences it before any prompt and the UI renders escaped).
        body = ""
        try:
            body = exc.response.text[:300]
        except Exception:  # noqa: BLE001
            body = ""
        retry_after = None
        try:
            retry_after = parse_retry_after(exc.response.headers.get("retry-after"))
        except Exception:  # noqa: BLE001 — a malformed header is just no hint
            retry_after = None
        return ProviderError(f"HTTP {status}: {body}".strip(), retryable=retryable,
                             status=status, retry_after=retry_after)
    if isinstance(exc, httpx.TransportError):
        return ProviderError(f"transport error: {exc}", retryable=True)
    return ProviderError(str(exc), retryable=False)


def _stamp_retry_provenance(error: ProviderError, *, attempts: int, spent: bool) -> ProviderError:
    """Record how much of the retry budget this failure actually consumed."""
    error.attempts = max(1, int(attempts))
    error.retry_spent = bool(spent)
    return error


async def _retry_sleep(delay: float) -> None:
    """The backoff wait of :func:`with_retry`: a seam a test can replace without
    replacing the whole ``asyncio`` module. ``asyncio.sleep`` is looked up at call time,
    so a test that patches it globally still governs this wait too."""
    await asyncio.sleep(delay)


async def with_retry(coro_factory, *, attempts: int = 3, base_delay: float = 0.5,
                     max_delay: float = 8.0):
    """Await ``coro_factory()`` with capped exponential backoff + jitter, retrying
    ONLY the retryable error class (see :func:`classify_http_error`). Re-raises the
    last :class:`ProviderError` on exhaustion. ``coro_factory`` is a 0-arg callable
    returning a fresh coroutine each attempt (so the request can be re-issued).

    Two additions the circuit breaker depends on:

    * **``Retry-After`` is honoured as a CLAMPED DELAY HINT, never as a verdict.** When
      the provider tells us how long to wait we wait that long (bounded by
      :data:`RETRY_AFTER_MAX_SECONDS`) instead of our own much shorter backoff, which
      previously burned the whole budget inside the rate-limit window and guaranteed
      the call failed. When the hint EXCEEDS the ceiling the wait is not a burst but a
      wall, so we stop retrying immediately and report the budget as spent — retrying
      into a window we are not willing to wait out is pure waste.
    * **The retry budget is CUMULATIVE.** :data:`RETRY_AFTER_MAX_SECONDS` bounds the sum
      of every wait this call makes, not each wait in isolation, so the total blocking
      time of one logical completion is bounded however many attempts it is given and
      whatever the provider asks for. Reaching the bound is reported the same way a wall
      is: the budget is SPENT.
    * **Retry provenance is stamped on the raised error** (``attempts`` /
      ``retry_spent``) so the gateway can tell an exhausted quota from a first-attempt
      rate-limit, and so the usage ledger can record what the call actually cost in
      attempts.
    """
    last: ProviderError | None = None
    budget = max(1, attempts)
    waited = 0.0
    for attempt in range(budget):
        _ATTEMPTS.set(attempt + 1)
        try:
            return await coro_factory()
        except ProviderError as pe:
            last = pe
        except Exception as exc:  # noqa: BLE001 — normalise any httpx error
            pe = classify_http_error(exc)
            last = pe
            if not pe.retryable or attempt == budget - 1:
                raise _stamp_retry_provenance(
                    pe, attempts=attempt + 1, spent=attempt >= 1
                ) from exc
        # Reached only when a ProviderError was caught above (the success path returns).
        if not last.retryable or attempt == budget - 1:
            # ``spent`` is "we actually paid for a retry and it still failed", NOT "the
            # loop finished". A single-attempt budget never tested whether a wait would
            # have cleared the condition, so calling that an exhausted quota would be
            # exactly the over-claim this provenance exists to prevent.
            raise _stamp_retry_provenance(
                last, attempts=attempt + 1, spent=attempt >= 1
            )
        hint = getattr(last, "retry_after", None)
        if isinstance(hint, (int, float)) and hint > RETRY_AFTER_MAX_SECONDS:
            # A wall, not a burst. Report the budget as SPENT: we are declining to wait
            # it out, and the condition is exactly the sustained refusal the breaker's
            # terminal classes describe.
            logger.info(
                "provider Retry-After %.0fs exceeds the %.0fs budget; not retrying",
                float(hint), RETRY_AFTER_MAX_SECONDS,
            )
            raise _stamp_retry_provenance(last, attempts=attempt + 1, spent=True)
        if isinstance(hint, (int, float)) and hint >= 0:
            delay = min(RETRY_AFTER_MAX_SECONDS, float(hint))
        else:
            delay = min(max_delay, base_delay * (2 ** attempt)) * (0.5 + random.random())
        if waited + delay > RETRY_AFTER_MAX_SECONDS:
            # The CUMULATIVE budget, not this one sleep. Waiting again would push the
            # total blocking time of this single call past the ceiling; that is the same
            # "declining to wait it out" condition as a wall, so the budget is spent.
            logger.info(
                "provider retry budget spent after %.0fs of waiting; not retrying again",
                waited,
            )
            raise _stamp_retry_provenance(last, attempts=attempt + 1, spent=waited > 0)
        logger.info("provider call retry %d/%d in %.2fs (%s)", attempt + 1, budget, delay, last)
        waited += delay
        await _retry_sleep(delay)
    if last is not None:  # pragma: no cover - loop always returns or raises
        raise _stamp_retry_provenance(last, attempts=budget, spent=budget > 1)
    raise ProviderError("retry exhausted", retryable=False)  # pragma: no cover


@dataclass
class CompletionResult:
    text: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    model: str = ""
    cost: float = 0.0  # populated by the gateway after metering (per-case cost rollup)
    # Prompt-cache accounting (Round 4). Anthropic returns
    # ``usage.cache_read_input_tokens`` / ``cache_creation_input_tokens``; OpenAI
    # returns ``usage.prompt_tokens_details.cached_tokens`` (read-only — it has no
    # cache-write counter). Defaulted 0 so every existing constructor is unchanged;
    # the gateway threads these onto the UsageDoc + into cost_for's cache pricing.
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0
    # True when the result received a provider Batch/Flex discount (0.5× today).
    batch: bool = False
    # Tier ACTUALLY reported by the provider, never merely the requested tier.
    processing_tier: str = "standard"
    # --- Chat revamp (SPEC §6.3; additive, defaulted → every constructor unchanged) ---
    # Why generation stopped, normalised across providers by
    # :func:`normalise_finish_reason` to stop|length|tool|other (None = not reported).
    # ``length`` is how the chat engine knows an answer was cut at the output limit.
    finish_reason: str | None = None
    # True when a token count was ESTIMATED (chars/4) because the provider omitted
    # usage, e.g. an OpenAI-compatible stream without ``include_usage``. The meter
    # labels such figures "≈" instead of presenting them as exact.
    usage_estimated: bool = False
    # Stamped by the gateway after metering, like ``cost``: the ledger row's price
    # provenance (exact|heuristic|zero|default) and the gateway-measured latency, so
    # a caller can report per-step usage without re-deriving either.
    pricing_source: str = ""
    latency_ms: int = 0


@dataclass
class EmbeddingResult:
    vectors: list[list[float]]
    tokens: int = 0


def _estimate_tokens(text: str) -> int:
    return max(1, len(text) // 4)


# Raw provider stop reasons → the four normalised values. OpenAI/compatible use
# stop/length/tool_calls/content_filter; Anthropic (and Anthropic-on-Bedrock) use
# end_turn/stop_sequence/max_tokens/tool_use; Gemini sends STOP/MAX_TOKENS/SAFETY/…
# (matched case-insensitively). Anything else non-empty is ``other``.
_FINISH_REASONS: dict[str, str] = {
    "stop": "stop",
    "end_turn": "stop",
    "stop_sequence": "stop",
    "length": "length",
    "max_tokens": "length",
    "tool_calls": "tool",
    "function_call": "tool",
    "tool_use": "tool",
}


def normalise_finish_reason(raw: Any) -> str | None:
    """Map a provider's stop reason onto ``stop|length|tool|other`` (None if absent).

    Total and closed: the raw value is provider-controlled text, so it is only ever
    used as a lookup key and never returned (#9)."""
    if raw is None:
        return None
    text = str(raw).strip().lower()
    if not text:
        return None
    return _FINISH_REASONS.get(text, "other")


def _usage_complete(usage: Any, *keys: str) -> bool:
    """True when the provider reported every count in ``keys`` (no estimate needed)."""
    return isinstance(usage, dict) and all(usage.get(key) is not None for key in keys)


# --------------------------------------------------------------------------- #
# Streaming plumbing shared by the OpenAI and Anthropic streaming paths.
# --------------------------------------------------------------------------- #
async def _sse_payloads(resp: httpx.Response) -> AsyncIterator[str]:
    """Yield each Server-Sent-Events ``data:`` payload of a streamed response.

    Each ``data:`` line is yielded on its own: neither API we stream from splits one
    JSON document across lines, and treating every line independently also tolerates
    OpenAI-compatible servers that omit the blank line between events. ``event:``,
    ``id:``, ``retry:`` and ``:`` keep-alive lines are skipped — every payload we
    consume describes itself (``type``/``choices``)."""
    async for line in resp.aiter_lines():
        if not line.startswith("data:"):
            continue
        value = line[5:]
        # SSE strips exactly one leading space from a field value.
        yield value[1:] if value.startswith(" ") else value


def _json_object(data: str) -> dict[str, Any] | None:
    try:
        obj = json.loads(data)
    except (TypeError, ValueError):
        return None
    return obj if isinstance(obj, dict) else None


async def _raise_for_stream_status(resp: httpx.Response) -> None:
    """Raise the same ``HTTPStatusError`` a blocking call would, before any delta.

    The body is read first so :func:`classify_http_error` sees the excerpt and the
    ``Retry-After`` header exactly as it does for a non-streamed response."""
    if resp.status_code >= 400:
        await resp.aread()
        resp.raise_for_status()


#: An in-band stream ``error`` event's type/code → the HTTP status it stands for, so a
#: failure before the first delta is classified (and retried) like its HTTP twin.
#: Only these KEYS are ever used; the event's own message text never leaves (#9).
_STREAM_ERROR_STATUS: dict[str, int] = {
    "overloaded_error": 529,
    "api_error": 500,
    "server_error": 500,
    "rate_limit_error": 429,
    "rate_limit_exceeded": 429,
    "insufficient_quota": 429,
    "authentication_error": 401,
    "invalid_api_key": 401,
    "permission_error": 403,
    "not_found_error": 404,
    "invalid_request_error": 400,
    "request_too_large": 413,
}


def _stream_error(error: Any) -> ProviderError:
    kind = ""
    if isinstance(error, dict):
        kind = str(error.get("type") or error.get("code") or "").strip().lower()
    status = _STREAM_ERROR_STATUS.get(kind)
    # An unrecognised in-band error is most likely server-side, so it is treated as
    # transient (like a transport error) and gets the bounded retry budget.
    retryable = status is None or status in (408, 409, 429) or status >= 500
    label = kind if kind in _STREAM_ERROR_STATUS else "unknown"
    return ProviderError(f"stream error event ({label})", retryable=retryable, status=status)


async def _stream_with_retry(attempt: Callable[[OnText], Awaitable[Any]], on_text: OnText) -> Any:
    """Run one streamed request under :func:`with_retry`, retrying only before the
    first delta (SPEC §6.3).

    ``attempt(emit)`` opens the stream, calls ``emit`` per text delta and returns its
    parsed outcome. Until the first delta a failure is an ordinary provider failure
    (classified, retried, Retry-After honoured); from the first delta on, any failure
    becomes :class:`StreamInterrupted`, which ``with_retry`` re-raises at once.
    ``CancelledError`` is a ``BaseException`` and passes straight through."""
    emitted = False

    async def _emit(delta: str) -> None:
        nonlocal emitted
        if not delta:
            return
        emitted = True
        await on_text(delta)

    async def _once() -> Any:
        try:
            return await attempt(_emit)
        except StreamInterrupted:
            raise
        except Exception as exc:
            if emitted:
                raise StreamInterrupted() from exc
            raise

    return await with_retry(_once)


def _is_reasoning_or_gpt5(model: str) -> bool:
    """True for OpenAI models that reject ``temperature`` and require
    ``max_completion_tokens`` instead of ``max_tokens``.

    Covers the GPT-5 family (``gpt-5``, ``gpt-5-mini``, ...) and the o-series
    reasoning models (``o1``/``o3``/``o4`` prefixes, e.g. ``o4-mini``). All other
    OpenAI chat models (gpt-4*, gpt-4o*, gpt-3.5*) keep the classic params."""
    return model.startswith("gpt-5") or model.startswith(("o1", "o3", "o4"))


def _default_reasoning_effort(model: str) -> str | None:
    """Preserve the pre-GPT-5.6 non-reasoning completion baseline for Luna.

    GPT-5.6 otherwise defaults to ``medium`` reasoning when this field is omitted.
    Agentic SOC's existing Chat Completions roles were non-reasoning, latency-bound
    workflows, so fresh Luna assignments explicitly use ``none``. Other models keep
    their historical request shape; operators can still select them normally.
    """
    return "none" if model.startswith("gpt-5.6-luna") else None


class BaseProvider:
    #: True only when ``complete_stream`` delivers text incrementally. The default
    #: below is a one-shot fallback, so the chat context endpoint reports Live text as
    #: unavailable for a provider that leaves this False (SPEC §6.3).
    streams_text: bool = False

    async def complete(
        self,
        role: str,
        messages: list[dict[str, str]],
        model: str,
        temperature: float,
        max_tokens: int,
    ) -> CompletionResult:
        raise NotImplementedError

    async def complete_stream(
        self,
        role: str,
        messages: list[dict[str, str]],
        model: str,
        temperature: float,
        max_tokens: int,
        on_text: OnText,
    ) -> CompletionResult:
        """Stream text deltas to ``on_text`` and return the whole result.

        The default does not stream: it runs :meth:`complete` and hands the whole text
        to ``on_text`` once (skipped when empty). Bedrock, Vertex, Azure, Mock and
        entry-point providers rely on it, so Live text degrades to "the answer appears
        at once" rather than failing. The completed usage is reported to the stream
        progress first, so a cancel while ``on_text`` runs is ledgered with the
        provider's real input count rather than an estimate."""
        result = await self.complete(role, messages, model, temperature, max_tokens)
        note_stream_input_usage(
            result.prompt_tokens, result.cache_read_tokens, result.cache_write_tokens
        )
        if result.text:
            await on_text(result.text)
        return result

    async def embed(self, texts: list[str], model: str) -> EmbeddingResult:
        raise NotImplementedError(f"{type(self).__name__} does not support embeddings")

    async def aclose(self) -> None:
        return None


# --------------------------------------------------------------------------- #
# Anthropic
# --------------------------------------------------------------------------- #
class AnthropicProvider(BaseProvider):
    streams_text = True

    def __init__(self, api_key: str, base_url: str = "https://api.anthropic.com") -> None:
        self._key = api_key
        self._client = httpx.AsyncClient(base_url=base_url, timeout=60.0)

    @staticmethod
    def _payload(messages, model, temperature, max_tokens) -> dict[str, Any]:
        system_parts = [m["content"] for m in messages if m.get("role") == "system"]
        convo = [
            {"role": ("assistant" if m["role"] == "assistant" else "user"), "content": m["content"]}
            for m in messages
            if m.get("role") in ("user", "assistant")
        ]
        if not convo:
            convo = [{"role": "user", "content": "\n".join(system_parts) or ""}]
        payload: dict[str, Any] = {
            "model": model,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "messages": convo,
        }
        if system_parts:
            payload["system"] = "\n\n".join(system_parts)
        return payload

    def _headers(self) -> dict[str, str]:
        return {
            "x-api-key": self._key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }

    @staticmethod
    def _result(text, usage, messages, model, stop_reason, *, output_tokens=None) -> CompletionResult:
        """One result shape for the blocking and streamed paths. ``output_tokens``
        overrides ``usage`` when the stream reported it separately (``message_delta``)."""
        if output_tokens is not None:
            usage = {**usage, "output_tokens": output_tokens}
        return CompletionResult(
            text=text,
            prompt_tokens=int(usage.get("input_tokens", _estimate_tokens(str(messages)))),
            completion_tokens=int(usage.get("output_tokens", _estimate_tokens(text))),
            model=model,
            # Prompt-cache counters (absent → 0). Anthropic bills cache-READ tokens at
            # 0.1× input and the one-time cache-WRITE (creation) at 1.25×/2× input; the
            # gateway prices them via cost_for's cache dimension.
            cache_read_tokens=int(usage.get("cache_read_input_tokens", 0) or 0),
            cache_write_tokens=int(usage.get("cache_creation_input_tokens", 0) or 0),
            finish_reason=normalise_finish_reason(stop_reason),
            usage_estimated=not _usage_complete(usage, "input_tokens", "output_tokens"),
        )

    async def complete(self, role, messages, model, temperature, max_tokens) -> CompletionResult:
        payload = self._payload(messages, model, temperature, max_tokens)

        async def _post():
            resp = await self._client.post(
                "/v1/messages",
                headers=self._headers(),
                json=payload,
            )
            resp.raise_for_status()
            return resp

        resp = await with_retry(_post)
        data = resp.json()
        text = "".join(block.get("text", "") for block in data.get("content", []) if block.get("type") == "text")
        usage = data.get("usage", {})
        return self._result(text, usage, messages, model, data.get("stop_reason"))

    async def complete_stream(
        self, role, messages, model, temperature, max_tokens, on_text: OnText
    ) -> CompletionResult:
        """Messages API with ``stream: true`` (SSE).

        ``message_start`` carries the billed input (and cache) counts up front, so they
        are reported to the stream progress immediately — a cancelled stream is then
        ledgered with the real input count. ``content_block_delta``/``text_delta``
        carries the text; ``message_delta`` carries the stop reason and the CUMULATIVE
        output count; ``message_stop`` ends a complete stream. A stream that ends
        without ``message_stop`` is incomplete, never silently accepted."""
        payload = self._payload(messages, model, temperature, max_tokens)
        payload["stream"] = True

        async def _attempt(emit: OnText) -> dict[str, Any]:
            parts: list[str] = []
            usage: dict[str, Any] = {}
            output_tokens: Any = None
            stop_reason: Any = None
            complete = False
            async with self._client.stream(
                "POST", "/v1/messages", headers=self._headers(), json=payload
            ) as resp:
                await _raise_for_stream_status(resp)
                async for data in _sse_payloads(resp):
                    event = _json_object(data)
                    if event is None:
                        continue
                    kind = event.get("type")
                    if kind == "content_block_delta":
                        delta = event.get("delta")
                        if isinstance(delta, dict) and delta.get("type") == "text_delta":
                            text = delta.get("text")
                            if isinstance(text, str) and text:
                                parts.append(text)
                                await emit(text)
                    elif kind == "message_start":
                        message = event.get("message")
                        start_usage = message.get("usage") if isinstance(message, dict) else None
                        if isinstance(start_usage, dict):
                            # ``output_tokens`` here is a placeholder (1); the real
                            # cumulative count arrives in ``message_delta``.
                            usage.update({k: v for k, v in start_usage.items() if k != "output_tokens"})
                            note_stream_input_usage(
                                usage.get("input_tokens"),
                                usage.get("cache_read_input_tokens"),
                                usage.get("cache_creation_input_tokens"),
                            )
                    elif kind == "message_delta":
                        delta = event.get("delta")
                        if isinstance(delta, dict) and delta.get("stop_reason"):
                            stop_reason = delta.get("stop_reason")
                        delta_usage = event.get("usage")
                        if isinstance(delta_usage, dict):
                            if delta_usage.get("output_tokens") is not None:
                                output_tokens = delta_usage.get("output_tokens")
                            # Newer API versions repeat the input/cache counts here.
                            for key in ("input_tokens", "cache_read_input_tokens",
                                        "cache_creation_input_tokens"):
                                if delta_usage.get(key) is not None:
                                    usage[key] = delta_usage[key]
                    elif kind == "message_stop":
                        complete = True
                        break
                    elif kind == "error":
                        raise _stream_error(event.get("error"))
            if not complete:
                raise ProviderError("stream ended before completion", retryable=True)
            return {"text": "".join(parts), "usage": usage,
                    "output_tokens": output_tokens, "stop_reason": stop_reason}

        out = await _stream_with_retry(_attempt, on_text)
        return self._result(out["text"], out["usage"], messages, model, out["stop_reason"],
                            output_tokens=out["output_tokens"])

    async def aclose(self) -> None:
        await self._client.aclose()


# --------------------------------------------------------------------------- #
# OpenAI (chat + embeddings)
# --------------------------------------------------------------------------- #
#: The official OpenAI API host. Any other host is an OpenAI-COMPATIBLE server
#: (vLLM/Ollama/LiteLLM/…) whose support for ``stream_options`` varies.
_OPENAI_OFFICIAL_HOST = "api.openai.com"


class OpenAIProvider(BaseProvider):
    streams_text = True

    def __init__(self, api_key: str, base_url: str = "https://api.openai.com",
                 service_tier: str | None = None,
                 fallback_to_standard: bool = True,
                 compatible: bool | None = None) -> None:
        self._key = api_key
        # OpenAI recommends a longer client timeout for Flex because lower cost comes
        # with intentionally higher/variable latency. Injected test clients are
        # unaffected. Standard calls retain the historical 60-second timeout.
        timeout = 600.0 if (service_tier or "").strip() == "flex" else 60.0
        self._client = httpx.AsyncClient(base_url=base_url, timeout=timeout)
        # Optional real-time ``service_tier`` (Round 4). ``"flex"`` opts a live
        # completion into OpenAI's cheaper best-effort tier (higher latency, discounted);
        # ``None`` keeps the request shape byte-identical for the default path.
        self._service_tier = (service_tier or "").strip() or None
        self._fallback_to_standard = bool(fallback_to_standard)
        # Whether this endpoint is an OpenAI-COMPATIBLE server rather than OpenAI
        # itself. Only the streaming path reads it: a compatible server may reject
        # ``stream_options`` with a 400, which earns one retry without it (and then
        # a non-streaming fallback), whereas a 400 from OpenAI is a real validation
        # error. ``openai_compatible`` passes True; otherwise the host decides.
        if compatible is None:
            compatible = _OPENAI_OFFICIAL_HOST not in str(base_url or "").lower()
        self._compatible = bool(compatible)

    def _chat_payload(self, messages, model, temperature, max_tokens) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
        }
        if _is_reasoning_or_gpt5(model):
            # GPT-5 family + o-series reasoning models reject ``temperature`` and
            # use ``max_completion_tokens`` rather than ``max_tokens``.
            payload["max_completion_tokens"] = max_tokens
            reasoning_effort = _default_reasoning_effort(model)
            if reasoning_effort is not None:
                payload["reasoning_effort"] = reasoning_effort
        else:
            payload["temperature"] = temperature
            payload["max_tokens"] = max_tokens
        if self._service_tier:
            payload["service_tier"] = self._service_tier
        return payload

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._key}", "content-type": "application/json"}

    def _should_fall_back_from_flex(self, exc: ProviderError) -> bool:
        # Flex is best-effort. OpenAI can return 429 when no Flex capacity is
        # available, and an endpoint/model mismatch is surfaced as a 400. Retry
        # once through the normal service only when explicitly allowed. The
        # standard result is NOT stamped as discounted.
        msg = str(exc).lower()
        flex_unavailable = (
            self._service_tier == "flex"
            and (
                exc.status == 429
                or (exc.status == 400 and ("flex" in msg or "service_tier" in msg))
            )
        )
        return self._fallback_to_standard and flex_unavailable

    @staticmethod
    def _result(text, usage, messages, model, service_tier, finish_reason) -> CompletionResult:
        """One result shape for the blocking and streamed paths."""
        usage = usage if isinstance(usage, dict) else {}
        # OpenAI prompt caching is READ-only (automatic, no write surcharge): the cached
        # prefix count is nested under ``prompt_tokens_details.cached_tokens``. Unlike
        # Anthropic — whose ``input_tokens`` EXCLUDES the cached slice — OpenAI's
        # ``prompt_tokens`` INCLUDES the cached tokens. ``cost_for`` bills its
        # ``cache_read_tokens`` as an ADDITIVE 0.1× term, so if we handed it the full
        # ``prompt_tokens`` the cached slice would be charged 1× (in prompt_tokens) +
        # 0.1× (the additive term) = ~1.1× instead of 0.1× (double-billed). We therefore
        # pass the UNCACHED remainder (prompt_tokens − cached) as the full-rate input and
        # surface ``cache_read_tokens=cached`` separately, so the ledger charges
        # (prompt_tokens − cached)×input + cached×0.1×input — matching Anthropic's split.
        details = usage.get("prompt_tokens_details") or {}
        cached = int(details.get("cached_tokens", 0) or 0) if isinstance(details, dict) else 0
        prompt_tokens = int(usage.get("prompt_tokens", _estimate_tokens(str(messages))))
        uncached = max(prompt_tokens - cached, 0)
        actual_tier = str(service_tier or "standard").strip().lower()
        is_flex = actual_tier == "flex"
        return CompletionResult(
            text=text,
            prompt_tokens=uncached,
            completion_tokens=int(usage.get("completion_tokens", _estimate_tokens(text))),
            model=model,
            cache_read_tokens=cached,
            batch=is_flex,
            processing_tier="flex" if is_flex else "standard",
            finish_reason=normalise_finish_reason(finish_reason),
            usage_estimated=not _usage_complete(usage, "prompt_tokens", "completion_tokens"),
        )

    async def complete(self, role, messages, model, temperature, max_tokens) -> CompletionResult:
        payload = self._chat_payload(messages, model, temperature, max_tokens)

        async def _post():
            resp = await self._client.post(
                "/v1/chat/completions",
                headers=self._headers(),
                json=payload,
            )
            resp.raise_for_status()
            return resp

        try:
            resp = await with_retry(_post)
        except ProviderError as exc:
            if not self._should_fall_back_from_flex(exc):
                raise
            logger.info("OpenAI Flex unavailable for %s; retrying at standard tier", model)
            payload.pop("service_tier", None)
            resp = await _then_stage(last_attempt_count(), with_retry(_post))
        data = resp.json()
        choice = data["choices"][0]
        text = choice["message"]["content"] or ""
        usage = data.get("usage", {})
        return self._result(text, usage, messages, model, data.get("service_tier"),
                            choice.get("finish_reason"))

    async def complete_stream(
        self, role, messages, model, temperature, max_tokens, on_text: OnText
    ) -> CompletionResult:
        """Chat Completions with ``stream: true`` and ``stream_options.include_usage``.

        Text arrives as ``choices[0].delta.content``; with ``include_usage`` the last
        chunk before ``data: [DONE]`` carries ``usage`` (and empty ``choices``). The
        Flex fallback mirrors :meth:`complete`. For an OpenAI-COMPATIBLE server a 400
        is retried once without ``stream_options`` (usage then estimated, flagged
        ``usage_estimated``), and a second 400 falls back to the non-streaming
        default — Live text degrades, the answer never fails because of it."""
        payload = self._chat_payload(messages, model, temperature, max_tokens)
        payload["stream"] = True
        payload["stream_options"] = {"include_usage": True}

        async def _attempt(emit: OnText) -> dict[str, Any]:
            parts: list[str] = []
            usage: dict[str, Any] | None = None
            finish_reason: Any = None
            tier: Any = None
            done = False
            async with self._client.stream(
                "POST", "/v1/chat/completions", headers=self._headers(), json=payload
            ) as resp:
                await _raise_for_stream_status(resp)
                if "application/json" in resp.headers.get("content-type", "").lower():
                    # Some OpenAI-compatible servers ignore ``stream`` and answer with an
                    # ordinary completion body. Accept it as a one-piece stream rather
                    # than mistaking an SSE-less body for a cut-off stream.
                    await resp.aread()
                    body = _json_object(resp.text) or {}
                    # Validate like the blocking path, which raises on a body without
                    # ``choices``: a proxy's ``{"error": …}`` under HTTP 200 is a provider
                    # failure (classified and retried like its in-band twin), never an
                    # OK row with an empty answer.
                    if body.get("error"):
                        raise _stream_error(body.get("error"))
                    choices = body.get("choices")
                    first = choices[0] if isinstance(choices, list) and choices else None
                    message = first.get("message") if isinstance(first, dict) else None
                    if not isinstance(message, dict):
                        raise ProviderError("malformed completion body", retryable=False)
                    # ``content: null`` (e.g. a tool-call-only answer) is an empty
                    # answer on the blocking path too.
                    text = message.get("content")
                    if isinstance(text, str) and text:
                        parts.append(text)
                        await emit(text)
                    return {"text": "".join(parts), "usage": body.get("usage"),
                            "finish_reason": first.get("finish_reason"),
                            "tier": body.get("service_tier")}
                async for data in _sse_payloads(resp):
                    if data.strip() == "[DONE]":
                        done = True
                        break
                    chunk = _json_object(data)
                    if chunk is None:
                        continue
                    # Truthy, not key presence: some OpenAI-compatible proxies put
                    # ``"error": null`` on every ordinary chunk.
                    if chunk.get("error"):
                        raise _stream_error(chunk.get("error"))
                    if isinstance(chunk.get("usage"), dict):
                        usage = chunk["usage"]
                    if chunk.get("service_tier"):
                        tier = chunk.get("service_tier")
                    choices = chunk.get("choices")
                    for choice in choices if isinstance(choices, list) else ():
                        if not isinstance(choice, dict) or choice.get("index", 0) not in (0, None):
                            continue
                        delta = choice.get("delta")
                        text = delta.get("content") if isinstance(delta, dict) else None
                        if isinstance(text, str) and text:
                            parts.append(text)
                            await emit(text)
                        if choice.get("finish_reason"):
                            finish_reason = choice.get("finish_reason")
            # ``[DONE]`` or a finish reason marks a complete stream. Some compatible
            # servers omit the sentinel, so a finish reason alone is accepted; a stream
            # with neither was cut off and must not pass for a whole answer.
            if not done and finish_reason is None:
                raise ProviderError("stream ended before completion", retryable=True)
            return {"text": "".join(parts), "usage": usage,
                    "finish_reason": finish_reason, "tier": tier}

        try:
            out = await _stream_with_retry(_attempt, on_text)
        except StreamInterrupted:
            raise
        except ProviderError as exc:
            # Every fallback stage below is the SAME logical call, so each one carries
            # the requests already made into the ledger's ``attempts``.
            if self._should_fall_back_from_flex(exc):
                logger.info("OpenAI Flex unavailable for %s; retrying at standard tier", model)
                payload.pop("service_tier", None)
                out = await _then_stage(
                    last_attempt_count(), _stream_with_retry(_attempt, on_text)
                )
            elif self._compatible and exc.status == 400:
                logger.info(
                    "OpenAI-compatible endpoint rejected stream_options for %s; "
                    "retrying the stream without usage reporting", model,
                )
                payload.pop("stream_options", None)
                try:
                    out = await _then_stage(
                        last_attempt_count(), _stream_with_retry(_attempt, on_text)
                    )
                except ProviderError as again:
                    if isinstance(again, StreamInterrupted) or again.status != 400:
                        raise
                    logger.info(
                        "OpenAI-compatible endpoint rejected streaming for %s; "
                        "falling back to a blocking completion", model,
                    )
                    return await _then_stage(
                        last_attempt_count(),
                        BaseProvider.complete_stream(
                            self, role, messages, model, temperature, max_tokens, on_text
                        ),
                    )
            else:
                raise
        return self._result(out["text"], out["usage"], messages, model, out["tier"],
                            out["finish_reason"])

    async def embed(self, texts: list[str], model: str) -> EmbeddingResult:
        async def _post():
            resp = await self._client.post(
                "/v1/embeddings",
                headers={"Authorization": f"Bearer {self._key}", "content-type": "application/json"},
                json={"model": model, "input": texts},
            )
            resp.raise_for_status()
            return resp

        resp = await with_retry(_post)
        data = resp.json()
        vectors = [item["embedding"] for item in data["data"]]
        tokens = int(data.get("usage", {}).get("prompt_tokens", sum(_estimate_tokens(t) for t in texts)))
        return EmbeddingResult(vectors=vectors, tokens=tokens)

    async def aclose(self) -> None:
        await self._client.aclose()


# --------------------------------------------------------------------------- #
# Mock — deterministic, free, no network. Powers tests and key-less demos.
# --------------------------------------------------------------------------- #
class MockProvider(BaseProvider):
    """Returns scripted or role-appropriate canned responses.

    Tests push exact responses per role via ``push``; absent a script it returns
    a safe default (router -> uncertain so the pipeline proceeds; investigator/
    formatter -> NEEDS_HUMAN so nothing is ever auto-closed by accident).
    """

    def __init__(self) -> None:
        self.scripts: dict[str, list[str]] = {}
        self.calls: list[dict[str, Any]] = []

    def push(self, role: str, text: str) -> None:
        self.scripts.setdefault(role, []).append(text)

    async def complete(self, role, messages, model, temperature, max_tokens) -> CompletionResult:
        self.calls.append({"role": role, "messages": messages, "model": model})
        queue = self.scripts.get(role)
        text = queue.pop(0) if queue else self._default(role, messages)
        # The chars/4 counts ARE the mock's metered usage (the deterministic definition
        # the offline suite and the pre-send estimate share), not an approximation of a
        # real tokenizer, so ``usage_estimated`` stays False.
        return CompletionResult(
            text=text,
            prompt_tokens=_estimate_tokens(json.dumps(messages)),
            completion_tokens=_estimate_tokens(text),
            model=model,
            finish_reason="stop",
        )

    async def embed(self, texts: list[str], model: str) -> EmbeddingResult:
        # Deterministic hashing embedding so RAG works offline.
        return EmbeddingResult(vectors=[_hash_embed(t) for t in texts], tokens=sum(_estimate_tokens(t) for t in texts))

    @staticmethod
    def _default(role: str, messages: list[dict[str, str]]) -> str:
        if role == "router":
            return json.dumps({"bucket": "uncertain", "reason": "mock: routed to investigator"})
        if role == "investigator":
            return json.dumps({
                "action": "final",
                "reasoning": "Mock investigator: no live model configured.",
                "verdict": {
                    "verdict": "NEEDS_HUMAN",
                    "confidence": 0.0,
                    "evidence": [{"summary": "Mock mode — manual review required.", "event_ids": []}],
                    "mitre": [],
                    "recommended_action": "Configure an LLM provider key and re-run; routed to human.",
                    "reproduce_query": "",
                },
            })
        if role == "formatter":
            return json.dumps({
                "verdict": "NEEDS_HUMAN",
                "confidence": 0.0,
                "evidence": [{"summary": "Mock formatter — manual review required.", "event_ids": []}],
                "mitre": [],
                "recommended_action": "Configure an LLM provider key.",
                "reproduce_query": "",
            })
        if role == "standup":
            return "Mock daily standup: the deterministic aggregate is available; configure an LLM key for prose."
        if role == "chat":
            return json.dumps({
                "answer": "Mock chat response — configure an LLM provider key for live answers.",
                "needs_query": False,
                "query": None,
            })
        return "mock response"


# --------------------------------------------------------------------------- #
# Demo — deterministic, $0, scenario-keyed. Powers Demo Mode investigations.
# --------------------------------------------------------------------------- #
#: Pause between simulated stream pieces in Demo Mode, so Live text visibly types out.
#: Read at call time; tests set it to 0.
DEMO_STREAM_DELAY_S = 0.03
#: Words per simulated stream piece.
DEMO_STREAM_WORDS_PER_GROUP = 4
#: Pause before each Demo answer of an investigation a person or a job started
#: (Reinvestigate and Investigate; durable jobs do not run while Demo Mode is on), so
#: the Console's AI working signals show and a person can act on the case while the
#: run goes on. The case lock is not held while it waits. A run makes three or four
#: such calls, so it takes about 6 to 8 seconds under the default time cap; its pauses
#: never use more than :data:`DEMO_PACE_CAP_SHARE` of the run's own cap. Never for
#: chat, report summaries, runbook help, seeding or the automatic and detection runs
#: of the live Demo, and never outside Demo Mode. No model call, no extra ledger row
#: (#6); the verdict is unchanged (#3). Read at call time; the test suite sets it to 0.
DEMO_INVESTIGATION_STEP_DELAY_S = 2.0
#: The share of a run's time cap its Demo pauses may use in all. A short time cap set in
#: Settings then shortens the pauses; it never turns a paced run into a timed-out one.
DEMO_PACE_CAP_SHARE = 0.25
#: The roles of one investigation run (router, investigator with its persona, formatter).
_DEMO_PACED_ROLES = frozenset({"router", "investigator", "formatter"})
#: The run triggers a person or a job starts.
_DEMO_PACED_TRIGGERS = frozenset({"manual", "job"})

#: The chat-agent answer when the Demo planner cannot be imported (it never should):
#: a valid, block-free §4.1 final, so a broken install degrades one answer only.
_DEMO_AGENT_PLACEHOLDER_FINAL = (
    json.dumps({
        "action": "final", "blocks": [], "citations": [], "console_links": [],
        "follow_ups": [], "answer_kind": "conversation", "memory_proposal": None,
    })
    + "\n---ANSWER---\nDemo chat response (synthetic)."
)
_DEMO_REPORT_SUMMARY_PLACEHOLDER = "Demo report summary (synthetic)."
# The Demo answers to a runbook prompt whose deterministic builder failed (Round 14
# SPEC §4.10.10). Each keeps the shape its marker asks for, so a regression in the
# builder never stores the generic Demo chat text as a step's AI draft: a suggestion
# names no runbook (the person is told there is no candidate), and a draft is a
# neutral, recognisable Demo note that claims nothing about the lookups.
_DEMO_RUNBOOK_SUGGEST_FALLBACK = json.dumps({"runbook_id": "", "reason": ""})
# Round 21 (R21-RBS 5.10): AI picks from a shortlist answers none when its builder fails.
_DEMO_RUNBOOK_SELECT_FALLBACK = json.dumps({"choice": "none", "confidence": "low", "reason": ""})
_DEMO_RUNBOOK_DRAFT_FALLBACK = (
    "Demo draft: review this step's lookup results against its focus before you confirm."
)


def _word_groups(text: str, words: int) -> list[str]:
    """Split ``text`` into pieces of ``words`` words whose concatenation is ``text``
    exactly (whitespace is kept, attached to the word that follows it)."""
    tokens = re.findall(r"\s*\S+", text)
    groups = ["".join(tokens[i:i + words]) for i in range(0, len(tokens), max(1, words))]
    tail = text[sum(len(t) for t in tokens):]  # trailing whitespace, if any
    if tail:
        if groups:
            groups[-1] += tail
        else:
            groups = [tail]
    return groups


def _demo_stream_chunks(text: str) -> list[str]:
    """The simulated stream of one Demo answer.

    Only prose is typed out: a final's header (everything through the separator line)
    is one piece, and a pure JSON tool step is one piece. The engine buffers protocol
    JSON silently anyway, so typing it out would only add seconds of artificial delay
    to every Live-text tool step."""
    from ..agents.chat_events import ANSWER_SEPARATOR_RE

    match = ANSWER_SEPARATOR_RE.search(text)
    if match is not None:
        cut = match.end()
        if text.startswith("\r\n", cut):
            cut += 2
        elif text.startswith("\n", cut):
            cut += 1
        pieces = [text[:cut], *_word_groups(text[cut:], DEMO_STREAM_WORDS_PER_GROUP)]
    elif text.lstrip().startswith("{"):
        pieces = [text]
    else:
        pieces = _word_groups(text, DEMO_STREAM_WORDS_PER_GROUP)
    return [piece for piece in pieces if piece]


def _demo_current_run() -> Any:
    """The registry handle of the investigation running in this task (its ``trigger``
    is ``manual``, ``job``, ``automatic``, ``drain`` or ``detection``), or ``None``
    outside a run. Read from the pipeline's current investigation, lazily: the pipeline
    sits far above this low-level module. Never raises."""
    try:
        from ..agents import pipeline as _pipeline

        return _pipeline._CURRENT_INVESTIGATION.get()
    except Exception:  # noqa: BLE001 -- no pipeline, no run
        return None


def _demo_pace_room(handle: Any, delay: float) -> float:
    """How long one Demo pause of this run may last: ``delay``, cut so that the run's
    pauses end within :data:`DEMO_PACE_CAP_SHARE` of its time cap, counted from when it
    started. ``0`` when the run has no known start or cap, or they cannot be read, so a
    pause can never push a run past its time cap. Never raises."""
    try:
        cap = float(getattr(handle, "time_cap_seconds", 0) or 0)
        started = getattr(handle, "started_at", None)
        if cap <= 0 or not isinstance(started, datetime):
            return 0.0
        elapsed = (datetime.now(timezone.utc) - started).total_seconds()
        return max(0.0, min(delay, cap * float(DEMO_PACE_CAP_SHARE) - elapsed))
    except Exception:  # noqa: BLE001 -- an unreadable run never waits
        return 0.0


def _demo_cluster_block(content: str) -> str:
    """The case's own cluster block of a ``render_cluster`` prompt, or ``content``
    whole when it holds no cluster block.

    The block runs from the cluster heading through the sample events and ends at the
    next ``## `` heading after them (the retrieved knowledge and prior decisions), or
    at the end of the message. Everything before the heading (memory, precedent and
    runbook blocks) is dropped. Imported lazily: the prompt module pulls in the model
    layer, which this low-level module must not load at import time."""
    from ..agents.prompts import CLUSTER_CONTEXT_HEADING, SAMPLE_EVENTS_HEADING

    start = content.find(CLUSTER_CONTEXT_HEADING)
    if start < 0:
        return content
    body_start = start + len(CLUSTER_CONTEXT_HEADING)
    samples = content.find("\n" + SAMPLE_EVENTS_HEADING, body_start)
    search_from = body_start if samples < 0 else samples + 1 + len(SAMPLE_EVENTS_HEADING)
    end = content.find("\n## ", search_from)
    return content[start:] if end < 0 else content[start:end]


_DEMO_ENTITY_RE = re.compile(
    r"^- entity: (\w+) = <<<UNTRUSTED_LOG_DATA>>>[^\n]*\n(.*?)\n<<<END_UNTRUSTED_LOG_DATA>>>",
    re.MULTILINE | re.DOTALL,
)
_DEMO_READ_RE = re.compile(r'"read": "(R\d{1,2})"')
_DEMO_ID_RE = re.compile(r'"id": "([^"]{1,200})"')
_DEMO_ENTITY_KINDS = {"ip": "ip", "user": "user", "host": "host", "domain": "domain", "file_hash": "hash"}


def _demo_v2_tools(messages: list[dict[str, str]]) -> bool:
    """Round 20: the system prompt lists the v2 investigator's ``investigate_entity`` tool."""
    return any(str(m.get("content", "")).find("\n- investigate_entity:") >= 0
               for m in messages if m.get("role") == "system")


def _demo_entity(messages: list[dict[str, str]]) -> tuple[str, str] | None:
    """``(kind, value)`` of the cluster's entity from the first user message's context line."""
    for message in messages:
        if message.get("role") != "user":
            continue
        match = _DEMO_ENTITY_RE.search(_demo_cluster_block(str(message.get("content", ""))))
        if match:
            kind = _DEMO_ENTITY_KINDS.get(match.group(1))
            return (kind, match.group(2).strip()) if kind else None
        return None
    return None


def _demo_search_ref(messages: list[dict[str, str]]) -> str | None:
    """The ref of the ``search_logs`` read (its observation's ``read`` key)."""
    for message in reversed(messages):
        content = str(message.get("content", ""))
        if content.startswith("Tool 'search_logs' result:"):
            match = _DEMO_READ_RE.search(content)
            return match.group(1) if match else None
    return None


def _demo_first_member_id(messages: list[dict[str, str]]) -> str | None:
    """The first member event id in the Sample events block of the first user message."""
    from ..agents.prompts import SAMPLE_EVENTS_HEADING

    for message in messages:
        if message.get("role") != "user":
            continue
        block = _demo_cluster_block(str(message.get("content", "")))
        start = block.find(SAMPLE_EVENTS_HEADING)
        if start < 0:
            return None
        match = _DEMO_ID_RE.search(block, start)
        return match.group(1) if match else None
    return None


_DEMO_HOST_RE = re.compile(r'"host": "([^"]{1,200})"')


def _demo_member_hosts(messages: list[dict[str, str]]) -> set[str]:
    """The hosts the case's own member events name (the Sample events block)."""
    from ..agents.prompts import SAMPLE_EVENTS_HEADING

    for message in messages:
        if message.get("role") != "user":
            continue
        block = _demo_cluster_block(str(message.get("content", "")))
        start = block.find(SAMPLE_EVENTS_HEADING)
        return set(_DEMO_HOST_RE.findall(block, start)) if start >= 0 else set()
    return set()


def _demo_elsewhere_sample(messages: list[dict[str, str]]) -> str | None:
    """Round 20 (ruling LOGS1-R9 (1)): the ref of the first sample row of the ``search_logs`` read
    on a host none of the case's own events name (the entity seen elsewhere), else None. Its
    evidence reference is that row's own source, which can be another source than the case's."""
    from ..constants import UNTRUSTED_CLOSE, UNTRUSTED_OPEN

    for message in reversed(messages):
        content = str(message.get("content", ""))
        if not content.startswith("Tool 'search_logs' result:"):
            continue
        start = content.find(UNTRUSTED_OPEN)
        body_at = content.find("\n", start) + 1 if start >= 0 else -1
        end = content.find(UNTRUSTED_CLOSE, body_at)
        if body_at <= 0 or end < 0:
            return None
        try:
            payload = json.loads(content[body_at:end].strip())
        except (TypeError, ValueError):
            return None
        data = payload.get("data") if isinstance(payload, dict) else None
        samples = data.get("samples") if isinstance(data, dict) else None
        own = _demo_member_hosts(messages)
        for row in samples if isinstance(samples, list) else []:
            host = row.get("host") if isinstance(row, dict) else None
            if isinstance(host, str) and host and host not in own and isinstance(row.get("ref"), str):
                return row["ref"]
        return None
    return None


class DemoMockProvider(MockProvider):
    """A deterministic provider whose verdict is KEYED to the storyline a cluster
    belongs to, so the SAME synthetic storyline always yields the SAME verdict /
    confidence (Wave 5). The benign baseline resolves to a confident FALSE_POSITIVE
    (which flows through the REAL ``decide()`` against a sandboxed policy, proving
    the deterministic gate); a NEEDS_HUMAN storyline stays OPEN for the HITL
    showcase. It never makes a network call and never spends a token.

    It inspects the role + the prompt text (which carries the fenced synthetic event
    summaries) to resolve the scenario by the distinctive synthetic rule names —
    no RNG, no clock — so a run is byte-reproducible."""

    #: Demo Mode demos Live text too (SPEC §1: every feature at $0), so this provider
    #: reports itself as streaming; the "stream" is the deterministic answer replayed
    #: in word groups by :meth:`complete_stream`.
    streams_text = True

    def __init__(self) -> None:
        super().__init__()
        # The demo runtime is LONG-LIVED, so recording every call's full messages in an
        # unbounded list would leak memory for the life of the demo session (audit #47).
        # Bound the ring to the most-recent N (still enough for any demo introspection).
        # The base MockProvider keeps a plain list for short-lived unit tests.
        self.calls = deque(maxlen=200)  # type: ignore[assignment]

    async def complete(self, role, messages, model, temperature, max_tokens) -> CompletionResult:
        self.calls.append({"role": role, "messages": messages, "model": model})
        await self._investigation_pause(role, messages)
        # A pushed script (tests) still wins, mirroring MockProvider.
        queue = self.scripts.get(role)
        if queue:
            text = queue.pop(0)
        else:
            text = self._demo_default(role, messages)
        return CompletionResult(
            text=text,
            prompt_tokens=_estimate_tokens(json.dumps(messages)),
            completion_tokens=_estimate_tokens(text),
            model=model,
            finish_reason="stop",
        )

    async def _investigation_pause(self, role: str, messages: list[dict[str, str]]) -> None:
        """Wait :data:`DEMO_INVESTIGATION_STEP_DELAY_S` before answering one step of an
        investigation a person or a job started; return at once for anything else.

        The run is read from the pipeline's current investigation (its ``trigger``):
        an automatic, drain or detection run, a call outside any run (chat, report
        summaries, runbook help, seeding) and a prompt the chat, report or runbook
        markers route never wait. The pauses of one run stay within a share of its
        time cap (:func:`_demo_pace_room`), so a short cap never ends a paced run as
        timed out. Only a sleep: no model call and no ledger row, and a cancel ends it
        like any other call."""
        try:
            delay = float(DEMO_INVESTIGATION_STEP_DELAY_S)
        except (TypeError, ValueError):
            return
        if delay <= 0 or str(role) not in _DEMO_PACED_ROLES:
            return
        handle = _demo_current_run()
        trigger = getattr(handle, "trigger", None) if handle is not None else None
        if str(trigger or "") not in _DEMO_PACED_TRIGGERS:
            return
        if self._routed_system_prompt(messages):
            return
        delay = _demo_pace_room(handle, delay)
        if delay > 0:
            await asyncio.sleep(delay)

    async def complete_stream(
        self, role, messages, model, temperature, max_tokens, on_text: OnText
    ) -> CompletionResult:
        """Simulated streaming (SPEC §5.5): the deterministic answer, replayed.

        The whole result is computed first (so the call, its script pop and its metered
        tokens are exactly those of :meth:`complete`), its usage is reported to the
        stream progress, then :func:`_demo_stream_chunks` pieces are delivered with
        :data:`DEMO_STREAM_DELAY_S` between them. The delay is read at call time so a
        test can set it to 0."""
        result = await self.complete(role, messages, model, temperature, max_tokens)
        note_stream_input_usage(result.prompt_tokens)
        delay = float(DEMO_STREAM_DELAY_S)
        for index, chunk in enumerate(_demo_stream_chunks(result.text)):
            if index and delay > 0:
                await asyncio.sleep(delay)
            await on_text(chunk)
        return result

    # ------------------------------------------------------------------ #
    # Chat-agent delegation (SPEC §5.5). The engine's agent-mode system prompt, the
    # report-summary system prompt and the two runbook system prompts (Round 14 SPEC
    # §4.10.10: step draft, runbook suggestion) each start with a marker line; only the
    # system prompt, which no user or log value can author, is inspected for it.
    # ------------------------------------------------------------------ #
    @staticmethod
    def _system_text(messages: list[dict[str, str]]) -> str:
        return "\n".join(
            str(m.get("content", "")) for m in messages if m.get("role") == "system"
        )

    @classmethod
    def _routed_system_prompt(cls, messages: list[dict[str, str]]) -> bool:
        """True when the system prompt carries a chat-agent, report-summary or runbook
        marker (the prompts :meth:`_demo_chat_route` delegates). Never raises."""
        system = cls._system_text(messages)
        if not system:
            return False
        try:
            from ..agents.chat_events import (
                CHAT_AGENT_SYSTEM_MARKER,
                REPORT_SUMMARY_SYSTEM_MARKER,
            )
            from ..agents.prompts import (
                RUNBOOK_DRAFT_SYSTEM_MARKER,
                RUNBOOK_SELECT_SYSTEM_MARKER,
                RUNBOOK_SUGGEST_SYSTEM_MARKER,
            )
        except Exception:  # noqa: BLE001 -- unreadable markers: treat as routed, never pause
            return True
        return any(
            marker in system
            for marker in (
                CHAT_AGENT_SYSTEM_MARKER, REPORT_SUMMARY_SYSTEM_MARKER,
                RUNBOOK_DRAFT_SYSTEM_MARKER, RUNBOOK_SUGGEST_SYSTEM_MARKER,
                RUNBOOK_SELECT_SYSTEM_MARKER,
            )
        )

    def _demo_chat_route(self, role: str, messages: list[dict[str, str]]) -> str | None:
        """The delegated answer for a marked chat-agent / report-summary / runbook
        prompt, or None so every other prompt (incl. the LEGACY chat prompt) keeps its
        path."""
        system = self._system_text(messages)
        if not system:
            return None
        # Lazy: the protocol module pulls in the whole model layer, which this
        # low-level module must not load at import time (it sits under the gateway).
        from ..agents.chat_events import (
            CHAT_AGENT_SYSTEM_MARKER,
            REPORT_SUMMARY_SYSTEM_MARKER,
        )

        if REPORT_SUMMARY_SYSTEM_MARKER in system:
            return self._demo_report_summary(messages)
        runbook = self._demo_runbook_answer(system, messages)
        if runbook is not None:
            return runbook
        if role == "chat" and CHAT_AGENT_SYSTEM_MARKER in system:
            return self._demo_chat_agent_turn(messages)
        return None

    def _demo_runbook_answer(self, system: str, messages: list[dict[str, str]]) -> str | None:
        """The deterministic Demo answer to a runbook step draft or runbook suggestion
        (Round 14 SPEC §4.10.10), or None for any other prompt.

        Only a system prompt that carries one of the two runbook markers is routed, so
        every other Demo call (investigations, chat turns) skips the run engine.
        ``engine.runbook_runs.demo_runbook_ai_answer`` builds the answer from the prompt
        alone, so the call still goes through the one gateway and is ledgered at $0
        like every Demo call (#6). Imported lazily: the prompt and run modules pull in
        the model, store and tool layers, which this low-level module must not load at
        import time.

        Once a marker is found the answer always fits it, never the generic Demo
        answer: when the run engine cannot be imported, its builder raises, or it
        returns nothing, a warning is logged and the marker's fixed fallback is
        returned (a suggestion with no runbook, or a neutral Demo draft). Only when the
        markers themselves cannot be imported is the prompt treated as unrouted."""
        try:
            from ..agents.prompts import (
                RUNBOOK_DRAFT_SYSTEM_MARKER,
                RUNBOOK_SELECT_SYSTEM_MARKER,
                RUNBOOK_SUGGEST_SYSTEM_MARKER,
            )
        except Exception:  # noqa: BLE001 -- without the markers no prompt can be told apart
            return None
        # The builder reads the selection marker, then the suggestion marker; the fallback
        # follows the same order.
        if RUNBOOK_SELECT_SYSTEM_MARKER in system:
            fallback = _DEMO_RUNBOOK_SELECT_FALLBACK
        elif RUNBOOK_SUGGEST_SYSTEM_MARKER in system:
            fallback = _DEMO_RUNBOOK_SUGGEST_FALLBACK
        elif RUNBOOK_DRAFT_SYSTEM_MARKER in system:
            fallback = _DEMO_RUNBOOK_DRAFT_FALLBACK
        else:
            return None
        try:
            from ..engine.runbook_runs import demo_runbook_ai_answer

            answer = demo_runbook_ai_answer(messages)
        except Exception:  # noqa: BLE001 -- a regression degrades one answer, never the call
            logger.warning("Demo runbook answer failed; using the fixed Demo fallback", exc_info=True)
            return fallback
        if not answer:
            logger.warning("Demo runbook answer was empty; using the fixed Demo fallback")
            return fallback
        return answer

    def _demo_chat_agent_turn(self, messages: list[dict[str, str]]) -> str:
        """The deterministic Demo chat planner (SPEC §5.5, ``engine/demo_chat.py``).

        Called for role ``chat`` when the system prompt carries
        ``CHAT_AGENT_SYSTEM_MARKER``; returns one §4.1 protocol message (a lookup step
        or a final) planned from the prompt alone, so the real engine validates,
        audits and executes every call exactly as for a provider model. Imported
        lazily: the planner pulls in the tool contract, which this low-level module
        must not load at import time."""
        try:
            from ..engine.demo_chat import plan_turn
        except Exception:  # noqa: BLE001 -- a broken import degrades one answer, never the turn
            return _DEMO_AGENT_PLACEHOLDER_FINAL
        try:
            return plan_turn(messages)
        except Exception:  # noqa: BLE001 -- plan_turn never raises; a regression degrades, never fails
            return _DEMO_AGENT_PLACEHOLDER_FINAL

    def _demo_report_summary(self, messages: list[dict[str, str]]) -> str:
        """The deterministic Demo report summary (SPEC §9.2/§9.4): the
        ``{executive_summary, next_steps}`` JSON ``REPORT_SUMMARY_SYSTEM`` asks for,
        built only from the fenced report digest (a plain sentence when the prompt
        holds no readable digest)."""
        try:
            from ..engine.demo_chat import summarise_report
        except Exception:  # noqa: BLE001
            return _DEMO_REPORT_SUMMARY_PLACEHOLDER
        try:
            return summarise_report(messages)
        except Exception:  # noqa: BLE001 -- summarise_report never raises; a regression degrades, never fails
            return _DEMO_REPORT_SUMMARY_PLACEHOLDER

    @staticmethod
    def _resolve(messages: list[dict[str, str]]):
        """Resolve the storyline a prompt belongs to by scanning for the distinctive
        synthetic rule UID/name in the ORIGINAL investigation context. Tool results
        may legitimately contain unrelated alerts from the same source; they enrich
        the case but must never replace the cluster's incident identity on a later
        ReAct turn. Returns the Storyline or None (benign baseline).

        Chat-agent tool results (SPEC §5.5) are skipped the same way: such a message
        OPENS with an engine-written ``TOOL_CALL_HEADER`` line followed by the fenced
        observation, and a storyline rule marker inside that tool DATA must never pick
        the scenario. Only the first line is tested, so a header-shaped line inside a
        fenced value cannot hide the original context it sits in.

        An investigation prompt (``render_cluster``) is read only from the case's own
        cluster block: from :data:`CLUSTER_CONTEXT_HEADING` through the sample events.
        The memory, precedent and runbook blocks above it and the retrieved knowledge
        and prior decisions below it can name another storyline's rule, and a
        retrieved precedent must never turn a case into another storyline. When that
        block names no storyline the case stays benign; the rest of the message is
        never read instead. A message without the heading (chat and every other Demo
        prompt) is read whole, as before."""
        from ..agents.chat_events import TOOL_CALL_HEADER_RE
        from ..engine.demo_generator import _RULE_TO_STORY, _STORYLINE_BY_ID

        original_context: list[str] = []
        for message in messages:
            content = str(message.get("content", ""))
            if content.startswith("Tool '") and " result:" in content:
                continue
            if TOOL_CALL_HEADER_RE.match(content.split("\n", 1)[0]):
                continue
            original_context.append(_demo_cluster_block(content))
        blob = "\n".join(original_context)
        for marker, sid in _RULE_TO_STORY.items():
            if marker in blob:
                return _STORYLINE_BY_ID[sid]
        return None

    def _demo_default(self, role: str, messages: list[dict[str, str]]) -> str:
        delegated = self._demo_chat_route(role, messages)
        if delegated is not None:
            return delegated
        if role == "formatter":
            # Formatter is presentation-only: it must never replace a scenario-aware
            # investigator draft with the benign fallback merely because its compact
            # prompt no longer carries the original native rule marker. Re-emit the
            # internal draft verdict exactly; Formatter.format() still validates and
            # merges it through the normal schema/authority boundary.
            for message in reversed(messages):
                try:
                    payload = json.loads(str(message.get("content", "")))
                except (TypeError, ValueError, json.JSONDecodeError):
                    continue
                draft = payload.get("draft_verdict") if isinstance(payload, dict) else None
                if isinstance(draft, dict):
                    return json.dumps(draft)
        story = self._resolve(messages)
        if role == "router":
            # Route every demo cluster to the strong investigator so the showcase
            # exercises the full pipeline.
            return json.dumps({"bucket": "needs_strong_model", "reason": "demo: investigate"})
        if story is not None:
            verdict = story.expected_verdict.value
            confidence = story.expected_confidence
            mitre = list(story.techniques)
            action = ("Contain affected hosts and rotate credentials."
                      if verdict == "TRUE_POSITIVE"
                      else "Analyst review required (impossible to auto-close)."
                      if verdict == "NEEDS_HUMAN" else "No action required.")
            # The plain reading (Round 17): what happened and what was found, never the
            # raw enum, an em dash or the verdict word, which the case header carries.
            summary = story.reading or f"Demo storyline '{story.name}'."
        else:
            # Benign baseline → a CONFIDENT false positive so it flows through the
            # REAL decide() against the sandboxed policy.
            verdict, confidence, mitre = "FALSE_POSITIVE", 0.97, []
            action = "Benign baseline activity; no action required."
            summary = ("The activity matches this source's usual daily pattern for these hosts and accounts. "
                       "Nothing in it points to an intrusion.")
        payload = {
            "verdict": verdict,
            "confidence": confidence,
            "evidence": [{"summary": summary, "event_ids": []}],
            "mitre": mitre,
            "recommended_action": action,
            "reproduce_query": "",
        }
        if role == "investigator" and _demo_v2_tools(messages):
            # Round 20 (LOGS SPEC 5.13): investigator log access v2. One search of the event logs
            # for the cluster's entity across the Demo sources (after the opening read code made),
            # then the same verdict and confidence the v1 path gives this cluster, citing the ref
            # of that read, its first row on a host the case's own events do not name (ruling
            # LOGS1-R9 (1): the entity seen on another source) and the first member event id
            # (grounded by code, LOGS-D10).
            blob = "\n".join(str(m.get("content", "")) for m in messages)
            if "Tool 'search_logs' result:" not in blob:
                entity = _demo_entity(messages)
                if entity is not None:
                    kind, value = entity
                    tool_input: dict[str, Any] = {"entity": value, "record_kind": "event", "size": 5}
                    if kind in ("user", "host", "domain"):
                        tool_input["entity_kind"] = kind
                    return json.dumps({"action": "tool", "tool": "search_logs", "input": tool_input})
            cites = [c for c in (_demo_search_ref(messages), _demo_elsewhere_sample(messages),
                                 _demo_first_member_id(messages)) if c]
            payload["evidence"] = [{"summary": summary, "event_ids": cites}]
            return json.dumps({"action": "final", "reasoning": summary, "verdict": payload})
        if role == "investigator":
            # A polished demo should prove the agent can read the originating native
            # source, not merely reason over the alert envelope already in the cluster.
            # When the pipeline supplied a source-specific ``es_query`` adapter, make
            # exactly one bounded, source-neutral query before returning the verdict.
            # The following turn contains the fenced tool result and falls through to
            # ``final``.  Pipelines without that tool retain the old one-turn behavior.
            blob = "\n".join(str(m.get("content", "")) for m in messages)
            if "\n- es_query:" in blob and "Tool 'es_query' result:" not in blob:
                return json.dumps({
                    "action": "tool",
                    "tool": "es_query",
                    "input": {
                        "time_from": "now-24h",
                        "time_to": "now",
                        "size": 20,
                    },
                })
            return json.dumps({"action": "final", "reasoning": summary, "verdict": payload})
        if role == "overview":
            return json.dumps(payload)
        if role == "standup":
            return "Demo standup: synthetic activity summarised (no live model)."
        if role == "chat":
            return json.dumps({"answer": "Demo chat response (synthetic).", "needs_query": False, "query": None})
        return json.dumps(payload)


# --------------------------------------------------------------------------- #
# Azure OpenAI — same wire shape as OpenAI but a deployment-scoped URL + api-key
# header + api-version query param. Reuses OpenAIProvider's payload-shaping by
# subclassing and overriding the request seam. Best-effort: importable with no new
# dep; needs an endpoint + deployment + api-version supplied via the credential.
# --------------------------------------------------------------------------- #
class AzureOpenAIProvider(OpenAIProvider):
    """Azure OpenAI deployment. ``base_url`` is the resource endpoint
    (``https://<resource>.openai.azure.com``); the model id is the DEPLOYMENT name.
    Auth is the ``api-key`` header (not a Bearer token) + an ``api-version`` query."""

    # Azure inherits OpenAIProvider's payload shaping but NOT its streaming: the
    # inherited ``complete_stream`` would post to OpenAI's path with a Bearer header,
    # and ``stream_options`` support depends on the deployment's api-version. It keeps
    # the one-shot default until a deployment-aware streaming path exists (SPEC §6.3).
    streams_text = False
    complete_stream = BaseProvider.complete_stream

    def __init__(self, api_key: str, base_url: str,
                 api_version: str = "2024-10-21") -> None:
        if not (base_url or "").strip():
            # Fail with an actionable message rather than silently pointing at an
            # example placeholder host that would DNS-fail at call time. Azure needs
            # the resource endpoint (``azure_openai_endpoint``) to route a deployment.
            raise ValueError(
                "Azure OpenAI endpoint (azure_openai_endpoint) is not configured"
            )
        super().__init__(api_key, base_url=base_url)
        self._api_version = api_version

    async def complete(self, role, messages, model, temperature, max_tokens) -> CompletionResult:
        payload: dict[str, Any] = {"messages": messages}
        if _is_reasoning_or_gpt5(model):
            payload["max_completion_tokens"] = max_tokens
        else:
            payload["temperature"] = temperature
            payload["max_tokens"] = max_tokens
        async def _post():
            resp = await self._client.post(
                f"/openai/deployments/{model}/chat/completions",
                params={"api-version": self._api_version},
                headers={"api-key": self._key, "content-type": "application/json"},
                json=payload,
            )
            resp.raise_for_status()
            return resp

        # Azure used to bypass the retry budget entirely: a single 429 or 503 failed the
        # call outright, and a 429 that a two-second wait would have cleared was reported
        # as an exhausted quota — which, once a breaker exists, is an immediate-trip
        # class. Every provider now shares one bounded, Retry-After-aware budget.
        resp = await with_retry(_post)
        data = resp.json()
        choice = data["choices"][0]
        text = choice["message"]["content"] or ""
        usage = data.get("usage", {})
        return CompletionResult(
            text=text,
            prompt_tokens=int(usage.get("prompt_tokens", _estimate_tokens(str(messages)))),
            completion_tokens=int(usage.get("completion_tokens", _estimate_tokens(text))),
            model=model,
            finish_reason=normalise_finish_reason(choice.get("finish_reason")),
            usage_estimated=not _usage_complete(usage, "prompt_tokens", "completion_tokens"),
        )


# --------------------------------------------------------------------------- #
# AWS Bedrock — SigV4-signed POST to the Anthropic-on-Bedrock messages API. The
# signing ladder is the same HMAC chain the SES SMTP-password derivation uses
# (notifications/email.py), generalised to full SigV4. Pure stdlib (hmac/hashlib);
# no boto3 dependency. Credentials: access key id + secret + region.
# --------------------------------------------------------------------------- #
def _sigv4_sign(secret_key: str, date_stamp: str, region: str, service: str) -> bytes:
    """The AWS SigV4 signing-key HMAC ladder (the same chain SES uses for SMTP):
    ``HMAC('AWS4'+secret, date) → region → service → 'aws4_request'``. Pure stdlib."""
    import hashlib
    import hmac

    def _h(key: bytes, msg: str) -> bytes:
        return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()

    k = _h(("AWS4" + (secret_key or "")).encode("utf-8"), date_stamp)
    k = _h(k, region)
    k = _h(k, service)
    return _h(k, "aws4_request")


class BedrockProvider(BaseProvider):
    """AWS Bedrock (Anthropic Claude on Bedrock). Signs each request with SigV4 using
    stdlib HMAC (no boto3). ``base_url`` defaults to the regional Bedrock runtime
    endpoint; the model id is the Bedrock model identifier
    (e.g. ``anthropic.claude-3-5-sonnet-20241022-v2:0``)."""

    def __init__(self, access_key_id: str, secret_access_key: str, region: str = "us-east-1",
                 base_url: str | None = None, session_token: str | None = None) -> None:
        self._akid = access_key_id
        self._secret = secret_access_key
        self._region = (region or "us-east-1").strip() or "us-east-1"
        self._token = session_token
        self._service = "bedrock"
        self._host = (base_url or f"bedrock-runtime.{self._region}.amazonaws.com").replace("https://", "").replace("http://", "").strip("/")
        self._client = httpx.AsyncClient(base_url=f"https://{self._host}", timeout=60.0)

    def _signed_headers(self, path: str, body: bytes) -> dict[str, str]:
        import datetime as _dt
        import hashlib
        import hmac

        now = _dt.datetime.now(_dt.timezone.utc)
        amz_date = now.strftime("%Y%m%dT%H%M%SZ")
        date_stamp = now.strftime("%Y%m%d")
        payload_hash = hashlib.sha256(body).hexdigest()
        canonical_headers = (
            f"content-type:application/json\nhost:{self._host}\n"
            f"x-amz-content-sha256:{payload_hash}\nx-amz-date:{amz_date}\n"
        )
        signed_headers = "content-type;host;x-amz-content-sha256;x-amz-date"
        canonical_request = (
            f"POST\n{path}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
        )
        scope = f"{date_stamp}/{self._region}/{self._service}/aws4_request"
        string_to_sign = (
            "AWS4-HMAC-SHA256\n"
            f"{amz_date}\n{scope}\n"
            f"{hashlib.sha256(canonical_request.encode()).hexdigest()}"
        )
        signing_key = _sigv4_sign(self._secret, date_stamp, self._region, self._service)
        signature = hmac.new(signing_key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
        auth = (
            f"AWS4-HMAC-SHA256 Credential={self._akid}/{scope}, "
            f"SignedHeaders={signed_headers}, Signature={signature}"
        )
        headers = {
            "content-type": "application/json",
            "x-amz-date": amz_date,
            "x-amz-content-sha256": payload_hash,
            "authorization": auth,
        }
        if self._token:
            headers["x-amz-security-token"] = self._token
        return headers

    async def complete(self, role, messages, model, temperature, max_tokens) -> CompletionResult:
        system_parts = [m["content"] for m in messages if m.get("role") == "system"]
        convo = [
            {"role": ("assistant" if m["role"] == "assistant" else "user"), "content": m["content"]}
            for m in messages if m.get("role") in ("user", "assistant")
        ]
        if not convo:
            convo = [{"role": "user", "content": "\n".join(system_parts) or ""}]
        payload: dict[str, Any] = {
            "anthropic_version": "bedrock-2023-05-31",
            "max_tokens": max_tokens,
            "temperature": temperature,
            "messages": convo,
        }
        if system_parts:
            payload["system"] = "\n\n".join(system_parts)
        body = json.dumps(payload).encode("utf-8")
        path = f"/model/{model}/invoke"

        async def _post():
            # Re-sign on every attempt: a SigV4 signature is bound to its x-amz-date and
            # a replayed one is rejected outside the service's clock skew window, so a
            # retry that reused the first signature would fail as an auth error and
            # misreport a transient throttle as a credential problem.
            resp = await self._client.post(
                path, headers=self._signed_headers(path, body), content=body
            )
            resp.raise_for_status()
            return resp

        resp = await with_retry(_post)
        data = resp.json()
        text = "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")
        usage = data.get("usage", {})
        return CompletionResult(
            text=text,
            prompt_tokens=int(usage.get("input_tokens", _estimate_tokens(str(messages)))),
            completion_tokens=int(usage.get("output_tokens", _estimate_tokens(text))),
            model=model,
            finish_reason=normalise_finish_reason(data.get("stop_reason")),
            usage_estimated=not _usage_complete(usage, "input_tokens", "output_tokens"),
        )

    async def aclose(self) -> None:
        await self._client.aclose()


# --------------------------------------------------------------------------- #
# Google Vertex AI — Gemini generateContent. Auth is a Bearer OAuth access token
# (the caller supplies a short-lived token; we do not mint one — no google-auth
# dep). ``base_url`` + project/location come from the credential. Best-effort.
# --------------------------------------------------------------------------- #
class VertexProvider(BaseProvider):
    """Google Vertex AI (Gemini). The credential is a short-lived OAuth access token
    (Bearer); we do NOT mint one (no google-auth dep). ``base_url`` is the regional
    endpoint (``https://<location>-aiplatform.googleapis.com``) and the path carries
    the project + location + model (publisher ``google``)."""

    def __init__(self, access_token: str, project: str, location: str = "us-central1",
                 base_url: str | None = None) -> None:
        self._token = access_token
        self._project = project
        self._location = (location or "us-central1").strip() or "us-central1"
        host = base_url or f"https://{self._location}-aiplatform.googleapis.com"
        self._client = httpx.AsyncClient(base_url=host, timeout=60.0)

    async def complete(self, role, messages, model, temperature, max_tokens) -> CompletionResult:
        system_parts = [m["content"] for m in messages if m.get("role") == "system"]
        contents = [
            {"role": ("model" if m["role"] == "assistant" else "user"),
             "parts": [{"text": m["content"]}]}
            for m in messages if m.get("role") in ("user", "assistant")
        ]
        if not contents:
            contents = [{"role": "user", "parts": [{"text": "\n".join(system_parts) or ""}]}]
        payload: dict[str, Any] = {
            "contents": contents,
            "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
        }
        if system_parts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
        path = (
            f"/v1/projects/{self._project}/locations/{self._location}"
            f"/publishers/google/models/{model}:generateContent"
        )
        async def _post():
            resp = await self._client.post(
                path,
                headers={
                    "Authorization": f"Bearer {self._token}",
                    "content-type": "application/json",
                },
                json=payload,
            )
            resp.raise_for_status()
            return resp

        resp = await with_retry(_post)
        data = resp.json()
        cands = data.get("candidates", [])
        text = ""
        finish_reason = None
        if cands:
            text = "".join(p.get("text", "") for p in cands[0].get("content", {}).get("parts", []))
            finish_reason = cands[0].get("finishReason")
        meta = data.get("usageMetadata", {})
        return CompletionResult(
            text=text,
            prompt_tokens=int(meta.get("promptTokenCount", _estimate_tokens(str(messages)))),
            completion_tokens=int(meta.get("candidatesTokenCount", _estimate_tokens(text))),
            model=model,
            finish_reason=normalise_finish_reason(finish_reason),
            usage_estimated=not _usage_complete(meta, "promptTokenCount", "candidatesTokenCount"),
        )

    async def aclose(self) -> None:
        await self._client.aclose()


# --------------------------------------------------------------------------- #
# Provider registry (Feature 9) — a name -> factory dispatch table replacing the
# gateway's if/elif. A factory takes the gateway-resolved kwargs (api_key/base_url/
# region/...) and returns a BaseProvider. ``openai_compatible`` is the OpenAI
# provider pointed at a custom base_url (vLLM/Ollama/OpenRouter/Together/Groq). The
# gateway keeps the anthropic/openai/mock paths byte-identical by passing the same
# kwargs they used before; the new providers are best-effort (importable, no new
# dep) and only constructed when explicitly selected.
# --------------------------------------------------------------------------- #
def _make_anthropic(*, api_key: str = "", base_url: str | None = None, **_: Any) -> BaseProvider:
    return AnthropicProvider(api_key, base_url=base_url or "https://api.anthropic.com")


def openai_api_root(base_url: str) -> str:
    """The root an OpenAI-shaped client joins its ``/v1/...`` paths onto.

    Round 16 ([oss] B1): operators type a local endpoint the way LiteLLM, vLLM and
    Ollama document it, ending in ``/v1`` (``http://localhost:4000/v1``). The client
    posts to ``/v1/chat/completions`` and ``/v1/embeddings``, and httpx joins the two
    paths, so a typed ``/v1`` doubled to ``/v1/v1/...`` and every call answered 404.
    One trailing ``/v1`` segment and any trailing slash are removed here; a prefix in
    front of it (``http://h/openai/v1``) is kept. Only the client's root changes: the
    stored URL stays as the operator typed it."""
    url = str(base_url or "").strip().rstrip("/")
    if url.lower().endswith("/v1"):
        url = url[: -len("/v1")].rstrip("/")
    return url


def _openai_base(base_url: str | None) -> str:
    """The client root for a factory: the official host by default, else the custom
    endpoint normalised by :func:`openai_api_root`."""
    root = openai_api_root(base_url) if base_url else ""
    return root or "https://api.openai.com"


def _make_openai(*, api_key: str = "", base_url: str | None = None,
                 service_tier: str | None = None,
                 fallback_to_standard: bool = True, **_: Any) -> BaseProvider:
    return OpenAIProvider(api_key, base_url=_openai_base(base_url),
                          service_tier=service_tier,
                          fallback_to_standard=fallback_to_standard)


def _make_openai_compatible(*, api_key: str = "", base_url: str | None = None,
                            service_tier: str | None = None,
                            fallback_to_standard: bool = True, **_: Any) -> BaseProvider:
    # Same client as ``openai`` (the gateway passes identical kwargs), explicitly
    # marked compatible so streaming tolerates a server without ``stream_options``
    # even when its base_url happens to proxy the official host.
    return OpenAIProvider(api_key, base_url=_openai_base(base_url),
                          service_tier=service_tier,
                          fallback_to_standard=fallback_to_standard,
                          compatible=True)


def _make_mock(**_: Any) -> BaseProvider:
    return MockProvider()


def _make_azure(*, api_key: str = "", base_url: str | None = None,
                api_version: str = "2024-10-21", **_: Any) -> BaseProvider:
    return AzureOpenAIProvider(api_key, base_url or "", api_version=api_version)


def _make_bedrock(*, access_key_id: str = "", secret_access_key: str = "",
                  region: str = "us-east-1", base_url: str | None = None,
                  session_token: str | None = None, **_: Any) -> BaseProvider:
    return BedrockProvider(access_key_id, secret_access_key, region=region,
                           base_url=base_url, session_token=session_token)


def _make_vertex(*, access_token: str = "", project: str = "",
                 location: str = "us-central1", base_url: str | None = None, **_: Any) -> BaseProvider:
    return VertexProvider(access_token, project, location=location, base_url=base_url)


# name -> factory. ``openai_compatible`` aliases the OpenAI factory (a base_url makes
# it self-hosted/aggregator). The gateway falls back to OpenAI shaping for any
# unknown-but-OpenAI-flavoured provider name.
PROVIDER_REGISTRY: dict[str, Any] = {
    "anthropic": _make_anthropic,
    "openai": _make_openai,
    "mock": _make_mock,
    "azure": _make_azure,
    "bedrock": _make_bedrock,
    "vertex": _make_vertex,
    "openai_compatible": _make_openai_compatible,
}

#: Provider NAMES whose built-in client streams text incrementally (SPEC §6.3). Every
#: other name — azure, bedrock, vertex, mock and entry-point providers — gets the
#: one-shot ``complete_stream`` default, so Live text is reported unavailable for it.
TEXT_STREAMING_PROVIDERS = frozenset({"openai", "openai_compatible", "anthropic"})
_BUILTIN_STREAMING_FACTORIES = {name: PROVIDER_REGISTRY[name] for name in TEXT_STREAMING_PROVIDERS}


def provider_streams_text(provider: str) -> bool:
    """True when the client registered under ``provider`` truly streams.

    A name-level answer for callers that hold only configuration. A name shadowed by
    an entry-point plugin answers False: the plugin's client is not ours, so its
    streaming cannot be vouched for. The gateway's
    :meth:`LLMGateway.text_streaming_supported` additionally honours an injected
    provider instance (tests, Demo Mode) by its own ``streams_text``."""
    name = str(provider or "").strip().lower()
    return (
        name in TEXT_STREAMING_PROVIDERS
        and PROVIDER_REGISTRY.get(name) is _BUILTIN_STREAMING_FACTORIES[name]
    )

# Entry-point group third-party LLM providers register under. A ``pip install
# tlsoc-llm-<x>`` declaring ``[project.entry-points."tlsoc.llm_providers"]`` whose
# object is a ``(name, factory)`` pair (or a factory with a ``provider_name``) is
# MERGED into PROVIDER_REGISTRY without a core change (Round 5 / Coupling-F). A
# discovered provider still returns raw completions to the gateway — it NEVER writes a
# UsageDoc itself, so the single-ledger-write choke point (#6) is untouched.
ENTRY_POINT_GROUP = "tlsoc.llm_providers"
_LLM_DISCOVERED = False


def _register_discovered(obj: Any) -> None:
    """Merge one discovered LLM-provider entry-point object into PROVIDER_REGISTRY.

    Accepts either a ``(name, factory)`` pair OR a factory that carries a
    ``provider_name`` attribute. A built-in name is never silently shadowed unless the
    plugin explicitly reuses it (logged "overridden by"), mirroring the connector/
    enrichment precedence contract."""
    name: str | None = None
    factory: Any = None
    if isinstance(obj, (tuple, list)) and len(obj) == 2:
        name, factory = str(obj[0]).strip().lower(), obj[1]
    elif callable(obj):
        factory = obj
        name = str(getattr(obj, "provider_name", "") or "").strip().lower() or None
    if not name or factory is None:
        logger.warning("LLM provider entry point %s has no resolvable (name, factory); skipping", obj)
        return
    if name in PROVIDER_REGISTRY and PROVIDER_REGISTRY[name] is not factory:
        logger.info("LLM provider '%s' overridden by %s", name, getattr(factory, "__name__", factory))
    PROVIDER_REGISTRY[name] = factory


def ensure_providers_discovered() -> None:
    """Discover + merge any ``tlsoc.llm_providers`` third-party factories (once).

    Fully isolated + warned end-to-end via the shared plugin discovery helper — a bad
    plugin can never break provider construction or startup. Idempotent."""
    global _LLM_DISCOVERED
    if _LLM_DISCOVERED:
        return
    _LLM_DISCOVERED = True
    try:
        from ..plugins.registry import discover_entry_points

        discover_entry_points(
            ENTRY_POINT_GROUP, _register_discovered, what="LLM provider", log=logger,
        )
    except Exception as exc:  # noqa: BLE001 — discovery must never break the gateway
        logger.warning("LLM provider discovery failed: %s", exc)


def _hash_embed(text: str, dim: int = 256) -> list[float]:
    import hashlib
    import math

    vec = [0.0] * dim
    for token in text.lower().split():
        h = int(hashlib.md5(token.encode()).hexdigest(), 16)
        vec[h % dim] += 1.0
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]
