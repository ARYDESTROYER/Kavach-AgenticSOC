/**
 * Round 21 (KGD SPEC 5.9.1, 11.3): the trigger and its region. The panel module is replaced
 * by a controllable factory, so the loading frame, a loaded panel and a failed chunk can each
 * be held on screen.
 */
import * as React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type PanelModule = { default: React.ComponentType<{ guideId: string }> };

const loader = vi.hoisted(() => ({
  next: null as null | (() => Promise<PanelModule>),
}));


const reduced = vi.hoisted(() => ({ on: false }));
vi.mock('@/soc/hooks/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => reduced.on }));

import type * as TriggerModule from '../KeyGuideTrigger';

// React.lazy keeps the first result of its loader for the module's life, so each test
// loads a fresh copy of the trigger module and its own loader runs.
let KeyGuideTrigger: typeof TriggerModule.KeyGuideTrigger;
let GUIDE_COLLAPSE_MS: number;

function FakePanel({ guideId }: { guideId: string }) {
  return (
    <div data-testid="fake-panel">
      {guideId}
      <button type="button">Inside the guide</button>
    </div>
  );
}

const resolved = (): Promise<PanelModule> => Promise.resolve({ default: FakePanel });

function Host(): React.ReactElement {
  return (
    <div>
      <KeyGuideTrigger surface="source" id="elasticsearch" field="es_api_key" />
      <button type="button">After the guide</button>
    </div>
  );
}

beforeEach(async () => {
  reduced.on = false;
  loader.next = resolved;
  vi.resetModules();
  // The panel module is replaced afresh for each test: its factory runs when the trigger
  // first opens and waits on the loader the test set.
  vi.doMock('../KeyGuidePanel', () => {
    if (!loader.next) throw new Error('no loader set');
    return loader.next();
  });
  const mod = await import('../KeyGuideTrigger');
  KeyGuideTrigger = mod.KeyGuideTrigger;
  GUIDE_COLLAPSE_MS = mod.GUIDE_COLLAPSE_MS;
});
afterEach(() => {
  vi.useRealTimers();
});

describe('KeyGuideTrigger', () => {
  it('renders nothing without a guide', () => {
    const { container } = render(<KeyGuideTrigger surface="source" id="syslog" field="port" />);
    expect(container).toBeEmptyDOMElement();
  });

  // Review KGD2-C5: closed, the region has no role and no name, so a query by the field's
  // own label never meets the guide's title; open, it is named from the index before the
  // chunk loads.
  it('names its region from the index only while it is shown, before the chunk loads', async () => {
    let finish: (m: PanelModule) => void = () => {};
    loader.next = () => new Promise<PanelModule>((resolve) => (finish = resolve));
    render(<Host />);
    const trigger = screen.getByRole('button', { name: 'Where do I find this?' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    const region = document.getElementById(trigger.getAttribute('aria-controls') as string);
    expect(region).not.toBeNull();
    expect(region).not.toHaveAttribute('role');
    expect(region).not.toHaveAttribute('aria-label');
    expect(screen.queryByLabelText(/Elasticsearch API key/)).toBeNull();
    expect(region).toHaveAttribute('hidden');
    expect(region).toHaveAttribute('inert');
    expect(region).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(trigger);
    expect(await screen.findByTestId('key-guide-loading')).toBeInTheDocument();
    expect(region).toHaveAttribute('role', 'region');
    expect(region).toHaveAttribute('aria-label', 'Create a read-only Elasticsearch API key');
    await act(async () => finish({ default: FakePanel }));
  });

  it('opens in place, keeps focus on the trigger and loads the panel', async () => {
    render(<Host />);
    const trigger = screen.getByRole('button', { name: 'Where do I find this?' });
    trigger.focus();
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(document.activeElement).toBe(trigger);
    expect(await screen.findByTestId('fake-panel')).toHaveTextContent('elasticsearch-read-key');
    const region = screen.getByRole('region', { name: 'Create a read-only Elasticsearch API key' });
    expect(region).not.toHaveAttribute('hidden');
    expect(region).not.toHaveAttribute('inert');
    expect(region).not.toHaveAttribute('aria-hidden');
  });

  it('shows the loading frame with its label while the chunk loads', async () => {
    let finish: (m: PanelModule) => void = () => {};
    loader.next = () => new Promise<PanelModule>((resolve) => (finish = resolve));
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Where do I find this?' }));
    const frame = await screen.findByTestId('key-guide-loading');
    expect(frame).toHaveTextContent('Loading the steps');
    expect(frame.querySelector('[data-loading-status]')).toHaveClass('loading-reveal');
    await act(async () => finish({ default: FakePanel }));
    expect(await screen.findByTestId('fake-panel')).toBeInTheDocument();
  });

  it('keeps the trigger and a Help Center link when the chunk cannot load', async () => {
    loader.next = () => Promise.reject(new Error('chunk failed'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Where do I find this?' }));
    expect(await screen.findByText('The steps could not load. Reload the page to try again.')).toBeInTheDocument();
    // Review KX-11: announced politely, with the warning glyph.
    const failed = screen.getByTestId('key-guide-failed');
    expect(failed).toHaveAttribute('role', 'status');
    expect(failed.querySelector('svg.text-warning-text')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Create a read-only Elasticsearch API key' })).toContainElement(failed);
    const link = screen.getByRole('link', { name: /Open in Help Center/ });
    expect(link).toHaveAttribute('href', '/docs/0.2/sources/keys/#elasticsearch-read-key');
    expect(screen.getByRole('button', { name: 'Where do I find this?' })).toBeInTheDocument();
    spy.mockRestore();
  });

  it('a closed guide is unreachable: inert, aria-hidden, then hidden after its collapse', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<Host />);
    const trigger = screen.getByRole('button', { name: 'Where do I find this?' });
    fireEvent.click(trigger);
    await screen.findByTestId('fake-panel');
    fireEvent.click(trigger);
    const region = document.getElementById(trigger.getAttribute('aria-controls') as string) as HTMLElement;
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(region).toHaveAttribute('inert');
    expect(region).toHaveAttribute('aria-hidden', 'true');
    expect(region).not.toHaveAttribute('hidden');
    act(() => {
      vi.advanceTimersByTime(GUIDE_COLLAPSE_MS);
    });
    expect(region).toHaveAttribute('hidden');
    // The panel stays mounted, so its state is kept for the next open.
    expect(screen.getByTestId('fake-panel')).toBeInTheDocument();
    vi.useRealTimers();
    trigger.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After the guide' }));
  });

  it('under reduced motion a closed guide is hidden at once', async () => {
    reduced.on = true;
    render(<Host />);
    const trigger = screen.getByRole('button', { name: 'Where do I find this?' });
    fireEvent.click(trigger);
    await screen.findByTestId('fake-panel');
    fireEvent.click(trigger);
    const region = document.getElementById(trigger.getAttribute('aria-controls') as string) as HTMLElement;
    expect(region).toHaveAttribute('hidden');
    expect(region).toHaveAttribute('inert');
  });

  // Review KGD2-C8: the failure line's Help Center address is the one `docsArticleUrl` builds
  // (the trigger keeps its own copy so its chunk stays off the Settings preload lists).
  it('builds the same Help Center address as docsArticleUrl', async () => {
    const { guideHelpUrl } = await import('../KeyGuideTrigger');
    const { docsArticleUrl } = await import('@/lib/docs-url');
    for (const version of ['0.2.2', '1.10.0', 'unknown', ' 0.3.0 ']) {
      for (const help of ['sources/keys/#x', '/administration/keys/', 'sources/keys/']) {
        expect(guideHelpUrl({ help }, version)).toBe(docsArticleUrl(help, version));
      }
    }
  });

  // Review KX-17: the loading frame is drawn like the panel it becomes.
  it('draws the loading frame with the panel frame', async () => {
    const { GUIDE_FRAME } = await import('../KeyGuideTrigger');
    loader.next = () => new Promise<PanelModule>(() => {});
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Where do I find this?' }));
    const frame = await screen.findByTestId('key-guide-loading');
    for (const name of GUIDE_FRAME.split(' ')) expect(frame).toHaveClass(name);
  });

  it('takes a label for Browse connectors', () => {
    render(<KeyGuideTrigger surface="source" id="elasticsearch" field="es_url" label="Find your Elastic Cloud endpoint" />);
    expect(screen.getByRole('button', { name: 'Find your Elastic Cloud endpoint' })).toBeInTheDocument();
  });
});
