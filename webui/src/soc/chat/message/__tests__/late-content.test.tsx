/**
 * Late content (Round 20 CHATUI, M1): when the lazy answer blocks replace their
 * placeholders, the transcript re-runs its follow rule in the same commit, so a block
 * that outgrows its placeholder (a Brief) never pushes the action row and the follow-ups
 * off the lane for a frame. The measurement read 0.08 CLS on a reopened conversation
 * whose latest answer is a Brief; with the callback it reads 0.0001.
 */
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import AnswerBlocks from '../../blocks/AnswerBlocks';
import { galleryBlock } from '../../blocks/__fixtures__/gallery';
import { LateContentContext, useLateContentLanded } from '../late-content';

function Probe() {
  useLateContentLanded();
  return null;
}

describe('late content', () => {
  it('tells the transcript once when the caller mounts, and does nothing without a transcript', () => {
    const landed = vi.fn();
    const view = render(
      <LateContentContext.Provider value={landed}>
        <Probe />
      </LateContentContext.Provider>,
    );
    expect(landed).toHaveBeenCalledTimes(1);
    view.rerender(
      <LateContentContext.Provider value={landed}>
        <Probe />
      </LateContentContext.Provider>,
    );
    expect(landed).toHaveBeenCalledTimes(1);
    expect(() => render(<Probe />)).not.toThrow();
  });

  it('is called by the answer blocks when they land, before the frame is drawn', () => {
    const landed = vi.fn();
    render(
      <LateContentContext.Provider value={landed}>
        <AnswerBlocks blocks={[galleryBlock('open-cases')]} />
      </LateContentContext.Provider>,
    );
    expect(landed).toHaveBeenCalled();
  });
});
