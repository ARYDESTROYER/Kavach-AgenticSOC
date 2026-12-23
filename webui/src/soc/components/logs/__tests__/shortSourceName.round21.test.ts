/**
 * `shortSourceName` keeps its regular expression (a space, then "(" or ":") and no longer cuts a
 * name by characters (Round 21 UIG2-D16): a cell too narrow truncates by width instead.
 */
import { describe, expect, it } from 'vitest';

import { shortSourceName } from '../event-columns';

describe('shortSourceName', () => {
  it('a long name is not cut by characters', () => {
    const long = 'Splunk Enterprise Security Production Cluster Number Two';
    expect(shortSourceName(long)).toBe(long);
    expect(shortSourceName(long)).not.toContain('\u2026');
  });

  it('"Splunk:HEC" stays whole', () => {
    expect(shortSourceName('Splunk:HEC')).toBe('Splunk:HEC');
  });

  it('" (" and " :" still cut', () => {
    expect(shortSourceName('Wazuh Manager (endpoint telemetry)')).toBe('Wazuh Manager');
    expect(shortSourceName('Network & Linux :syslog')).toBe('Network & Linux');
    expect(shortSourceName('  Prod Elasticsearch  ')).toBe('Prod Elasticsearch');
  });
});
