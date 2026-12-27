/**
 * The Health section after its review: keyboard focus survives Refresh, Copy diagnostics and
 * "Try again"; every computed figure, the verdict and each state word has an Explain; the
 * copy that read wrong (providers in the Demo, a phone source never polled, the platform row
 * without the versions) says what it means. The read is mocked with the part 1 samples.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { readMock, supportMock } = vi.hoisted(() => ({ readMock: vi.fn(), supportMock: vi.fn() }));

vi.mock('@/lib/api-health', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api-health')>();
  return { ...actual, getRuntimeHealth: readMock, getHealthSupport: supportMock };
});

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn().mockResolvedValue(true) }));

import { ApiError } from '@/lib/api';
import type { RuntimeHealth } from '@/lib/types-health';
import { TooltipProvider } from '@/ui/tooltip';

import HealthSection from '../HealthSection';
import { demoSample, realSample, supportSample } from './fixtures';

function renderSection() {
  return render(
    <TooltipProvider>
      <HealthSection />
    </TooltipProvider>,
  );
}

const loaded = () => screen.findByTestId('health-verdict');
const refreshButton = () => screen.getByRole('button', { name: 'Refresh health' });

/** A read that stays in flight until the test settles it. */
function pending<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// I43: the section draws its figures only once its groups, a second chunk, have loaded. Load
// it once before the file, so a case's one second wait for the verdict never covers its first,
// cold load.
beforeAll(async () => {
  await import('@/soc/health/HealthGroups');
});

beforeEach(() => {
  readMock.mockReset();
  supportMock.mockReset();
  window.localStorage.clear();
  window.location.hash = '#/settings?s=health';
});

describe('keyboard focus stays on the page (HX-2)', () => {
  it('Refresh stays focusable and focused while its read runs and after it lands', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const read = pending<RuntimeHealth>();
    readMock.mockReturnValueOnce(read.promise);
    const button = refreshButton();
    // Refresh opens its tooltip on keyboard focus (a state update), so focus it inside act.
    act(() => button.focus());
    fireEvent.click(button);
    // Busy, not disabled: a disabled focused button drops the keyboard to the page.
    await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'true'));
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(document.activeElement).toBe(button);
    // A second press while busy starts no second read.
    const calls = readMock.mock.calls.length;
    fireEvent.click(button);
    expect(readMock.mock.calls.length).toBe(calls);
    await act(async () => read.resolve(realSample()));
    await waitFor(() => expect(button).toHaveAttribute('aria-busy', 'false'));
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(document.activeElement).toBe(button);
  });

  it('Copy diagnostics keeps focus while it copies and after "Copied"', async () => {
    readMock.mockResolvedValue(realSample());
    const support = pending<ReturnType<typeof supportSample>>();
    supportMock.mockReturnValue(support.promise);
    renderSection();
    await loaded();
    const button = screen.getByRole('button', { name: 'Copy diagnostics' });
    button.focus();
    fireEvent.click(button);
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(supportMock).toHaveBeenCalledTimes(1);
    await act(async () => support.resolve(supportSample()));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button).not.toHaveAttribute('aria-disabled');
  });

  it('a "Try again" that succeeds moves focus to Refresh instead of the page', async () => {
    readMock.mockResolvedValueOnce(realSample()).mockRejectedValueOnce(new ApiError(0, 'down'));
    renderSection();
    await loaded();
    fireEvent.click(refreshButton());
    await screen.findByText(/Refresh failed · figures from/);
    const retry = within(screen.getByTestId('health-checked')).getByRole('button', { name: 'Try again' });
    retry.focus();
    readMock.mockResolvedValueOnce(realSample());
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByTestId('health-checked').textContent).toMatch(/^Checked/));
    await waitFor(() => expect(document.activeElement).toBe(refreshButton()));
  });

  it('a "Try again" on the error page that succeeds moves focus to Refresh', async () => {
    readMock.mockRejectedValueOnce(new ApiError(0, 'down'));
    renderSection();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    retry.focus();
    readMock.mockResolvedValue(realSample());
    fireEvent.click(retry);
    await loaded();
    await waitFor(() => expect(document.activeElement).toBe(refreshButton()));
  });

  it('a "Try again" that fails again keeps focus on it', async () => {
    readMock.mockResolvedValueOnce(realSample()).mockRejectedValue(new ApiError(0, 'down'));
    renderSection();
    await loaded();
    fireEvent.click(refreshButton());
    const retry = await within(screen.getByTestId('health-checked')).findByRole('button', { name: 'Try again' });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(readMock).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByTestId('health-checked').textContent).toMatch(/Refresh failed/));
    expect(document.activeElement).toBe(retry);
  });
});

describe('every figure explains itself (HX-3)', () => {
  it('the verdict, each group state word and the computed row figures are Explain triggers', async () => {
    const h = realSample();
    h.application.event_loop = { ...h.application.event_loop, available: true, p99_ms: 5, worst_ms: 6, samples: 600 };
    h.application.api = { ...h.application.api, requests: 1350, server_errors: 0, per_minute: 135, server_error_fraction: 0, latency_p95_ms: 50 };
    h.ai.calls = { ...h.ai.calls, calls: 4, errors: 1, error_rate: 0.25, latency_p95_ms: 3000 };
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    const metrics = [...document.querySelectorAll('[data-explain-trigger]')].map((el) =>
      el.getAttribute('data-explain-metric'),
    );
    expect(metrics).toEqual(
      expect.arrayContaining([
        'health_verdict',
        'health_section_application',
        'health_section_store',
        'health_section_sources',
        'health_section_ai',
        'health_section_background',
        'health_section_realtime',
        'health_section_caches',
        'health_memory',
        'health_loop_p99',
        'health_api',
        'health_disk',
        'health_store_latency',
        'health_model_calls',
      ]),
    );
    // The verdict trigger wraps the word, which still reads alone.
    expect(screen.getByTestId('health-verdict').textContent).toBe('Degraded');
    expect(screen.getByTestId('health-verdict').closest('[data-explain-trigger]')).not.toBeNull();
  });

  it('a strip tile shows its state word with a hover explanation and stays one button', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const strip = screen.getByRole('group', { name: 'Health by subsystem' });
    // No trigger button nests inside a tile button.
    expect(strip.querySelectorAll('button button')).toHaveLength(0);
    expect(strip.querySelectorAll('[data-health-state]')).toHaveLength(8);
  });

  it('the verdict panel says how the checks produce it, with the counts', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const trigger = screen.getByTestId('health-verdict').closest('button') as HTMLButtonElement;
    fireEvent.click(trigger);
    const panel = await screen.findByRole('dialog');
    expect(panel.textContent).toContain('Unhealthy when a check that stops a part holds');
    expect(panel.textContent).toContain('notes never change it');
  });
});

describe('copy that reads what it means (HX-7, HX-8, HX-9)', () => {
  it('in the Demo, Providers says the Demo calls are simulated instead of "No provider calls yet"', async () => {
    const h = demoSample();
    h.ai.providers = [];
    h.ai.calls = { ...h.ai.calls, calls: 1 };
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    const ai = document.getElementById('health-ai') as HTMLElement;
    expect(ai.textContent).toContain("No calls to a real provider (the Demo's calls are simulated)");
    expect(ai.textContent).not.toContain('No provider calls yet');
  });

  it('a phone row names a pull source that was never polled and uses one rate format', async () => {
    const h = realSample();
    const rows = h.sources.rows ?? [];
    h.sources.rows = [{ ...rows[0], kind: 'pull', last_poll_at: null, events_per_min: 0 }];
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    const list = screen.getByRole('list', { name: 'Sources' });
    expect(list.textContent).toContain('Never polled · 0 a minute');
    expect(list.textContent).not.toMatch(/Never ·/);
    expect(list.textContent).not.toContain('0.0');
  });

  it('without the versions the Details row is labelled Platform, not Python', async () => {
    const h = realSample();
    h.application.python_version = null;
    h.application.python_implementation = null;
    h.application.libraries = {};
    h.restricted = ['runtime_versions'];
    readMock.mockResolvedValue(h);
    renderSection();
    await loaded();
    const app = document.getElementById('health-application') as HTMLElement;
    const terms = [...app.querySelectorAll('dt')].map((dt) => dt.textContent);
    expect(terms).toContain('Platform');
    expect(terms).not.toContain('Python');
  });

  it('with the versions the row reads Python with the interpreter', async () => {
    readMock.mockResolvedValue(realSample());
    renderSection();
    await loaded();
    const app = document.getElementById('health-application') as HTMLElement;
    expect([...app.querySelectorAll('dt')].map((dt) => dt.textContent)).toContain('Python');
  });
});
