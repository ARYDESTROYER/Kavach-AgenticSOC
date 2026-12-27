/**
 * Round 21 (KGD SPEC 5.9.2, 11.3): the guide panel on the generated guide data.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

expect.extend(toHaveNoViolations);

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
import { KeyGuideTrigger } from '../KeyGuideTrigger';

/**
 * A ResizeObserver that reports `width` as the content box of the guide panel and, when
 * given, `others[testid]` for other observed boxes (the viewer's picture frame, the
 * lightbox's area).
 */
function observeWidth(width: number, others: Record<string, number> = {}) {
  class FixedObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) {
      const id = (target as HTMLElement).dataset?.testid ?? '';
      const reported = id.startsWith('key-guide-panel') ? width : others[id];
      if (reported === undefined) return;
      const size = { inlineSize: reported, blockSize: 400 } as ResizeObserverSize;
      this.callback(
        [{ target, contentBoxSize: [size], contentRect: { width: reported } } as unknown as ResizeObserverEntry],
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

  // Review KGD2-C2: the clipboard gets the code as shown, with the source's patterns written
  // in, never the request for the placeholder pattern.
  it('copies the code with the patterns written in', async () => {
    observeWidth(400);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" patterns={{ values: ['logs-a-*', 'logs-b-*'], of: 'source' }} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy the code for step 3' }));
    });
    expect(clipboard.copied[0]).toContain('["logs-a-*", "logs-b-*"]');
    expect(clipboard.copied[0]).not.toContain('["all-logs-*"]');
    expect(clipboard.copied[0]).toBe(screen.getByTestId('key-guide-code-3').textContent);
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
    expect(screen.getByTestId('key-guide-code-3')).toHaveTextContent('"names": ["logs-*", "all-logs-*"]');
    expect(screen.getByTestId('key-guide-code-5')).toHaveTextContent('"names": ["logs-*", "all-logs-*"]');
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
    expect(previous).toHaveAttribute('aria-disabled', 'true');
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
    // Review KX-15: this Console's picture is titled like a drawing, by its step and what it shows.
    expect(screen.getByTestId('key-guide-caption')).toHaveTextContent('Step 6: paste the key into API key (read-only)');
    expect(within(viewer).getByText('From this Console.')).toBeInTheDocument();
    expect(within(viewer).getByTestId('key-guide-picture')).toHaveAttribute(
      'src',
      '/docs/0.2/assets/guides/console/guide-elastic-connect-light.webp',
    );
    expect(within(viewer).getByRole('button', { name: 'Next picture' })).toHaveAttribute('aria-disabled', 'true');
  });

  // Review KX-2: a button that reaches its end stays focusable (never `disabled`), so the
  // focus that pressed it stays where it was, and a press there changes nothing.
  it('keeps the pressed button focusable at either end of the pictures', () => {
    observeWidth(608);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    const viewer = screen.getByTestId('key-guide-viewer');
    const next = within(viewer).getByRole('button', { name: 'Next picture' });
    next.focus();
    for (let i = 0; i < 5; i += 1) fireEvent.click(next);
    expect(next).not.toBeDisabled();
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(document.activeElement).toBe(next);
    expect(within(viewer).getByText('Picture 4 of 4')).toBeInTheDocument();
    const previous = within(viewer).getByRole('button', { name: 'Previous picture' });
    expect(previous).not.toHaveAttribute('aria-disabled');
    for (let i = 0; i < 5; i += 1) fireEvent.click(previous);
    expect(previous).not.toBeDisabled();
    expect(previous).toHaveAttribute('aria-disabled', 'true');
    expect(within(viewer).getByText('Picture 1 of 4')).toBeInTheDocument();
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
    // Review KX-7: full size is the picture's own size, and the dialog is as wide as it.
    expect((img as HTMLImageElement).style.width).toBe('640px');
    expect((img as HTMLImageElement).style.maxWidth).toBe('none');
    expect(screen.getByTestId('key-guide-lightbox').style.maxWidth).toBe('min(96vw, 682px)');
  });

  // Review KX-7: on a screen narrower than the picture, the picture keeps its own size in an
  // area the keyboard can scroll, never scaled down below its drawn text.
  it('lets a phone pan the full-size picture from the keyboard', async () => {
    observeWidth(340, { 'key-guide-lightbox-area': 340 });
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    fireEvent.click(screen.getByRole('button', { name: 'See the picture for step 2' }));
    const dialog = await screen.findByRole('dialog');
    const area = within(dialog).getByRole('region', { name: 'The picture at full size. Scroll to see all of it.' });
    expect(area).toHaveAttribute('tabindex', '0');
    expect((within(area).getByTestId('key-guide-lightbox-picture') as HTMLImageElement).style.width).toBe('640px');
  });

  // Review KGD2-C7 (3): the full-size dialog hands focus back to the button that opened it.
  it('returns focus to See the picture when the full-size picture closes', async () => {
    observeWidth(607);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    const see = screen.getByRole('button', { name: 'See the picture for step 2' });
    see.focus();
    fireEvent.click(see);
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(see));
  });

  // Review KX-7: Enlarge is offered only while the viewer draws the picture narrower than
  // its own width; at its own width there is nothing larger to show.
  it('offers Enlarge only while the picture is drawn below its own width', () => {
    observeWidth(700, { 'key-guide-picture-frame': 640 });
    const { unmount } = render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    expect(screen.queryByRole('button', { name: 'Enlarge' })).toBeNull();
    unmount();
    observeWidth(620, { 'key-guide-picture-frame': 600 });
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    expect(screen.getByRole('button', { name: 'Enlarge' })).toBeInTheDocument();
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

  // Review KX-12: the pictures all come from the same bundle, so one that fails means none
  // is there: the viewer and every See the picture go, and one line says so.
  it('says once that the pictures are missing and drops the viewer and its buttons', () => {
    observeWidth(700);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    fireEvent.error(screen.getByTestId('key-guide-picture'));
    expect(screen.getAllByText('The picture is not available here. The steps are complete without it.')).toHaveLength(1);
    expect(screen.queryByTestId('key-guide-viewer')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Enlarge' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next picture' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^See the picture/ })).toBeNull();
    expect(screen.queryByText(/Picture \d of/)).toBeNull();
  });

  it('on a phone, a missing full-size picture takes See the picture away and keeps focus in the panel', async () => {
    observeWidth(400);
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    const see = screen.getByRole('button', { name: 'See the picture for step 2' });
    see.focus();
    fireEvent.click(see);
    const dialog = await screen.findByRole('dialog');
    fireEvent.error(within(dialog).getByTestId('key-guide-lightbox-picture'));
    expect(within(dialog).getByText('The picture is not available here. The steps are complete without it.')).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('button', { name: /^See the picture/ })).toBeNull();
    const line = screen.getByTestId('key-guide-picture-missing');
    await vi.waitFor(() => expect(document.activeElement).toBe(line));
  });

  // Review KX-17: the panel keeps a hairline edge on a panel of its own fill (a Settings row),
  // the same frame the trigger's loading state draws.
  it('draws the frame the loading state draws', async () => {
    observeWidth(400);
    const { GUIDE_FRAME } = await import('../KeyGuideTrigger');
    render(<KeyGuidePanel guideId="elasticsearch-read-key" />);
    const panel = screen.getByTestId('key-guide-panel');
    for (const name of GUIDE_FRAME.split(' ')) expect(panel).toHaveClass(name);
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
    // Review KX-13: every footer link leads with the new-tab glyph, so their text lines up.
    for (const link of within(screen.getByTestId('key-guide-panel')).getAllByRole('link')) {
      expect(link.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    }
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

  // V-CON-2 (I54): the Demo Elasticsearch source's Configuration tab opens both of its guides
  // at once. Each picture viewer is named after its own guide, so the two are two landmarks of
  // two names; axe's landmark-unique is a best practice rule the WCAG sets leave out, so it is
  // run by name.
  it('names each picture viewer after its guide, so two open guides are two landmarks of two names', async () => {
    observeWidth(608);
    const { container } = render(
      <main>
        <KeyGuideTrigger surface="source" id="elasticsearch" field="es_url" />
        <KeyGuideTrigger surface="source" id="elasticsearch" field="es_api_key" />
      </main>,
    );
    for (const trigger of screen.getAllByRole('button', { name: 'Where do I find this?' })) fireEvent.click(trigger);
    await waitFor(() => expect(screen.getAllByTestId('key-guide-viewer')).toHaveLength(2));
    const results = await act(() => axe(container, { runOnly: { type: 'rule', values: ['landmark-unique'] } }));
    expect(results).toHaveNoViolations();
    expect(screen.getByRole('region', { name: 'Pictures, Find your Elastic Cloud endpoint' })).toHaveAttribute(
      'data-testid',
      'key-guide-viewer',
    );
    expect(screen.getByRole('region', { name: 'Pictures, Create a read-only Elasticsearch API key' })).toHaveAttribute(
      'data-testid',
      'key-guide-viewer',
    );
  });

  it('leads a caption with its step unless the title names it', () => {
    expect(pictureCaption(6, { title: 'A plugin picture' })).toBe('Step 6. A plugin picture');
    expect(pictureCaption(2, { title: 'Step 2: open API keys' })).toBe('Step 2: open API keys');
  });
});
