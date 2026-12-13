/**
 * Round 19 SRC (sources SPEC 5.3): evidence views found in the live Demo check. A
 * reporting hosts check that did not run shows no "not known hosts" line, and an
 * evidence table's scroll box contains its visually hidden labels, so a wide table never
 * scrolls the whole page sideways on a phone.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { C22View, EvidenceTable } from '../evidence';

describe('C22View', () => {
  it('renders nothing for a check that did not run', () => {
    const { container } = render(<C22View ev={{ hosts_24h: null, hosts_7d: null, field: '' }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the counts when the check ran', () => {
    render(<C22View ev={{ hosts_24h: 12, hosts_7d: 15, field: 'host.name', quiet: ['web-1'], new_24h: [] }} />);
    expect(screen.getByText(/hosts in 24 hours/)).toBeInTheDocument();
    expect(screen.getByText('web-1')).toBeInTheDocument();
  });
});

describe('EvidenceTable', () => {
  it('positions its scroll box so absolutely placed labels stay inside it', () => {
    render(<EvidenceTable head={['Field', 'Type']} rows={[['source.ip', 'ip']]} caption="Fields" />);
    const box = screen.getByRole('table').parentElement as HTMLElement;
    expect(box.className).toMatch(/\brelative\b/);
    expect(box.className).toMatch(/\boverflow-x-auto\b/);
  });
});
