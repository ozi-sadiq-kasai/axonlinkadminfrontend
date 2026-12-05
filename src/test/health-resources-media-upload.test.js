import { describe, expect, it } from 'vitest';
import { MEDIA_RULES, MediaUploadError, validateMediaFile } from '../HealthResources/mediaUpload';

const file = (type, size) => ({ type, size, name: 'x' });
const MiB = 1024 * 1024;

describe('health resource media upload pre-checks', () => {
  it('uses the approved ceilings: video 100 MiB, thumbnail 2 MiB, article image 5 MiB', () => {
    expect(MEDIA_RULES.VIDEO.maxBytes).toBe(100 * MiB);
    expect(MEDIA_RULES.VIDEO_THUMBNAIL.maxBytes).toBe(2 * MiB);
    expect(MEDIA_RULES.COVER.maxBytes).toBe(5 * MiB);
  });

  it('accepts a file at the ceiling and refuses one byte more', () => {
    expect(() => validateMediaFile('VIDEO', file('video/mp4', 100 * MiB))).not.toThrow();
    expect(() => validateMediaFile('VIDEO', file('video/mp4', 100 * MiB + 1))).toThrow(MediaUploadError);
    expect(() => validateMediaFile('VIDEO_THUMBNAIL', file('image/png', 2 * MiB + 1))).toThrow(/2 MiB/);
  });

  it('refuses a type the kind does not accept, and an empty file', () => {
    expect(() => validateMediaFile('COVER', file('video/mp4', 10))).toThrow(MediaUploadError);
    expect(() => validateMediaFile('VIDEO', file('video/mp4', 0))).toThrow(MediaUploadError);
    expect(() => validateMediaFile('COVER', null)).toThrow(/Choose a file/);
  });
});
