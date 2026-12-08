import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

// Public order is now automatic (publication date, newest first), so the admin no longer offers a manual display order.
const read = (relative) => fs.readFileSync(path.join(process.cwd(), relative), 'utf8');

describe('Health Resources admin: no manual display order', () => {
  it('the editor has no display order panel or save action', () => {
    const editor = read('src/HealthResources/ArticleEditor.jsx');
    expect(editor).not.toMatch(/Display order/);
    expect(editor).not.toMatch(/reorderHealthResource/);
  });

  it('the article list has no Order column', () => {
    const list = read('src/HealthResources/ArticleList.jsx');
    expect(list).not.toMatch(/scope="col">Order</);
    expect(list).not.toMatch(/displayOrder/);
  });

  it('the API client no longer exposes the reorder call', () => {
    expect(read('src/authentication/authApi.js')).not.toMatch(/reorderHealthResource/);
  });
});
