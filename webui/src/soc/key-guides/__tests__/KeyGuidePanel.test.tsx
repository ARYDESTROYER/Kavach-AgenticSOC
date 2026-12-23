/**
 * Round 21 (KGD SPEC 5.9.2, 11.3): the guide panel on the generated guide data.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const theme = vi.hoisted(() => ({ isDark: false }));
vi.mock('@/soc/theme', () => ({ useTheme: () => ({ isDark: theme.isDark }) }));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const clipboard = vi.hoisted(() => ({ copied: [] as string[] }));
vi.mock('@/lib/clipboard', () => ({
  copyText: async (text: string) => {
    clipboard.copied.push(text);
    return true;
  },
}));

import KeyGuidePanel, { checkedOnText, guideById, pictureCaption } from '../KeyGuidePanel';

/** A ResizeObserver that reports `width` as the content box of the guide panel. */
function observeWidth(width: number) {
  class FixedObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) {
      if (!(target as HTMLElement).dataset?.testid?.startsWith('key-guide-panel')) return;
      const size = { inlineSize: width, blockSize: 400 } as ResizeObserverSize;
      this.callback(
        [{ target, contentBoxSize: [size], contentRect: { width } } as unknown as ResizeObserverEntry],
        this as unknown as ResizeObserver,
      );
    }
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', FixedObserver);
}

beforeEach(() => {
  theme.isDark = false;
  clipboard.copied = [];
  toast.success.mockReset();
  toast.error.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('KeyGuidePanel', () => {
  it('shows the title, the checked-on stamp, the warnings and every step', () => {
    observeWidth(400);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    expect(screen.getByRole('heading', { level: 4, name: 'Create a read-only Elasticsearch API key' })).toBeInTheDocument();
    expect(screen.getByTestId('key-guide-stamp')).toHaveTextContent(
      'Checked on 22 Dec 2026 against Kibana 8.19 and the Elastic API key documentation.',
    );
    expect(screen.getByRole('note')).toHaveTextContent('Kibana shows the key only once.');
    const steps = within(screen.getByTestId('key-guide-panel')).getAllByRole('listitem');
    expect(steps).toHaveLength(guideById('elasticsearch-read-key')?.steps.length ?? -1);
    expect(checkedOnText({ verified_on: '2026-12-22', verified_against: 'x' })).toBe('Checked on 22 Dec 2026 against x.');
  });

  it('copies the code shown and toasts Copied, never the value', async () => {
    observeWidth(400);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy the code for step 3' }));
    });
    expect(clipboard.copied[0]).toContain('"agentic_soc_read"');
    expect(toast.success).toHaveBeenCalledWith('Copied');
    expect(screen.getByRole('region', { name: 'Code for step 3' }).tagName).toBe('PRE');
  });

  it('writes the source patterns in and says whose they are', () => {
    observeWidth(400);
    const { unmount } = render(
      <KeyGuidePanel guideId="elasticsearch-read-key" patterns={{ values: ['logs-*', 'all-logs-*'], of: 'source' }} />,
    );
    expect(screen.getByTestId('key-guide-code-3')).toHaveTextContent('"names": ["logs-*","all-logs-*"]');
    expect(screen.getByTestId('key-guide-code-5')).toHaveTextContent('"names": ["logs-*","all-logs-*"]');
    expect(screen.getAllByText('Uses the index patterns this source reads.')).toHaveLength(2);
    unmount();
    render(<KeyGuidePanel guideId="elasticsearch-read-key" patterns={{ values: ['soc-*'], of: 'deployment' }} />);
    expect(screen.getAllByText('Uses the index patterns this deployment reads.')).toHaveLength(2);
  });

  it('keeps the placeholder and no patterns line for a bare star', () => {
    observeWidth(400);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" patterns={{ values: ['*'], of: 'source' }} />);
    expect(screen.getByTestId('key-guide-code-3')).toHaveTextContent('"names": ["all-logs-*"]');
    expect(screen.queryByTestId('key-guide-patterns-line')).toBeNull();
  });

  it('shows the viewer from a 38rem content box, with its buttons and live text', () => {
    observeWidth(608);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    const viewer = screen.getByTestId('key-guide-viewer');
    // Three drawings, then this Console's picture on step 6.
    expect(within(viewer).getByText('Picture 1 of 4')).toBeInTheDocument();
    expect(screen.getByTestId('key-guide-caption')).toHaveTextContent('Step 2: open API keys');
    expect(within(viewer).getByText('A drawing of where things are, not a screenshot.')).toBeInTheDocument();
    const previous = within(viewer).getByRole('button', { name: 'Previous picture' });
    const next = within(viewer).getByRole('button', { name: 'Next picture' });
    expect(previous).toBeDisabled();
    fireEvent.click(next);
    expect(screen.getByTestId('key-guide-live')).toHaveTextContent('Picture 2 of 4: step 3');
    expect(within(viewer).getByText('Picture 2 of 4')).toBeInTheDocument();
    const see = screen.getByRole('button', { name: 'See the picture for step 4' });
    see.focus();
    fireEvent.click(see);
    expect(document.activeElement).toBe(see);
    expect(screen.getByTestId('key-guide-live')).toHaveTextContent('Picture 3 of 4: step 4');
    fireEvent.click(within(viewer).getByRole('button', { name: 'Next picture' }));
    expect(screen.getByTestId('key-guide-live')).toHaveTextContent('Picture 4 of 4: step 6');
    expect(screen.getByTestId('key-guide-caption')).toHaveTextContent('Step 6. In this Console');
    expect(within(viewer).getByText('From this Console.')).toBeInTheDocument();
    expect(within(viewer).getByTestId('key-guide-picture')).toHaveAttribute(
      'src',
      '/docs/0.2/assets/guides/console/guide-elastic-connect-light.webp',
    );
    expect(within(viewer).getByRole('button', { name: 'Next picture' })).toBeDisabled();
  });

  it('shows no viewer just under 38rem; See the picture opens the picture full size', async () => {
    observeWidth(607);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    expect(screen.queryByTestId('key-guide-viewer')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'See the picture for step 2' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Step 2: open API keys')).toBeInTheDocument();
    const img = within(dialog).getByTestId('key-guide-lightbox-picture');
    expect(img).toHaveAttribute('src', '/docs/0.2/assets/guides/elasticsearch-read-key/open-light.svg');
    expect((img as HTMLImageElement).style.maxWidth).toBe('min(100%, 640px)');
  });

  it('never shows a picture wider than its data width, and the dark picture in the dark theme', () => {
    theme.isDark = true;
    observeWidth(900);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    const img = screen.getByTestId('key-guide-picture') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('/docs/0.2/assets/guides/elasticsearch-read-key/open-dark.svg');
    expect(img).toHaveAttribute('width', '640');
    expect(img).toHaveAttribute('loading', 'eager');
    expect(img.style.maxWidth).toBe('min(100%, 640px)');
  });

  it('replaces a missing picture with a line and drops Enlarge', () => {
    observeWidth(700);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    fireEvent.error(screen.getByTestId('key-guide-picture'));
    expect(screen.getByText('The picture is not available here. The steps are complete without it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enlarge' })).toBeNull();
  });

  it('opens official links in a new tab with no referrer and links the Help Center', () => {
    observeWidth(400);
    render(<KeyGuidePanel guideId="elastic-cloud-endpoint" />);
    const official = screen.getByRole('link', { name: /Elastic documentation: Find your connection details/ });
    expect(official).toHaveAttribute('target', '_blank');
    expect(official).toHaveAttribute('rel', 'noopener noreferrer');
    expect(official).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(official).toHaveTextContent('(opens in a new tab)');
    expect(screen.getByTestId('key-guide-help')).toHaveAttribute('href', '/docs/0.2/sources/keys/#elastic-cloud-endpoint');
    expect(screen.getByRole('link', { name: /See also: Create a read-only Elasticsearch API key/ })).toHaveAttribute(
      'href',
      '/docs/0.2/sources/keys/#elasticsearch-read-key',
    );
  });

  it('makes no API request', () => {
    observeWidth(700);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    render(<KeyGuidePanel guideId="virustotal-key" />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge' }));
    expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('/api'))).toEqual([]);
  });

  it('leads a caption with its step unless the title names it', () => {
    expect(pictureCaption(6, { title: 'In this Console' })).toBe('Step 6. In this Console');
    expect(pictureCaption(2, { title: 'Step 2: open API keys' })).toBe('Step 2: open API keys');
  });
});
