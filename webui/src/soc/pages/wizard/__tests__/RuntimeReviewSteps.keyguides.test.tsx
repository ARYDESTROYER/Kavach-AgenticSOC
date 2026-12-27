/**
 * Round 21 (KGD SPEC 5.10, F13): the setup wizard's AI step shows the key guides under the
 * OpenAI and Anthropic fields, and none under the embedding key.
 */
import * as React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ConfiguredStatus } from '@/lib/types';
import { TooltipProvider } from '@/ui/tooltip';

import { KeysStep } from '../RuntimeReviewSteps';

describe('KeysStep key guides', () => {
  it('shows Where do I find this? under the OpenAI and Anthropic keys', () => {
    render(
      <TooltipProvider>
      <KeysStep
        headingRef={React.createRef<HTMLHeadingElement>()}
        configured={{} as ConfiguredStatus}
        ready={false}
        values={{}}
        demoMode={false}
        error={null}
        notice={null}
        onChange={vi.fn()}
      />
      </TooltipProvider>,
    );
    const keys = screen.getByTestId('wizard-ai-keys');
    const triggers = within(keys).getAllByRole('button', { name: 'Where do I find this?' });
    expect(triggers).toHaveLength(2);
    // A closed region is unnamed (review KGD2-C5): each trigger's host names its guide.
    expect(triggers.map((t) => t.closest('[data-key-guide]')?.getAttribute('data-key-guide'))).toEqual(['openai-key', 'anthropic-key']);
    triggers.forEach((t) => expect(document.getElementById(t.getAttribute('aria-controls') as string)).not.toBeNull());
    // Unanchored, the field's label meets only its field, never a guide's title.
    expect(screen.getAllByLabelText(/OpenAI API key/i)).toHaveLength(1);
  });
});
