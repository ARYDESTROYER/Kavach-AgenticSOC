/**
 * Round 19 (UIX SPEC 5.15, sweep 19): `bg-accent-bar` is a solid chart-1 fill. The
 * config's `backgroundImage` keeps no `linear-gradient` other than the hero wash, and
 * `accent-bar` is a colour beside `chart-1`, so every bar that used the gradient (the
 * Metrics age bars, the chat bar chart, the loading bar and the widgets) paints one fill.
 */
import { describe, expect, it } from 'vitest';

import tailwindConfig from '../../../tailwind.config.js';

const config = tailwindConfig as unknown as {
  theme: { extend: { backgroundImage: Record<string, string>; colors: Record<string, unknown> } };
};

describe('tailwind accent bar', () => {
  it('keeps no linear-gradient in backgroundImage other than the hero wash', () => {
    const images = config.theme.extend.backgroundImage;
    expect(images).not.toHaveProperty('accent-bar');
    for (const [name, value] of Object.entries(images)) {
      if (name === 'hero-glow') continue;
      expect(value, name).not.toMatch(/linear-gradient/);
    }
  });

  it('defines accent-bar as the solid chart-1 colour', () => {
    const colors = config.theme.extend.colors;
    expect(colors['accent-bar']).toBe('hsl(var(--chart-1))');
    expect(colors['accent-bar']).toBe(colors['chart-1']);
  });
});
