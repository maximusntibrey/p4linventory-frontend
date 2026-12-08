import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// X15.9 (also F15.1): no screen takes data from the mock layer, and no screen is a placeholder. The built output is
// checked separately by scripts/verify-dist.mjs (no MSW code in dist).
const root = join(process.cwd(), 'src');
const isTest = (p: string) => /\.test\.[tj]sx?$/.test(p) || p.startsWith(`test${sep}`);
const inMocks = (p: string) => p.startsWith(`mocks${sep}`);
function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) yield* walk(full);
    else if (/\.(tsx?|jsx?)$/.test(e.name)) yield full;
  }
}
const sources = [...walk(root)]
  .map((f) => ({ rel: relative(root, f), text: readFileSync(f, 'utf8') }))
  .filter((f) => !isTest(f.rel) && !inMocks(f.rel));

describe('production code paths', () => {
  it('imports nothing from msw or the mocks folder except the one dev-only dynamic import in main.tsx', () => {
    const offenders = sources.filter(
      (f) =>
        f.rel !== 'main.tsx' &&
        /from ['"]msw|from ['"].*\/mocks\/|import\(['"].*\/mocks\//.test(f.text),
    );
    expect(offenders.map((f) => f.rel)).toEqual([]);
    const main = sources.find((f) => f.rel === 'main.tsx')!.text;
    // static imports of the mock layer would put it in the production bundle
    expect(/^import .*\/mocks\//m.test(main)).toBe(false);
    expect(main).toMatch(/await import\('\.\/mocks\/browser'\)/);
  });

  it('has no placeholder screen: no ComingSoon component and no "not built yet", "Not available yet" or "Coming soon" text (F16.1)', () => {
    const offenders = sources.filter((f) =>
      /ComingSoon|not built yet|Not available yet|Coming soon/i.test(f.text),
    );
    expect(offenders.map((f) => f.rel)).toEqual([]);
  });
});
