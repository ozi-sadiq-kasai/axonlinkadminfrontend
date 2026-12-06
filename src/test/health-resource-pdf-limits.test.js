import { describe, expect, it } from 'vitest';
import { MEDIA_RULES, validateMediaFile } from '../HealthResources/mediaUpload';

// The App backend owns the limit (MEDIA_CEILINGS.documentBytes). This test keeps the client copy in step with it.
const DOCUMENT_CEILING = 20 * 1024 * 1024;
const pdf = (size, type = 'application/pdf') => ({ size, type, name: 'guide.pdf' });

describe('PDF upload limits', () => {
  it('match the backend ceiling of 20 MiB and accept only PDF', () => {
    expect(MEDIA_RULES.DOCUMENT.maxBytes).toBe(DOCUMENT_CEILING);
    expect(MEDIA_RULES.DOCUMENT.types).toEqual(['application/pdf']);
  });

  it('accept a small, a representative and a maximum-size PDF', () => {
    expect(() => validateMediaFile('DOCUMENT', pdf(1024))).not.toThrow();
    expect(() => validateMediaFile('DOCUMENT', pdf(2 * 1024 * 1024))).not.toThrow();
    expect(() => validateMediaFile('DOCUMENT', pdf(DOCUMENT_CEILING))).not.toThrow();
  });

  it('refuse a PDF one byte over the limit, an empty file, and any other type', () => {
    expect(() => validateMediaFile('DOCUMENT', pdf(DOCUMENT_CEILING + 1))).toThrow(/no larger than 20 MiB/);
    expect(() => validateMediaFile('DOCUMENT', pdf(0))).toThrow();
    expect(() => validateMediaFile('DOCUMENT', pdf(1024, 'image/png'))).toThrow(/must be PDF/);
  });
});
