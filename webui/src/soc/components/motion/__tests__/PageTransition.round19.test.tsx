/**
 * Round 19 (UIX SPEC 5.15): the route transition is enter only. No `AnimatePresence`
 * wraps the routed page, the page variants carry no exit, and the moving surface is
 * marked `data-route-transition` for the smoothness measurement's reduced motion check.
 * A new route key mounts the next page at once: the outgoing page is never held back.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';

import { MotionProvider, PageTransition } from '../index';
import { pageVariants } from '../variants';

const SOURCE = readFileSync(resolve(__dirname, '../PageTransition.tsx'), 'utf8');
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

describe('PageTransition (Round 19, enter only)', () => {
  it('uses no AnimatePresence and no exit variant', () => {
    expect(CODE).not.toMatch(/AnimatePresence/);
    expect(CODE).not.toMatch(/exit=/);
    expect(pageVariants).not.toHaveProperty('exit');
  });

  it('marks the moving surface with data-route-transition', () => {
    const { getByTestId } = render(
      <MotionProvider>
        <PageTransition routeKey="cases" className="inset">
          <div data-testid="page">Cases</div>
        </PageTransition>
      </MotionProvider>,
    );
    const wrapper = getByTestId('page').parentElement as HTMLElement;
    expect(wrapper).toHaveAttribute('data-route-transition');
    expect(wrapper).toHaveClass('inset');
  });

  it('mounts the next route at once: the outgoing page is gone in the same render', () => {
    const { getByTestId, queryByTestId, rerender } = render(
      <MotionProvider>
        <PageTransition routeKey="cases">
          <div data-testid="cases">Cases</div>
        </PageTransition>
      </MotionProvider>,
    );
    expect(getByTestId('cases')).toBeInTheDocument();
    rerender(
      <MotionProvider>
        <PageTransition routeKey="audit">
          <div data-testid="audit">Audit</div>
        </PageTransition>
      </MotionProvider>,
    );
    expect(getByTestId('audit')).toBeInTheDocument();
    expect(queryByTestId('cases')).toBeNull();
    expect(document.querySelectorAll('[data-route-transition]')).toHaveLength(1);
  });

  it('under reduced motion starts from the still variant: the first frame carries no offset', () => {
    // Motion prints a development advisory ("You have Reduced Motion enabled ...") once when
    // an element mounts with reduced motion on; the strict lane counts it as output. Hold it
    // here, and check it is the only warning the render printed.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { getByTestId } = render(
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion="always">
          <PageTransition routeKey="audit">
            <div data-testid="page">Audit</div>
          </PageTransition>
        </MotionConfig>
      </LazyMotion>,
    );
    const wrapper = getByTestId('page').parentElement as HTMLElement;
    expect(wrapper.style.transform === '' || wrapper.style.transform === 'none').toBe(true);
    expect(pageVariants.still).toEqual({ opacity: 0 });
    for (const [message] of warn.mock.calls) expect(String(message)).toMatch(/Reduced Motion enabled/);
    warn.mockRestore();
  });

  it('with motion allowed still starts 4px low (the rise is kept)', () => {
    const { getByTestId } = render(
      <LazyMotion features={domAnimation} strict>
        <MotionConfig reducedMotion="never">
          <PageTransition routeKey="audit">
            <div data-testid="page">Audit</div>
          </PageTransition>
        </MotionConfig>
      </LazyMotion>,
    );
    const wrapper = getByTestId('page').parentElement as HTMLElement;
    expect(wrapper.style.transform).toBe('translateY(4px)');
  });
});
