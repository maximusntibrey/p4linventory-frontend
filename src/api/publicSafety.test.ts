import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFile, networkFailure } from './client';

afterEach(() => vi.restoreAllMocks());

describe('public receipt safety', () => {
  it('FIX-1: the console never holds the share token', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await networkFailure(
      'GET',
      new URL('http://localhost/api/v1/public/receipts/SECRETTOKEN123/pdf/'),
    );
    const text = warn.mock.calls.flat().join(' ');
    expect(text).not.toContain('SECRETTOKEN123');
    expect(text).toContain('/api/v1/public/receipts/');
  });

  it('FIX-4: the public PDF call sends no cookies', async () => {
    const seen: RequestInit[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => {
      seen.push(init ?? {});
      return new Response('%PDF', { status: 200 });
    });
    await apiFile('/api/v1/public/receipts/TOKEN/pdf/', 'x.pdf');
    expect(seen[0].credentials).toBe('omit');
    await apiFile('/api/v1/report-history/1/download/', 'x.csv');
    expect(seen[1].credentials).toBe('include');
  });

  it('FIX-3: Caddy serves /r/* with no-referrer, noindex and no-store', () => {
    const caddy = readFileSync(join(process.cwd(), 'Caddyfile'), 'utf8');
    const block =
      /@receipt\s+path\s+\/r\/\*[\s\S]*?header @receipt\s*\{([\s\S]*?)\}/.exec(caddy)?.[1] ?? '';
    expect(block).toMatch(/Referrer-Policy\s+"?no-referrer/);
    expect(block).toMatch(/X-Robots-Tag\s+"?noindex/);
    expect(block).toMatch(/Cache-Control\s+"?no-store/);
  });
});
