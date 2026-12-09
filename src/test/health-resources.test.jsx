import ArticleRenderer from '../HealthResources/ArticleRenderer';
import React, { StrictMode } from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listHealthResources: vi.fn(), getHealthResource: vi.fn(), createHealthResource: vi.fn(), saveHealthResourceDraft: vi.fn(),
  previewHealthResource: vi.fn(), publishHealthResource: vi.fn(), unpublishHealthResource: vi.fn(), archiveHealthResource: vi.fn(),
  listHealthResourceVersions: vi.fn(), getHealthResourceVersion: vi.fn(),
  listHealthResourceRevisions: vi.fn(), getHealthResourceRevision: vi.fn(), getDashboard: vi.fn(),
}));
vi.mock('../authentication/authApi', () => api);

import HealthResources from '../HealthResources/HealthResources';
import Dashboard from '../Dashboard/dashboard/Dashboard';

const ART = '22222222-2222-4222-8222-222222222222';
const COVER = '11111111-1111-4111-8111-111111111111';
const apiError = (status, message, details) => Object.assign(new Error(message), { status, details });
const page = (items, total = items.length, pageNo = 1) => ({ items, page: pageNo, limit: 20, total });

const draftContent = () => ({
  schemaVersion: 1,
  blocks: [{ type: 'heading', level: 2, text: 'Getting started' }, { type: 'paragraph', runs: [{ text: 'Walk daily.' }] }],
});
const draftRow = (overrides = {}) => ({
  versionNumber: 1, state: 'DRAFT', slug: 'walking-basics', title: 'Walking basics', category: 'Activity', introduction: 'Start small.',
  authorName: 'Dr Example', authorCredentials: '', medicalReviewerName: '', medicalReviewerCredentials: '', coverImageAlt: 'A person walking',
  coverMediaId: null, videoMediaId: null, videoThumbnailMediaId: null, references: [{ text: 'Guideline', url: 'https://example.invalid/guideline' }],
  content: draftContent(), ...overrides,
});
const article = (overrides = {}) => ({
  id: ART, slug: 'walking-basics', status: 'DRAFT', version: 3, displayOrder: 0, firstPublishedAt: null, archivedAt: null,
  published: null, draft: draftRow(), revisions: [], ...overrides,
});
const readyArticle = (overrides = {}) => article({ draft: draftRow({ coverMediaId: COVER }), ...overrides });
const liveArticle = () => article({
  status: 'PUBLISHED', firstPublishedAt: '2026-11-01T10:00:00Z',
  published: draftRow({ versionNumber: 1, state: 'PUBLISHED', coverMediaId: COVER, publishedAt: '2026-11-01T10:00:00Z' }),
  draft: draftRow({ versionNumber: 2, title: 'Walking basics (update)', coverMediaId: COVER }),
});
const listRow = (overrides = {}) => ({
  id: ART, slug: 'walking-basics', status: 'DRAFT', version: 3, displayOrder: 0, hasUnpublishedChanges: false,
  published: null, draft: { versionNumber: 1, title: 'Walking basics' }, firstPublishedAt: null, updatedAt: '2026-12-01T10:00:00Z', ...overrides,
});

const renderFor = (role) => render(<HealthResources currentAdmin={{ id: 'admin-1', role }} />);
const titleInput = () => screen.getByRole('textbox', { name: /^Title/ });
const saveButton = () => screen.getByRole('button', { name: /^(Save draft|Draft saved)$/ });

async function openArticle(role = 'SUPER_ADMIN') {
  renderFor(role);
  fireEvent.click(await screen.findByRole('button', { name: /^(Edit|View) Walking basics$/ }));
  await screen.findByRole('heading', { level: 2, name: /Walking basics/ });
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  window.sessionStorage.clear();
  api.listHealthResources.mockResolvedValue(page([listRow()]));
  api.getHealthResource.mockResolvedValue(readyArticle());
  api.saveHealthResourceDraft.mockResolvedValue({ version: 4, draftVersionNumber: 2, contentChecksum: 'x' });
  api.publishHealthResource.mockResolvedValue({ version: 4 });
  api.unpublishHealthResource.mockResolvedValue({ version: 4 });
  api.archiveHealthResource.mockResolvedValue({ version: 4 });
  api.previewHealthResource.mockResolvedValue({ articleId: ART, source: 'draft', version: 3, article: draftRow({ coverMediaId: COVER }) });
  api.listHealthResourceVersions.mockResolvedValue({ items: [] });
  api.listHealthResourceRevisions.mockResolvedValue({ items: [], page: 1, limit: 20, total: 0 });
});

describe('role-based access and actions', () => {
  it('SUPER_ADMIN can create, save and publish', async () => {
    renderFor('SUPER_ADMIN');
    expect(await screen.findByRole('button', { name: 'New article' })).toBeEnabled();
    await openArticle('SUPER_ADMIN');
    expect(screen.getByRole('button', { name: 'Publish article' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument();
  });

  it('ADMIN can draft but sees no publication controls', async () => {
    await openArticle('ADMIN');
    expect(screen.getByText('Only a super administrator can publish, unpublish or archive articles.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish article' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
    expect(titleInput()).toBeEnabled();
  });

  it('AUDITOR gets a read-only list and editor, with preview and history still available', async () => {
    renderFor('AUDITOR');
    expect(await screen.findByRole('button', { name: 'View Walking basics' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New article' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'View Walking basics' }));
    await screen.findByRole('heading', { level: 2, name: /Walking basics/ });
    expect(titleInput()).toBeDisabled();
    expect(screen.getByText(/Read-only access/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Save draft|Draft saved)$/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open preview' })).toBeEnabled();
    expect(screen.getByRole('tab', { name: 'History' })).toBeInTheDocument();
  });

  it('SUPPORT is refused at the container and makes no request', () => {
    renderFor('SUPPORT');
    expect(screen.getByText('You do not have access to Health Resources.')).toBeInTheDocument();
    expect(api.listHealthResources).not.toHaveBeenCalled();
  });

  it('a live article offers an update flow and unpublish, never a first publication', async () => {
    api.getHealthResource.mockResolvedValue(liveArticle());
    await openArticle('SUPER_ADMIN');
    expect(screen.getByRole('button', { name: 'Publish updated draft' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Unpublish' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish article' })).not.toBeInTheDocument();
  });

  it('an archived article is read-only for every role', async () => {
    api.getHealthResource.mockResolvedValue(readyArticle({ status: 'ARCHIVED', archivedAt: '2026-12-01T10:00:00Z' }));
    await openArticle('SUPER_ADMIN');
    expect(screen.getByText('This article is archived. It is hidden from patients and cannot be edited.')).toBeInTheDocument();
    expect(titleInput()).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^(Save draft|Draft saved)$/ })).not.toBeInTheDocument();
  });
});

describe('navigation entry', () => {
  const dashboardPayload = {
    overview: ['Total Patients', 'Appointment Today', 'Referrals Today', 'On-Going Consultation', 'Appointments Completed', 'Total Specialists', 'Total Medical Officers', 'Total Allied Medical Officers', 'Total Facilities'].map((label) => ({ label, value: 0 })),
    appointmentTrend: [{ label: '00:00', value: 0 }], referralTrend: [], attentionNeeded: [], recentActivities: [], topFacilities: [], topSpecialists: [],
  };

  it('has no separate Health Resources sidebar item; it lives under Communication', async () => {
    api.getDashboard.mockResolvedValue(dashboardPayload);
    render(<Dashboard currentAdmin={{ id: 'a', role: 'ADMIN' }} />);
    await screen.findByText('Total Patients');
    expect(screen.queryByText('Health Resources')).not.toBeInTheDocument();
    expect(screen.getByText('Communication')).toBeInTheDocument();
  });

  it('hides Health Resources from SUPPORT', async () => {
    api.getDashboard.mockResolvedValue(dashboardPayload);
    render(<Dashboard currentAdmin={{ id: 'a', role: 'SUPPORT' }} />);
    await screen.findByText('Total Patients');
    expect(screen.queryByText('Health Resources')).not.toBeInTheDocument();
  });
});

describe('list, filtering and pagination', () => {
  it('shows an empty state when there are no articles and a filter-specific one when a filter matches nothing', async () => {
    api.listHealthResources.mockResolvedValue(page([]));
    renderFor('SUPER_ADMIN');
    expect(await screen.findByText('No articles yet.')).toBeInTheDocument();
    api.listHealthResources.mockResolvedValue(page([]));
    fireEvent.change(screen.getByRole('combobox', { name: /Show/ }), { target: { value: 'PUBLISHED' } });
    expect(await screen.findByText('No articles match this filter.')).toBeInTheDocument();
    expect(api.listHealthResources).toHaveBeenLastCalledWith({ status: 'PUBLISHED', page: 1, limit: 20 });
  });

  it('pages through results and reports the range', async () => {
    api.listHealthResources.mockResolvedValue(page([listRow()], 45));
    renderFor('SUPER_ADMIN');
    expect(await screen.findByText('Showing 1–20 of 45')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(api.listHealthResources).toHaveBeenLastCalledWith({ status: '', page: 2, limit: 20 }));
  });

  it('shows an error with retry, never an empty list', async () => {
    api.listHealthResources.mockRejectedValueOnce(new Error('Service unavailable')).mockResolvedValueOnce(page([listRow()]));
    renderFor('SUPER_ADMIN');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('No articles yet.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Edit Walking basics' })).toBeInTheDocument();
  });
});

describe('content type: Write Article or Publish PDF', () => {
  it('defaults to Write Article, and choosing Publish PDF replaces the body editor with the PDF section', async () => {
    renderFor('SUPER_ADMIN');
    fireEvent.click(await screen.findByRole('button', { name: 'New article' }));
    expect(screen.getByRole('radio', { name: 'Write Article' })).toBeChecked();
    expect(screen.getByRole('heading', { name: 'Article content' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Publish PDF' }));
    expect(screen.getByRole('heading', { name: 'Original PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Article content' })).not.toBeInTheDocument();
  });

  it('creates a PDF article with no written blocks and the content type', async () => {
    api.createHealthResource.mockResolvedValue({ id: 'pdf-id', version: 1 });
    api.getHealthResource.mockResolvedValue(article({ id: 'pdf-id' }));
    renderFor('SUPER_ADMIN');
    fireEvent.click(await screen.findByRole('button', { name: 'New article' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Publish PDF' }));
    fireEvent.change(screen.getByRole('textbox', { name: /^Title/ }), { target: { value: 'Walking guide' } });
    fireEvent.change(screen.getByRole('textbox', { name: /Author name/ }), { target: { value: 'Dr Example' } });
    fireEvent.change(screen.getByRole('textbox', { name: /^Category/ }), { target: { value: 'Activity' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create article' }));
    await waitFor(() => expect(api.createHealthResource).toHaveBeenCalledTimes(1));
    expect(api.createHealthResource.mock.calls[0][0]).toMatchObject({
      contentType: 'PDF', documentMediaId: null, content: { schemaVersion: 1, blocks: [] },
    });
  });

  it('a saved PDF article shows its content type as fixed, with no type choice', async () => {
    api.getHealthResource.mockResolvedValue(article({ draft: draftRow({ contentType: 'PDF', content: { schemaVersion: 1, blocks: [] } }) }));
    await openArticle('SUPER_ADMIN');
    expect(screen.queryByRole('radio', { name: 'Publish PDF' })).not.toBeInTheDocument();
    expect(screen.getByText(/This cannot be changed after the first save/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Original PDF' })).toBeInTheDocument();
  });

  it('the preview shows the original PDF from its read URL', async () => {
    api.getHealthResource.mockResolvedValue(article({ draft: draftRow({ contentType: 'PDF', documentMediaId: 'doc-1', content: { schemaVersion: 1, blocks: [] } }) }));
    api.previewHealthResource.mockResolvedValueOnce({
      articleId: ART, source: 'draft', version: 3,
      article: draftRow({ contentType: 'PDF', documentMediaId: 'doc-1', content: { schemaVersion: 1, blocks: [] } }),
      mediaUrls: { 'doc-1': 'https://cdn.test/guide.pdf' },
    });
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }));
    const preview = await screen.findByRole('article', { name: 'Article preview' });
    expect(preview.querySelector('iframe.hr-render__pdf')).toHaveAttribute('src', 'https://cdn.test/guide.pdf');
  });
});

describe('creation', () => {
  it('derives the slug from the title and creates the article with a heading block', async () => {
    api.createHealthResource.mockResolvedValue({ id: 'new-id', version: 1 });
    api.getHealthResource.mockResolvedValue(article({ id: 'new-id' }));
    renderFor('SUPER_ADMIN');
    fireEvent.click(await screen.findByRole('button', { name: 'New article' }));
    fireEvent.change(screen.getByRole('textbox', { name: /^Title/ }), { target: { value: 'Walking basics' } });
    expect(screen.getByRole('textbox', { name: /Web address/ })).toHaveValue('walking-basics');
    fireEvent.change(screen.getByRole('textbox', { name: /Author name/ }), { target: { value: 'Dr Example' } });
    fireEvent.change(screen.getByRole('textbox', { name: /^Category/ }), { target: { value: 'Activity' } });
    fireEvent.change(screen.getByRole('combobox', { name: /Add content/ }), { target: { value: 'heading' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to article' }));
    fireEvent.change(within(screen.getByRole('article', { name: 'Heading 1' })).getAllByRole('textbox')[0], { target: { value: 'Getting started' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create article' }));
    await waitFor(() => expect(api.createHealthResource).toHaveBeenCalledTimes(1));
    expect(api.createHealthResource.mock.calls[0][0]).toMatchObject({
      slug: 'walking-basics', title: 'Walking basics', category: 'Activity',
      content: { schemaVersion: 1, blocks: [{ type: 'heading', level: 2, text: 'Getting started' }] },
    });
    await waitFor(() => expect(api.getHealthResource).toHaveBeenCalledWith('new-id'));
  });

  it('sends the largest valid article (about 110 KB) without refusing it', async () => {
    // Content is at the 80 KiB content limit and the request carries 30 maximum-length references: about 110 KB in total.
    const blocks = Array.from({ length: 52 }, (_, index) => ({ type: 'paragraph', runs: [{ text: 'x'.repeat(1500) }] }));
    const references = Array.from({ length: 30 }, (_, index) => ({ text: `Ref ${index} ${'r'.repeat(390)}`, url: `https://example.invalid/${'u'.repeat(470)}` }));
    api.getHealthResource.mockResolvedValue(readyArticle({ draft: draftRow({ coverMediaId: COVER, content: { schemaVersion: 1, blocks }, references }) }));
    await openArticle('SUPER_ADMIN');
    fireEvent.change(titleInput(), { target: { value: 'Long article' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.saveHealthResourceDraft).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/too large to save/)).not.toBeInTheDocument();
  });

  it('blocks creation while a block is blank and names the problem', async () => {
    renderFor('SUPER_ADMIN');
    fireEvent.click(await screen.findByRole('button', { name: 'New article' }));
    fireEvent.change(screen.getByRole('textbox', { name: /^Title/ }), { target: { value: 'Walking basics' } });
    fireEvent.change(screen.getByRole('combobox', { name: /Add content/ }), { target: { value: 'heading' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to article' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create article' }));
    expect(await screen.findByText('Please fix the highlighted items before saving.')).toBeInTheDocument();
    // The message appears in the summary and inline on the block, so both are expected.
    expect(screen.getAllByText('The heading needs text.').length).toBeGreaterThanOrEqual(2);
    expect(api.createHealthResource).not.toHaveBeenCalled();
  });
});

describe('draft editing and saving', () => {
  it('saves a draft with the version it loaded and reports the live state', async () => {
    await openArticle('SUPER_ADMIN');
    expect(saveButton()).toBeDisabled();
    fireEvent.change(titleInput(), { target: { value: 'Walking basics revised' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.saveHealthResourceDraft).toHaveBeenCalledTimes(1));
    expect(api.saveHealthResourceDraft).toHaveBeenCalledWith(ART, expect.objectContaining({ expectedVersion: 3, title: 'Walking basics revised' }));
    expect(await screen.findByText(/Draft saved \(draft version 2\)/)).toBeInTheDocument();
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('clears the saving state after a failed save under StrictMode', async () => {
    api.saveHealthResourceDraft.mockRejectedValueOnce(apiError(409, 'This article was changed elsewhere. Reload it before saving.'));
    api.getHealthResource.mockResolvedValue(readyArticle());
    render(<StrictMode><HealthResources currentAdmin={{ id: 'admin-1', role: 'SUPER_ADMIN' }} /></StrictMode>);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Walking basics' }));
    await screen.findByRole('heading', { level: 2, name: /Walking basics/ });
    fireEvent.change(titleInput(), { target: { value: 'Strict edit' } });
    fireEvent.click(saveButton());
    expect(await screen.findByText(/Someone else saved this article/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saving…' })).not.toBeInTheDocument();
    expect(titleInput()).toBeEnabled();
  });

  it('removes the on-screen dirty state only after the save succeeds', async () => {
    let resolve;
    api.saveHealthResourceDraft.mockReturnValue(new Promise((done) => { resolve = done; }));
    await openArticle('SUPER_ADMIN');
    fireEvent.change(titleInput(), { target: { value: 'Pending title' } });
    fireEvent.click(saveButton());
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    resolve({ version: 4, draftVersionNumber: 2 });
    expect(await screen.findByText(/Draft saved/)).toBeInTheDocument();
  });
});

describe('block management', () => {
  it('adds, reorders and removes blocks and keeps their numbering', async () => {
    await openArticle('SUPER_ADMIN');
    fireEvent.change(screen.getByRole('combobox', { name: /Add content/ }), { target: { value: 'callout' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to article' }));
    expect(screen.getAllByRole('article').map((node) => node.getAttribute('aria-label'))).toEqual(['Heading 1', 'Paragraph 2', 'Notice 3']);
    fireEvent.click(screen.getByRole('button', { name: 'Move Notice 3 up' }));
    expect(screen.getAllByRole('article').map((node) => node.getAttribute('aria-label'))).toEqual(['Heading 1', 'Notice 2', 'Paragraph 3']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Notice 2' }));
    expect(screen.getAllByRole('article').map((node) => node.getAttribute('aria-label'))).toEqual(['Heading 1', 'Paragraph 2']);
  });

  it('shows length indicators for text fields', async () => {
    await openArticle('SUPER_ADMIN');
    expect(screen.getByText('14 / 140')).toBeInTheDocument();
  });
});

describe('unsaved-change protection', () => {
  it('asks before leaving with unsaved edits, and keeps them when the user cancels', async () => {
    await openArticle('SUPER_ADMIN');
    fireEvent.change(titleInput(), { target: { value: 'Unsaved change' } });
    fireEvent.click(screen.getByRole('button', { name: '← Articles' }));
    const dialog = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(titleInput()).toHaveValue('Unsaved change');
    expect(api.listHealthResources).toHaveBeenCalledTimes(1);
  });

  it('discards only when the user confirms', async () => {
    await openArticle('SUPER_ADMIN');
    fireEvent.change(titleInput(), { target: { value: 'Unsaved change' } });
    fireEvent.click(screen.getByRole('button', { name: '← Articles' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByRole('button', { name: 'Edit Walking basics' })).toBeInTheDocument();
    expect(api.listHealthResources).toHaveBeenCalledTimes(2);
  });

  it('warns the browser before the page is closed with unsaved edits', async () => {
    await openArticle('SUPER_ADMIN');
    fireEvent.change(titleInput(), { target: { value: 'Unsaved change' } });
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('stale versions (409) recovery', () => {
  it('keeps the unsaved edits, offers a reload, and never overwrites silently', async () => {
    api.saveHealthResourceDraft.mockRejectedValueOnce(apiError(409, 'This article was changed elsewhere. Reload it before saving.'));
    await openArticle('SUPER_ADMIN');
    fireEvent.change(titleInput(), { target: { value: 'My edit' } });
    fireEvent.click(saveButton());
    expect(await screen.findByText(/Someone else saved this article/)).toBeInTheDocument();
    expect(titleInput()).toHaveValue('My edit');
    expect(window.sessionStorage.getItem(`hr-unsaved-edits:${ART}`)).toContain('My edit');
    expect(api.saveHealthResourceDraft).toHaveBeenCalledTimes(1);

    api.getHealthResource.mockResolvedValueOnce(readyArticle({ version: 4, draft: draftRow({ title: 'Colleague title', coverMediaId: COVER }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Load the latest saved version' }));
    await waitFor(() => expect(titleInput()).toHaveValue('Colleague title'));
    expect(screen.getByText(/Your previous edits are kept/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Restore my edits' }));
    expect(titleInput()).toHaveValue('My edit');
  });

  it('discards kept edits only on request', async () => {
    api.saveHealthResourceDraft.mockRejectedValueOnce(apiError(409, 'This article was changed elsewhere. Reload it before saving.'));
    await openArticle('SUPER_ADMIN');
    fireEvent.change(titleInput(), { target: { value: 'My edit' } });
    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole('button', { name: 'Discard kept edits' }));
    expect(window.sessionStorage.getItem(`hr-unsaved-edits:${ART}`)).toBeNull();
  });

  it('a stale publish asks for a reload instead of publishing', async () => {
    api.publishHealthResource.mockRejectedValueOnce(apiError(409, 'This article was changed elsewhere. Reload it before saving.'));
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Publish article' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish to patients' }));
    expect(await screen.findByText('This article changed elsewhere. Reload the latest version, check it, then try again.')).toBeInTheDocument();
  });
});

describe('publication', () => {
  it('requires a confirmation that explains the effect before publishing', async () => {
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Publish article' }));
    const dialog = await screen.findByRole('dialog', { name: 'Publish this article?' });
    expect(within(dialog).getByText(/Patients will see the saved content/)).toBeInTheDocument();
    expect(api.publishHealthResource).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish to patients' }));
    await waitFor(() => expect(api.publishHealthResource).toHaveBeenCalledWith(ART, 3));
    expect(await screen.findByText('Published. Patients can now see the saved content.')).toBeInTheDocument();
  });

  it('shows the requirements the server reports, not a generic failure', async () => {
    api.publishHealthResource.mockRejectedValueOnce(apiError(400, 'Article is incomplete', ['Add a reference that patients can read.']));
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Publish article' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish to patients' }));
    expect(await screen.findByText('Add a reference that patients can read.')).toBeInTheDocument();
    expect(screen.getByText('The article cannot be published yet')).toBeInTheDocument();
  });

  it('a repeated publication reports that nothing is new and reloads', async () => {
    api.publishHealthResource.mockRejectedValueOnce(apiError(409, 'There are no unpublished changes to publish.'));
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Publish article' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish to patients' }));
    expect(await screen.findByText(/Nothing new to publish/)).toBeInTheDocument();
    expect(api.getHealthResource.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('a live article with pending changes uses the update dialog and unpublish confirms separately', async () => {
    api.getHealthResource.mockResolvedValue(liveArticle());
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Publish updated draft' }));
    expect(await screen.findByRole('dialog', { name: 'Publish the updated draft?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
    const dialog = await screen.findByRole('dialog', { name: 'Unpublish this article?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Unpublish' }));
    await waitFor(() => expect(api.unpublishHealthResource).toHaveBeenCalledWith(ART, 3));
  });

  it('publication is disabled while there are unsaved edits', async () => {
    await openArticle('SUPER_ADMIN');
    fireEvent.change(titleInput(), { target: { value: 'Changed' } });
    expect(screen.getByRole('button', { name: 'Publish article' })).toBeDisabled();
    expect(screen.getByText(/Save your changes before publishing/)).toBeInTheDocument();
  });

  it('lists what is missing before publication, including the unavailable cover', async () => {
    api.getHealthResource.mockResolvedValue(article());
    await openArticle('SUPER_ADMIN');
    expect(screen.getByText('Add a cover image.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish article' })).toBeDisabled();
  });

  it('publication is enabled only once every required item is complete', async () => {
    await openArticle('SUPER_ADMIN');
    expect(screen.getByRole('button', { name: 'Publish article' })).toBeEnabled();
  });
});

describe('preview', () => {
  it('shows the saved draft as a preview and publishes nothing', async () => {
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }));
    expect(await screen.findByText(/Previewing the saved draft \(version 3\)/)).toBeInTheDocument();
    const preview = screen.getByRole('article', { name: 'Article preview' });
    expect(within(preview).getByRole('heading', { name: 'Walking basics' })).toBeInTheDocument();
    expect(api.publishHealthResource).not.toHaveBeenCalled();
    expect(api.saveHealthResourceDraft).not.toHaveBeenCalled();
  });

  it('renders the cover, video and embedded images from preview URLs, and hides video when none is uploaded', async () => {
    api.previewHealthResource.mockResolvedValueOnce({
      articleId: ART, source: 'draft', version: 3,
      article: draftRow({ coverMediaId: COVER, videoMediaId: 'vid-1', videoThumbnailMediaId: null, content: { schemaVersion: 1, blocks: [{ id: 'b1', type: 'image', mediaId: 'img-1', alt: 'Walkers', caption: '' }] } }),
      mediaUrls: { [COVER]: 'https://cdn.test/cover.jpg', 'vid-1': 'https://cdn.test/video.mp4', 'img-1': 'https://cdn.test/inline.jpg' },
    });
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }));
    const preview = await screen.findByRole('article', { name: 'Article preview' });
    expect(preview.querySelector('img.hr-render__cover')).toHaveAttribute('src', 'https://cdn.test/cover.jpg');
    expect(preview.querySelector('video')).toHaveAttribute('src', 'https://cdn.test/video.mp4');
    expect(preview.querySelector('figure img')).toHaveAttribute('src', 'https://cdn.test/inline.jpg');
  });

  it('hides the video element when the article has no video', async () => {
    api.previewHealthResource.mockResolvedValueOnce({
      articleId: ART, source: 'draft', version: 3, article: draftRow({ coverMediaId: COVER, videoMediaId: null }), mediaUrls: { [COVER]: 'https://cdn.test/cover.jpg' },
    });
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }));
    const preview = await screen.findByRole('article', { name: 'Article preview' });
    expect(preview.querySelector('video')).toBeNull();
  });

  it('shows an error when the preview cannot be opened', async () => {
    api.previewHealthResource.mockRejectedValueOnce(new Error('Preview is unavailable.'));
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }));
    expect(await screen.findByText('Preview is unavailable.')).toBeInTheDocument();
  });
});

describe('revision history (read-only)', () => {
  it('lists stored versions and recent administrative activity', async () => {
    api.listHealthResourceVersions.mockResolvedValue({ items: [{ versionNumber: 1, state: 'PUBLISHED', title: 'Walking basics', createdAt: '2026-11-01T10:00:00Z', publishedAt: '2026-11-01T10:00:00Z' }] });
    await openArticle('AUDITOR');
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(await screen.findByText('Version 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Activity' }));
    expect(await screen.findByText('No administrative activity is recorded yet.')).toBeInTheDocument();
  });

  it('shows empty history and reports a failed history load', async () => {
    api.listHealthResourceVersions.mockRejectedValueOnce(new Error('History unavailable'));
    await openArticle('AUDITOR');
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('History unavailable');
  });
});

describe('loading, errors and media', () => {
  it('shows a loading state, then an error with retry for a failed article load', async () => {
    api.getHealthResource.mockRejectedValueOnce(apiError(500, 'Article unavailable'));
    renderFor('SUPER_ADMIN');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Walking basics' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Article unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 2, name: /Walking basics/ })).toBeInTheDocument();
  });

  it('shows the loading message while the article is fetched', async () => {
    api.getHealthResource.mockReturnValue(new Promise(() => {}));
    renderFor('SUPER_ADMIN');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Walking basics' }));
    expect(screen.getByRole('status')).toHaveTextContent('Loading article…');
  });

  it('read-only roles see no upload control, and a selected image is described without an internal identifier', async () => {
    api.getHealthResource.mockResolvedValue(readyArticle());
    await openArticle('AUDITOR');
    expect(screen.queryByRole('button', { name: 'Upload cover image' })).not.toBeInTheDocument();
    expect(screen.getByText('Cover image selected')).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(COVER.slice(0, 8)))).not.toBeInTheDocument();
  });

  it('hides media upload controls with an explanation when uploads are not enabled, and makes no upload request', async () => {
    await openArticle('SUPER_ADMIN');
    expect(screen.getByText(/cannot be uploaded yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload cover image' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload video' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/Media uploads are not enabled in this environment/).length).toBeGreaterThan(0);
    expect(api.createHealthResource).not.toHaveBeenCalled();
  });
});

describe('simplified editorial form and article banner', () => {
  it('the editor has no Summary or Author credentials field, label, counter or requirement', async () => {
    await openArticle('SUPER_ADMIN');
    expect(screen.queryByRole('textbox', { name: /Summary/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Summary \(shown/)).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Author credentials/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Author credentials')).not.toBeInTheDocument();
    expect(screen.queryByText(/Write an introduction/)).not.toBeInTheDocument();
    // Retained fields stay in place.
    expect(screen.getByRole('textbox', { name: /^Title/ })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Author name/ })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Category/ })).toBeInTheDocument();
  });

  it('saving a draft without a summary or credentials sends them as null, and the article stays saveable', async () => {
    api.getHealthResource.mockResolvedValue(readyArticle({ draft: draftRow({ introduction: '', authorCredentials: '', coverMediaId: COVER }) }));
    await openArticle('SUPER_ADMIN');
    fireEvent.change(titleInput(), { target: { value: 'Walking basics today' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.saveHealthResourceDraft).toHaveBeenCalledTimes(1));
    const [articleId, body] = api.saveHealthResourceDraft.mock.calls[0];
    expect(articleId).toBe(ART);
    expect(body).toMatchObject({ title: 'Walking basics today', introduction: null, authorCredentials: null, authorName: 'Dr Example' });
  });

  it('editing a previously published article keeps its historical summary and credentials in the save', async () => {
    api.getHealthResource.mockResolvedValue(liveArticle());
    api.getHealthResource.mockResolvedValueOnce(article({
      status: 'PUBLISHED', firstPublishedAt: '2026-11-01T10:00:00Z',
      published: draftRow({ versionNumber: 1, state: 'PUBLISHED', coverMediaId: COVER, publishedAt: '2026-11-01T10:00:00Z', introduction: 'Historical summary.', authorCredentials: 'MBBS' }),
      draft: null,
    }));
    renderFor('SUPER_ADMIN');
    fireEvent.click(await screen.findByRole('button', { name: /^(Edit|View) Walking basics$/ }));
    await screen.findByRole('heading', { level: 2, name: /Walking basics/ });
    fireEvent.change(titleInput(), { target: { value: 'Walking basics (update)' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.saveHealthResourceDraft).toHaveBeenCalledTimes(1));
    expect(api.saveHealthResourceDraft.mock.calls[0][1]).toMatchObject({ introduction: 'Historical summary.', authorCredentials: 'MBBS' });
  });

  it('the preview shows the logo, uppercase category, title, author and an explicit unpublished date for a draft', async () => {
    api.previewHealthResource.mockResolvedValueOnce({ articleId: ART, source: 'draft', version: 3, article: draftRow({ coverMediaId: COVER, publishedAt: null }), mediaUrls: { [COVER]: 'https://cdn.test/cover.jpg' } });
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }));
    const preview = await screen.findByRole('article', { name: 'Article preview' });
    const banner = within(preview).getByTestId('hr-banner');
    expect(within(banner).getByRole('img', { name: 'Axonlink' })).toBeInTheDocument();
    expect(within(banner).getByTestId('hr-banner-category')).toHaveTextContent('ACTIVITY');
    expect(within(banner).getByRole('heading', { level: 2, name: 'Walking basics' })).toBeInTheDocument();
    expect(within(banner).getByTestId('hr-banner-author')).toHaveTextContent('Dr Example');
    expect(within(banner).getByTestId('hr-banner-date')).toHaveTextContent('Not yet published');
    expect(within(preview).queryByText('Axonlink · Health Resources')).not.toBeInTheDocument();
    expect(within(preview).getAllByText(/Not yet published/)).toHaveLength(1);
    // The banner comes before the cover in the preview.
    const cover = preview.querySelector('img.hr-render__cover');
    expect(banner.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the preview shows the live publication date when the article is live, and the title follows edits without reopening', async () => {
    api.getHealthResource.mockResolvedValue(liveArticle());
    api.previewHealthResource.mockResolvedValueOnce({ articleId: ART, source: 'draft', version: 2, article: draftRow({ versionNumber: 2, coverMediaId: COVER, publishedAt: null }), mediaUrls: {} });
    renderFor('SUPER_ADMIN');
    fireEvent.click(await screen.findByRole('button', { name: /^(Edit|View) Walking basics$/ }));
    await screen.findByRole('heading', { level: 2, name: /Walking basics/ });
    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }));
    const preview = await screen.findByRole('article', { name: 'Article preview' });
    expect(within(preview).getByTestId('hr-banner-date')).toHaveTextContent('November 1, 2026');
    fireEvent.change(titleInput(), { target: { value: 'Retitled while previewing' } });
    expect(within(preview).getByTestId('hr-banner-title')).toHaveTextContent('Retitled while previewing');
  });

  it('a long title and a long author name stay inside the banner with their full text', async () => {
    const longTitle = 'Understanding the long-term management of blood pressure in adults living with several coexisting conditions across a changing climate';
    const longAuthor = 'Professor Ngozi Adeyemi-Okonkwo of the National Department of Preventive and Community Health Services';
    api.previewHealthResource.mockResolvedValueOnce({ articleId: ART, source: 'draft', version: 3, article: draftRow({ coverMediaId: null }), mediaUrls: {} });
    await openArticle('SUPER_ADMIN');
    // The banner follows the editor's metadata, so the long values are entered in the form itself.
    fireEvent.change(titleInput(), { target: { value: longTitle } });
    fireEvent.change(screen.getByRole('textbox', { name: /Author name/ }), { target: { value: longAuthor } });
    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }));
    const preview = await screen.findByRole('article', { name: 'Article preview' });
    expect(within(preview).getByTestId('hr-banner-title')).toHaveTextContent(longTitle);
    expect(within(preview).getByTestId('hr-banner-author')).toHaveTextContent(longAuthor);
  });

  it('an article with no summary and no author credentials still previews with its banner and body', async () => {
    api.previewHealthResource.mockResolvedValueOnce({ articleId: ART, source: 'draft', version: 3, article: draftRow({ introduction: '', authorCredentials: '', coverMediaId: null }), mediaUrls: {} });
    await openArticle('SUPER_ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'Open preview' }));
    const preview = await screen.findByRole('article', { name: 'Article preview' });
    expect(within(preview).getByTestId('hr-banner-title')).toHaveTextContent('Walking basics');
    expect(within(preview).getByText('Walk daily.')).toBeInTheDocument();
    expect(preview.querySelector('.hr-render__intro')).toBeNull();
  });

  it('historical snapshots show the content without inventing a publication date', () => {
    const snapshot = draftRow({ publishedAt: undefined, title: 'Archived wording' });
    const { container } = render(<ArticleRenderer article={snapshot} label="Historical content (read only)" dateLabel={null} />);
    expect(container.querySelector('[data-testid="hr-banner-date"]')).toBeNull();
    expect(screen.getByTestId('hr-banner-title')).toHaveTextContent('Archived wording');
  });
});

describe('article banner layout', () => {
  it('the banner is a rectangle with no rounded corners, and the article preview bleeds it to the preview edges', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(resolve(process.cwd(), 'src/HealthResources/healthResources.css'), 'utf8');
    expect(css).toMatch(/\.hr-banner \{[^}]*border-radius: 0;/);
    expect(css).toMatch(/\.hr-preview \.hr-banner \{ margin: 0 -12px 16px; max-width: calc\(100% \+ 24px\); \}/);
    expect(css).toMatch(/\.hr-preview \{[^}]*padding: 12px;/);
  });
});
