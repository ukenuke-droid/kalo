import { describe, expect, it } from 'vitest';
import { DEFAULT_ROUTE, href, parseHash } from '../src/lib/router';

describe('parseHash', () => {
  it('falls back to the default route for an empty hash', () => {
    expect(parseHash('')).toEqual({ name: DEFAULT_ROUTE, params: [] });
    expect(parseHash('#')).toEqual({ name: DEFAULT_ROUTE, params: [] });
    expect(parseHash('#/')).toEqual({ name: DEFAULT_ROUTE, params: [] });
  });

  it('reads the route name', () => {
    expect(parseHash('#/foods')).toEqual({ name: 'foods', params: [] });
    expect(parseHash('#weight')).toEqual({ name: 'weight', params: [] });
    expect(parseHash('#/Settings/')).toEqual({ name: 'settings', params: [] });
  });

  it('reads params and ignores a query string', () => {
    expect(parseHash('#/today/2026-01-31')).toEqual({ name: 'today', params: ['2026-01-31'] });
    expect(parseHash('#/today/2026-01-31?x=1')).toEqual({
      name: 'today',
      params: ['2026-01-31'],
    });
    expect(parseHash('#//foods//abc//')).toEqual({ name: 'foods', params: ['abc'] });
  });

  it('decodes params and never throws on malformed escapes', () => {
    expect(parseHash('#/foods/Greek%20yogurt')).toEqual({
      name: 'foods',
      params: ['Greek yogurt'],
    });
    expect(parseHash('#/foods/%E0%A4%A')).toEqual({ name: 'foods', params: ['%E0%A4%A'] });
  });
});

describe('href', () => {
  it('builds hash links that round-trip through parseHash', () => {
    expect(href('today')).toBe('#/today');
    expect(href('today', '2026-01-31')).toBe('#/today/2026-01-31');
    const link = href('foods', 'Mac & cheese/large');
    expect(parseHash(link)).toEqual({ name: 'foods', params: ['Mac & cheese/large'] });
  });
});
