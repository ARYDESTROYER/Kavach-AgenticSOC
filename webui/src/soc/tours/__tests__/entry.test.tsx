/**
 * Starting a tour and the one start control (Round 21 TOUR SPEC 5.7, 12.2).
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import { getTourRequest, setTourRequest } from '../../whats-new/OnboardingHosts';
import { startTour, tourStateOf } from '../entry';
import { tourMinutesText } from '../copy';
import { progressKey, seenMirrorKey } from '../storage';
import { TourStart } from '../TourStart';
import { env, resetEnv, sonnerModule } from './harness';

vi.mock('../../prefs', async () => (await import('./harness')).prefsModule);
vi.mock('../../auth', async () => (await import('./harness')).authModule);
vi.mock('sonner', async () => (await import('./harness')).sonnerModule);
// The host chunk: a stub (the failure case swaps in a load that fails, as a lost chunk does).
vi.mock('../TourHost', () => ({ default: () => null }));

beforeEach(() => {
  resetEnv();
  window.sessionStorage.clear();
  window.localStorage.clear();
  sonnerModule.toast.error.mockReset();
});

afterEach(() => {
  act(() => setTourRequest(null));
});

describe('startTour', () => {
  it('asks for the tour with a growing sequence number and the invoker', async () => {
    const invoker = document.createElement('button');
    expect(await startTour('logs', { invoker })).toBe(true);
    const first = getTourRequest();
    expect(first).toMatchObject({ id: 'logs', invoker, resume: false });
    act(() => setTourRequest(null));
    await startTour('logs', { resume: true });
    expect(getTourRequest()?.seq).toBeGreaterThan(first?.seq ?? 0);
    expect(getTourRequest()?.resume).toBe(true);
  });

  it('says so when the tour could not load', async () => {
    // A fresh module graph whose host chunk fails to load (the stub above is cached).
    vi.resetModules();
    vi.doMock('../TourHost', () => {
      throw new Error('chunk');
    });
    try {
      const fresh = await import('../entry');
      const hosts = await import('../../whats-new/OnboardingHosts');
      const { toast } = await import('sonner');
      expect(await fresh.startTour('logs')).toBe(false);
      expect(hosts.getTourRequest()).toBeNull();
      expect(toast.error).toHaveBeenCalledWith('The tour could not load', {
        description: 'Check your connection and try again.',
      });
    } finally {
      vi.doUnmock('../TourHost');
      vi.doMock('../TourHost', () => ({ default: () => null }));
    }
  });
});

describe('tour states', () => {
  it('reads progress first, then the account list and this browser', () => {
    expect(tourStateOf('logs', 'ana', [])).toBe('not-taken');
    expect(tourStateOf('logs', 'ana', ['logs.1'])).toBe('taken');
    expect(tourStateOf('logs', 'ana', ['logs.7'])).toBe('updated');
    window.localStorage.setItem(seenMirrorKey('ana'), JSON.stringify(['logs.1']));
    expect(tourStateOf('logs', 'ana', [])).toBe('taken');
    window.sessionStorage.setItem(progressKey('ana'), JSON.stringify({ id: 'logs', version: 1, step: 'logs.query' }));
    expect(tourStateOf('logs', 'ana', ['logs.1'])).toBe('in-progress');
    expect(tourStateOf('chat', 'ana', [])).toBe('not-taken');
  });

  it('words the minutes', () => {
    expect(tourMinutesText(1)).toBe('About 1 minute');
    expect(tourMinutesText(2)).toBe('About 2 minutes');
  });
});

describe('TourStart', () => {
  it('renders nothing for a tour the viewer cannot take', () => {
    env.grants = new Set();
    const { container } = render(<TourStart tour="logs" variant="button" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('labels itself Take the tour, or Resume the tour while one is paused, and starts it', async () => {
    const { unmount } = render(<TourStart tour="logs" variant="button" />);
    const take = screen.getByRole('button', { name: 'Take the tour' });
    await act(async () => {
      fireEvent.click(take);
    });
    expect(getTourRequest()).toMatchObject({ id: 'logs', invoker: take, resume: false });
    unmount();
    act(() => setTourRequest(null));
    window.sessionStorage.setItem(progressKey('ana'), JSON.stringify({ id: 'logs', version: 1, step: 'logs.query' }));
    render(<TourStart tour="logs" variant="link" label="Take the logs tour" />);
    const resume = screen.getByRole('button', { name: 'Resume the tour' });
    await act(async () => {
      fireEvent.click(resume);
    });
    expect(getTourRequest()).toMatchObject({ id: 'logs', resume: true });
  });

  it('closes its help tip before the tour starts', async () => {
    render(
      <Popover defaultOpen>
        <PopoverTrigger>About Logs</PopoverTrigger>
        <PopoverContent>
          <TourStart tour="logs" variant="help-tip" />
        </PopoverContent>
      </Popover>,
    );
    expect(screen.getByText('About 1 minute')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Take the tour of this page' }));
    });
    expect(screen.queryByRole('button', { name: 'Take the tour of this page' })).toBeNull();
    expect(getTourRequest()?.id).toBe('logs');
  });
});
