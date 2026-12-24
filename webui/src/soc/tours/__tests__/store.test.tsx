import * as React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getTourRequest, setTourRequest, subscribeTour, type TourRequest } from '../../whats-new/OnboardingHosts';

const req = (id: string, seq: number): TourRequest => ({ id, seq, invoker: null, resume: false });

afterEach(() => {
  setTourRequest(null);
});

describe('the tour request store', () => {
  it('notifies subscribers on every change and stops after unsubscribe', () => {
    const listener = vi.fn();
    const off = subscribeTour(listener);
    setTourRequest(req('console', 1));
    expect(getTourRequest()).toMatchObject({ id: 'console', seq: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    setTourRequest(null);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getTourRequest()).toBeNull();
  });

  it('is safe for a listener that subscribes or unsubscribes during the emit', () => {
    const late = vi.fn();
    let offLate: (() => void) | null = null;
    const off = subscribeTour(() => {
      if (!offLate) offLate = subscribeTour(late);
    });
    expect(() => setTourRequest(req('console', 1))).not.toThrow();
    setTourRequest(req('console', 2));
    expect(late).toHaveBeenCalled();
    expect(getTourRequest()?.seq).toBe(2);
    const self: { off?: () => void } = {};
    self.off = subscribeTour(() => self.off?.());
    expect(() => setTourRequest(req('console', 3))).not.toThrow();
    off();
    (offLate as unknown as () => void)();
  });

  it('re-renders a subscribing gate on every request change', () => {
    function Gate() {
      const request = React.useSyncExternalStore(subscribeTour, getTourRequest);
      return <span data-testid="request">{request ? `${request.id}:${request.seq}` : 'none'}</span>;
    }
    render(<Gate />);
    expect(screen.getByTestId('request')).toHaveTextContent('none');
    act(() => setTourRequest(req('logs', 4)));
    expect(screen.getByTestId('request')).toHaveTextContent('logs:4');
    act(() => setTourRequest(null));
    expect(screen.getByTestId('request')).toHaveTextContent('none');
  });
});
