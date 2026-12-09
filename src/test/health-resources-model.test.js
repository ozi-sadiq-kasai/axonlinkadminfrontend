import { articleBannerContent, formatBannerDate, livePreviewArticle, UNPUBLISHED_DATE_LABEL } from '../HealthResources/healthResourceModel';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_REQUEST_LIMIT_BYTES, BLOCK_TYPES, HEALTH_RESOURCE_LIMITS, MEDIA_UPLOADS_CONFIGURED, articleStateOf, blocksFromContent, capabilitiesFor,
  contentFromBlocks, createBlock, draftPayloadFromForm, editorSourceOf, emptyForm, formFromRow, publicationRequirements,
  serializeForm, slugFromTitle, validateFormForDraft,
} from '../HealthResources/healthResourceModel';
import { canAccessScreen, visibleForRole } from '../accessControl';

const completeForm = () => ({
  ...emptyForm(),
  slug: 'walking-basics', title: 'Walking basics', category: 'Activity', introduction: 'Start small.', authorName: 'Dr Example',
  coverMediaId: '11111111-1111-4111-8111-111111111111', coverImageAlt: 'A person walking', references: [{ text: 'Guideline', url: 'https://example.invalid/guideline' }],
  blocks: [createBlock('heading'), createBlock('paragraph')].map((block) => (block.type === 'heading' ? { ...block, text: 'Getting started' } : { ...block, runs: [{ text: 'Walk daily.' }] })),
});

describe('roles and navigation', () => {
  it('maps the approved role matrix to capabilities', () => {
    expect(capabilitiesFor('SUPER_ADMIN')).toEqual({ canRead: true, canDraft: true, canPublish: true });
    expect(capabilitiesFor('ADMIN')).toEqual({ canRead: true, canDraft: true, canPublish: false });
    expect(capabilitiesFor('AUDITOR')).toEqual({ canRead: true, canDraft: false, canPublish: false });
    expect(capabilitiesFor('SUPPORT')).toEqual({ canRead: false, canDraft: false, canPublish: false });
    expect(capabilitiesFor('UNKNOWN')).toEqual(capabilitiesFor('SUPPORT'));
  });

  it('grants the Health Resources screen to SUPER_ADMIN, ADMIN and AUDITOR only', () => {
    expect(canAccessScreen('SUPER_ADMIN', 'health-resources')).toBe(true);
    expect(canAccessScreen('ADMIN', 'health-resources')).toBe(true);
    expect(canAccessScreen('AUDITOR', 'health-resources')).toBe(true);
    expect(canAccessScreen('SUPPORT', 'health-resources')).toBe(false);
  });

  it('shows the navigation entry only to roles with access', () => {
    const item = [{ screen: 'health-resources', label: 'Health Resources' }];
    expect(visibleForRole('ADMIN', item)).toHaveLength(1);
    expect(visibleForRole('SUPPORT', item)).toHaveLength(0);
  });
});

describe('slugs', () => {
  it('derives lowercase hyphenated slugs and removes accents and punctuation', () => {
    expect(slugFromTitle('Walking & Health: 10 Tips!')).toBe('walking-health-10-tips');
    expect(slugFromTitle('Café développement')).toBe('cafe-developpement');
    expect(slugFromTitle('  --  ')).toBe('');
  });

  it('never exceeds the slug limit', () => {
    expect(slugFromTitle('a '.repeat(200)).length).toBeLessThanOrEqual(HEALTH_RESOURCE_LIMITS.slug);
  });
});

describe('client validation', () => {
  it('flags over-long titles and blank required block text', () => {
    const form = { ...completeForm(), title: 'x'.repeat(HEALTH_RESOURCE_LIMITS.title + 1) };
    const result = validateFormForDraft(form);
    expect(result.blocking).toBe(true);
    expect(result.fieldErrors.title).toMatch(/fewer/);
  });

  it('blocks blank headings, paragraphs and list items the backend would reject', () => {
    const blank = { ...createBlock('heading') };
    const list = { ...createBlock('list') };
    const result = validateFormForDraft({ ...emptyForm(), blocks: [blank, createBlock('paragraph'), list] });
    expect(result.blocking).toBe(true);
    expect(result.blockErrors[blank.id]).toEqual(['The heading needs text.']);
    expect(Object.values(result.blockErrors).flat()).toEqual(expect.arrayContaining(['This paragraph needs text.', 'Every list item needs text.']));
  });

  it('accepts a complete article with no blocking problems', () => {
    expect(validateFormForDraft(completeForm()).blocking).toBe(false);
  });

  it('accepts only secure reference addresses without credentials', () => {
    const form = { ...emptyForm(), references: [
      { text: 'Plain http', url: 'http://example.invalid/a' },
      { text: 'With credentials', url: 'https://user:pass@example.invalid/a' },
      { text: 'Not a link', url: 'not a url' },
      { text: 'Good', url: 'https://example.invalid/a' },
    ] };
    const { fieldErrors } = validateFormForDraft(form);
    expect(Object.keys(fieldErrors).sort()).toEqual(['reference-0-url', 'reference-1-url', 'reference-2-url']);
  });

  it('reports too many blocks as an article-level problem', () => {
    const blocks = Array.from({ length: HEALTH_RESOURCE_LIMITS.blocks + 1 }, () => ({ ...createBlock('heading'), text: 'Heading' }));
    expect(validateFormForDraft({ ...emptyForm(), blocks }).blockErrors.__article).toMatch(/at most 120/);
  });

  it('flags content above the serialised size limit', () => {
    const big = 'a'.repeat(HEALTH_RESOURCE_LIMITS.runText);
    const blocks = Array.from({ length: 80 }, () => ({ ...createBlock('paragraph'), runs: [{ text: big }] }));
    const result = validateFormForDraft({ ...emptyForm(), blocks });
    expect(result.contentTooLarge).toBe(true);
    expect(result.blocking).toBe(true);
  });
});

describe('content contract (B2 shape)', () => {
  it('serialises each supported block type to the App backend shape', () => {
    const blocks = [
      { ...createBlock('heading'), level: 3, text: 'Section' },
      { ...createBlock('paragraph'), runs: [{ text: 'Plain ' }, { text: 'bold', bold: true }, { text: 'both', bold: true, italic: true }] },
      { ...createBlock('list'), ordered: true, items: [{ runs: [{ text: 'One' }] }] },
      { ...createBlock('statGroup'), stats: [{ value: '10', label: 'Minutes', note: '' }] },
      { ...createBlock('callout'), tone: 'caution', title: '', text: 'Take care.' },
    ];
    expect(contentFromBlocks(blocks)).toEqual({
      schemaVersion: 1,
      blocks: [
        { type: 'heading', level: 3, text: 'Section' },
        { type: 'paragraph', runs: [{ text: 'Plain ' }, { text: 'bold', bold: true }, { text: 'both', bold: true, italic: true }] },
        { type: 'list', ordered: true, items: [{ runs: [{ text: 'One' }] }] },
        { type: 'statGroup', stats: [{ value: '10', label: 'Minutes' }] },
        { type: 'callout', tone: 'caution', text: 'Take care.' },
      ],
    });
  });

  it('never sends editor identifiers or empty runs', () => {
    const content = contentFromBlocks([{ ...createBlock('paragraph'), runs: [{ text: '' }, { text: 'Kept' }] }]);
    expect(JSON.stringify(content)).not.toMatch(/"id"|block-/);
    expect(content.blocks[0].runs).toEqual([{ text: 'Kept' }]);
  });

  it('keeps the space between formatted runs', () => {
    const content = contentFromBlocks([{ ...createBlock('paragraph'), runs: [{ text: 'Plain ' }, { text: 'bold', bold: true }, { text: ' ' }, { text: 'italic', italic: true }] }]);
    expect(content.blocks[0].runs).toEqual([{ text: 'Plain ' }, { text: 'bold', bold: true }, { text: ' ' }, { text: 'italic', italic: true }]);
  });

  it('uses the 128 KiB request limit for article create and draft requests', () => {
    expect(ADMIN_REQUEST_LIMIT_BYTES).toBe(131072);
  });

  it('round-trips supported content without change', () => {
    const content = {
      schemaVersion: 1,
      blocks: [
        { type: 'heading', level: 2, text: 'Heading' },
        { type: 'paragraph', runs: [{ text: 'Body', italic: true }] },
        { type: 'callout', tone: 'info', title: 'Note', text: 'Text' },
      ],
    };
    expect(contentFromBlocks(blocksFromContent(content))).toEqual(content);
  });

  it('round-trips image blocks with their media reference, description and caption', () => {
    const image = { type: 'image', mediaId: '11111111-1111-4111-8111-111111111111', alt: 'Diagram' };
    const blocks = blocksFromContent({ blocks: [image] });
    expect(blocks[0].type).toBe('image');
    expect(blocks[0].unsupported).toBeUndefined();
    expect(contentFromBlocks(blocks).blocks).toEqual([image]);
  });

  it('keeps block types the editor does not edit, so saving does not drop them', () => {
    const unknown = { type: 'video', src: 'x' };
    const blocks = blocksFromContent({ blocks: [unknown] });
    expect(blocks[0].unsupported).toBe(true);
    expect(contentFromBlocks(blocks).blocks).toEqual([unknown]);
  });

  it('offers image blocks only when media uploads are configured', () => {
    expect(MEDIA_UPLOADS_CONFIGURED).toBe(false);
    expect(BLOCK_TYPES.find((item) => item.type === 'image').available).toBe(false);
  });
});

describe('form state', () => {
  it('ignores editor block identifiers when comparing for unsaved changes', () => {
    const first = completeForm();
    const second = { ...completeForm(), blocks: first.blocks.map((block) => ({ ...block, id: 'other-id' })) };
    expect(serializeForm(first)).toBe(serializeForm(second));
    expect(serializeForm({ ...first, title: 'Changed' })).not.toBe(serializeForm(first));
  });

  it('sends empty optional fields as null and drops empty references', () => {
    const payload = draftPayloadFromForm({ ...completeForm(), category: '  ', medicalReviewerName: '', references: [{ text: '', url: '' }, { text: 'Kept', url: '' }] }, 7);
    expect(payload.expectedVersion).toBe(7);
    expect(payload.category).toBeNull();
    expect(payload.medicalReviewerName).toBeNull();
    expect(payload.references).toEqual([{ text: 'Kept' }]);
  });

  it('prefers the saved draft over the live version as the editing source', () => {
    expect(editorSourceOf({ draft: { title: 'Draft' }, published: { title: 'Live' } })).toEqual({ source: 'draft', row: { title: 'Draft' } });
    expect(editorSourceOf({ published: { title: 'Live' } }).source).toBe('published');
    expect(editorSourceOf({}).source).toBe('none');
  });

  it('maps a stored row into the form, including references and blocks', () => {
    const form = formFromRow({ slug: 's', title: 'T', references: [{ text: 'R', url: 'https://example.invalid' }], content: { blocks: [{ type: 'heading', level: 2, text: 'H' }] } });
    expect(form.references).toEqual([{ text: 'R', url: 'https://example.invalid' }]);
    expect(form.blocks[0]).toMatchObject({ type: 'heading', text: 'H' });
  });
});

describe('publication requirements and state', () => {
  it('lists every missing item for an empty article, including the cover', () => {
    const missing = publicationRequirements(emptyForm());
    expect(missing).toEqual(expect.arrayContaining([
      'Add an article title.', 'Choose a category.', 'Add a cover image.', 'Add at least one content block.',
    ]));
  });

  it('reports no missing items only when the cover is present and described', () => {
    expect(publicationRequirements(completeForm())).toEqual([]);
    expect(publicationRequirements({ ...completeForm(), coverImageAlt: '' })).toEqual(['Describe the cover image for people using screen readers.']);
  });

  it('describes article states, including changes awaiting publication', () => {
    expect(articleStateOf({ status: 'DRAFT' }).label).toBe('Draft');
    expect(articleStateOf({ status: 'DRAFT', firstPublishedAt: '2026-01-01' }).label).toBe('Unpublished');
    expect(articleStateOf({ status: 'PUBLISHED' }).label).toBe('Published');
    expect(articleStateOf({ status: 'PUBLISHED', hasUnpublishedChanges: true }).label).toMatch(/changes awaiting publication/);
    expect(articleStateOf({ status: 'ARCHIVED' }).label).toBe('Archived');
  });
});

describe('summary and author credentials are optional', () => {
  it('a draft without a summary or author credentials saves them as null, never invented text', () => {
    const payload = draftPayloadFromForm({ ...completeForm(), introduction: '   ', authorCredentials: '' }, 2);
    expect(payload.introduction).toBeNull();
    expect(payload.authorCredentials).toBeNull();
    expect(payload.title).toBe('Walking basics');
  });

  it('publication no longer requires a summary', () => {
    expect(publicationRequirements({ ...completeForm(), introduction: '' })).toEqual([]);
  });

  it('a loaded historical summary and credentials are sent back unchanged, so an edit cannot erase them', () => {
    const form = formFromRow({ ...completeForm(), introduction: 'Historical summary.', authorCredentials: 'MBBS', references: [], content: { schemaVersion: 1, blocks: [] } });
    const payload = draftPayloadFromForm(form, 5);
    expect(payload.introduction).toBe('Historical summary.');
    expect(payload.authorCredentials).toBe('MBBS');
  });
});

describe('article banner metadata', () => {
  it('uses the category in uppercase, the title and the author exactly as entered, and omits what is missing', () => {
    expect(articleBannerContent({ category: ' heart  health ', title: 'Understanding   blood pressure', authorName: 'Dr Example' }))
      .toEqual({ category: 'HEART HEALTH', title: 'Understanding blood pressure', author: 'Dr Example' });
    expect(articleBannerContent({})).toEqual({ category: '', title: '', author: '' });
  });

  it('a long title and a long author name are kept whole; wrapping is left to the layout', () => {
    const title = 'A long article title that continues across several lines so that it must wrap naturally in the banner '.repeat(2).trim();
    const author = 'Professor Ngozi Adeyemi-Okonkwo of the National Department of Preventive and Community Health Services';
    const content = articleBannerContent({ title, authorName: author });
    expect(content.title).toBe(title);
    expect(content.author).toBe(author);
  });

  it('formats the publication date as the patient app does, in UTC', () => {
    expect(formatBannerDate('2026-03-04T23:30:00.000Z')).toBe('March 4, 2026');
    expect(formatBannerDate('not a date')).toBe('');
    expect(formatBannerDate(null)).toBe('');
  });

  it('a draft that is not live never shows a publication date; the live date is used only from the live version', () => {
    const form = { title: 'New title', category: 'Activity', authorName: 'Dr Example', coverImageAlt: 'Alt' };
    const draftOnly = livePreviewArticle({ source: 'draft', article: { title: 'Old', publishedAt: null } }, form, { published: null });
    expect(draftOnly.publishedAt).toBeNull();
    expect(draftOnly.title).toBe('New title');
    const withLive = livePreviewArticle({ source: 'draft', article: { title: 'Old', publishedAt: null } }, form, { published: { publishedAt: '2026-11-01T10:00:00Z' } });
    expect(withLive.publishedAt).toBe('2026-11-01T10:00:00Z');
    expect(UNPUBLISHED_DATE_LABEL).toBe('Not yet published');
    expect(livePreviewArticle(null, form, null)).toBeNull();
  });
});
