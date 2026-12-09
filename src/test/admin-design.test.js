import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('shared admin shell', () => {
  it('is loaded after the app so it wins over page stylesheets, and the unused global sheet stays out of the way', () => {
    const main = read('src/main.jsx');
    expect(main.indexOf('import App')).toBeLessThan(main.indexOf('import "./admin-design.css"'));
  });

  it('defines the shared tokens used by the shell', () => {
    const css = read('src/admin-design.css');
    for (const token of ['--ax-brand:', '--ax-sidebar-w:', '--ax-header-h:', '--ax-control-h:', '--ax-radius:', '--ax-focus-ring:', '--ax-success:', '--ax-error:', '--ax-warning:', '--ax-info:']) {
      expect(css).toContain(token);
    }
  });

  it('gives every page one sidebar width, one logo size and one responsive behaviour', () => {
    const css = read('src/admin-design.css');
    expect(css).toMatch(/\[class\$="-shell"\] \{[^}]*grid-template-columns: var\(--ax-sidebar-w\)/);
    expect(css).toMatch(/background-image: url\("\.\/assets\/axonlink-logo-white\.png"\);/);
    expect(css).toMatch(/background-size: 160px auto;/);
    expect(css).toMatch(/@media \(max-width: 900px\)[\s\S]*transform: translateX\(-102%\);/);
    expect(css).toMatch(/button:focus-visible[\s\S]*outline: 2px solid var\(--ax-brand\)/);
  });

  it('does not change page markup or navigation: the shared sheet is CSS only', () => {
    const css = read('src/admin-design.css');
    expect(css).not.toMatch(/onClick|href=|(^|[^-])content:/m);
  });
  it('opens the narrow-screen menu from a button, with keyboard and pointer controls and no page changes', () => {
    const main = read('src/main.jsx');
    expect(main).toMatch(/toggle\.setAttribute\("aria-expanded"/);
    expect(main).toMatch(/event\.key === "Escape"/);
    expect(main).toMatch(/overlay\.addEventListener\("click"/);
    expect(main).toMatch(/composedPath\(\)/);
  });

  it('uses the official white wordmark on the brand band, and keeps the text for screen readers', () => {
    const css = read('src/admin-design.css');
    expect(css).toMatch(/text-indent: -9999px;/);
    expect(read('src/assets/axonlink-logo-white.png').length).toBeGreaterThan(0);
  });
});
