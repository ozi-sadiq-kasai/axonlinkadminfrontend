import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createHealthResource, getHealthResource, previewHealthResource, publishHealthResource, reorderHealthResource, saveHealthResourceDraft,
  archiveHealthResource, unpublishHealthResource,
} from "../authentication/authApi";
import ArticleRenderer from "./ArticleRenderer";
import BlockEditor, { LengthCounter } from "./BlockEditor";
import MediaField from "./MediaField";
import PublicationPanel from "./PublicationPanel";
import RevisionHistory from "./RevisionHistory";
import {
  HEALTH_RESOURCE_LIMITS, articleStateOf, draftPayloadFromForm, editorSourceOf, emptyForm, formFromRow, formatAdminDate,
  ADMIN_REQUEST_LIMIT_BYTES, CONTENT_TYPE, isPdfForm, payloadBytes, publicationRequirements, serializeForm, slugFromTitle, validateFormForDraft,
} from "./healthResourceModel";

// The editor works on a local copy. Saving writes a draft with the version it loaded (expectedVersion). A live article is
// never changed by editing: its edits are a separate draft until an explicit publication.
const backupKey = (articleId) => `hr-unsaved-edits:${articleId}`;

function readBackup(articleId) {
  try {
    const raw = window.sessionStorage.getItem(backupKey(articleId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeBackup(articleId, form) {
  try {
    window.sessionStorage.setItem(backupKey(articleId), JSON.stringify({ form, savedAt: new Date().toISOString() }));
  } catch {
    // Storage may be unavailable (private browsing). The form itself still keeps the edits on screen.
  }
}

function clearBackup(articleId) {
  try { window.sessionStorage.removeItem(backupKey(articleId)); } catch { /* ignore */ }
}

const isStaleVersionError = (error) => error.status === 409 && /changed elsewhere/i.test(error.message);
const isAlreadyLiveError = (error) => error.status === 409 && /no unpublished changes/i.test(error.message);

export default function ArticleEditor({ articleId, capabilities, onDirtyChange, onCreated, onBack }) {
  const isNew = !articleId;
  const [article, setArticle] = useState(null);
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [baseline, setBaseline] = useState(() => serializeForm(emptyForm()));
  const [version, setVersion] = useState(undefined);
  const [slugTouched, setSlugTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saveErrors, setSaveErrors] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [conflict, setConflict] = useState(false);
  const [backupAvailable, setBackupAvailable] = useState(false);
  const [lastSaved, setLastSaved] = useState(null);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishErrors, setPublishErrors] = useState([]);
  const [publishNotice, setPublishNotice] = useState("");
  const [displayOrder, setDisplayOrder] = useState(0);
  const [orderBusy, setOrderBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [tab, setTab] = useState("editor");
  const mounted = useRef(true);

  // Set on every mount: React StrictMode runs effects twice in development, so a cleanup-only flag would stay false.
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const applyArticle = useCallback((latest) => {
    const { row } = editorSourceOf(latest);
    const nextForm = formFromRow(row);
    setArticle(latest);
    setForm(nextForm);
    setBaseline(serializeForm(nextForm));
    setVersion(latest.version);
    setDisplayOrder(latest.displayOrder ?? 0);
    setSlugTouched(true);
    setFieldErrors({});
    setSaveErrors([]);
    setConflict(false);
    const backup = readBackup(latest.id);
    setBackupAvailable(Boolean(backup));
  }, []);

  const loadArticle = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      applyArticle(await getHealthResource(articleId));
    } catch (reason) {
      setLoadError(reason.message || "This article could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [articleId, applyArticle]);

  useEffect(() => {
    if (!isNew) loadArticle();
  }, [isNew, loadArticle]);

  const dirty = useMemo(() => serializeForm(form) !== baseline, [form, baseline]);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const status = article?.status || "DRAFT";
  // Archived articles cannot be edited from this console; the role check is enforced by the backend as well.
  const readOnly = !capabilities.canDraft || status === "ARCHIVED";
  const isLive = Boolean(article?.published) && status === "PUBLISHED";
  const hasDraft = Boolean(article?.draft) || isNew;
  const hasUnpublishedChanges = Boolean(article?.draft) && isLive;
  const state = articleStateOf({ status, firstPublishedAt: article?.firstPublishedAt, hasUnpublishedChanges });
  const requirements = useMemo(() => publicationRequirements(form), [form]);
  const locked = Boolean(article?.firstPublishedAt);

  const update = (patch) => {
    setForm((current) => ({ ...current, ...patch }));
    setSaveNotice("");
    setSaveError("");
    setSaveErrors([]);
  };

  const onTitleChange = (title) => update({ title, ...(isNew && !slugTouched ? { slug: slugFromTitle(title) } : {}) });

  async function save() {
    setSaveNotice("");
    setSaveError("");
    setSaveErrors([]);
    const checks = validateFormForDraft(form);
    setFieldErrors(checks.fieldErrors);
    if (checks.blocking) {
      const problems = [
        checks.blockErrors.__article,
        ...Object.entries(checks.blockErrors).filter(([key]) => key !== "__article").flatMap(([, list]) => list),
        ...Object.values(checks.fieldErrors),
        checks.contentTooLarge ? "The article content is too large to save. Shorten some text or remove a block." : null,
      ].filter(Boolean);
      setSaveErrors(problems);
      setSaveError("Please fix the highlighted items before saving.");
      return;
    }
    if (!form.slug.trim()) {
      setSaveError("Add a web address (slug) before saving.");
      return;
    }
    const payload = draftPayloadFromForm(form, isNew ? undefined : version);
    if (payloadBytes(payload) > ADMIN_REQUEST_LIMIT_BYTES) {
      setSaveError(`This article is too large to save (${Math.round(payloadBytes(payload) / 1024)} KB; the limit is ${ADMIN_REQUEST_LIMIT_BYTES / 1024} KB). Shorten some text or remove a reference or block.`);
      return;
    }
    setSaving(true);
    try {
      if (isNew) {
        const created = await createHealthResource(payload);
        clearBackup(created.id);
        onCreated?.(created.id);
        return;
      }
      const result = await saveHealthResourceDraft(articleId, payload);
      clearBackup(articleId);
      setVersion(result.version);
      setBaseline(serializeForm(form));
      setLastSaved(new Date());
      setSaveNotice(`Draft saved (draft version ${result.draftVersionNumber}). The live version is ${isLive ? "unchanged" : "not published yet"}.`);
      setBackupAvailable(false);
      const latest = await getHealthResource(articleId).catch(() => null);
      if (mounted.current && latest) setArticle(latest);
    } catch (reason) {
      if (reason.status === 409 && isStaleVersionError(reason)) {
        writeBackup(articleId, form);
        setConflict(true);
        setBackupAvailable(true);
        setSaveError("Someone else saved this article after you opened it. Your edits are still on screen and have been kept safe. Review the latest version before saving again.");
      } else if (reason.status === 409) {
        setSaveError(reason.message);
      } else if (reason.status === 400) {
        setSaveErrors(Array.isArray(reason.details) && reason.details.length ? reason.details : [reason.message]);
        setSaveError("The server could not save these changes.");
      } else {
        setSaveError(reason.message || "The draft could not be saved. Your edits are still on screen; try again.");
      }
    } finally {
      if (mounted.current) setSaving(false);
    }
  }

  async function loadLatestKeepingEdits() {
    try {
      const latest = await getHealthResource(articleId);
      writeBackup(articleId, form);
      applyArticle(latest);
      setBackupAvailable(true);
      setSaveNotice("Loaded the latest saved version. Your previous edits are kept and can be restored below.");
    } catch (reason) {
      setSaveError(reason.message || "The latest version could not be loaded.");
    }
  }

  function restoreBackup() {
    const backup = readBackup(articleId);
    if (!backup) return;
    setForm(backup.form);
    setSaveNotice("Your earlier edits are restored on screen but not saved. Review them against the latest version, then save.");
    setConflict(false);
  }

  function discardBackup() {
    clearBackup(articleId);
    setBackupAvailable(false);
    setSaveNotice("Discarded the kept edits.");
  }

  async function runPublication(kind) {
    setPublishBusy(true);
    setPublishErrors([]);
    setPublishNotice("");
    try {
      if (kind === "unpublish") await unpublishHealthResource(articleId, version);
      else if (kind === "archive") await archiveHealthResource(articleId, version);
      else await publishHealthResource(articleId, version);
      const messages = {
        publish: "Published. Patients can now see the saved content.",
        "publish-update": "Updated draft published. Patients now see the saved content.",
        unpublish: "Unpublished. Patients can no longer see this article.",
        archive: "Archived. The article is hidden from patients.",
      };
      await loadArticle();
      setPublishNotice(messages[kind] || "Done.");
    } catch (reason) {
      if (isAlreadyLiveError(reason)) {
        setPublishNotice("Nothing new to publish: the saved content is already live. The latest state has been reloaded.");
        await loadArticle();
      } else if (isStaleVersionError(reason)) {
        setPublishErrors(["This article changed elsewhere. Reload the latest version, check it, then try again."]);
      } else if (reason.status === 400 && Array.isArray(reason.details) && reason.details.length) {
        setPublishErrors(reason.details);
      } else {
        setPublishErrors([reason.message || "The action could not be completed."]);
      }
    } finally {
      if (mounted.current) setPublishBusy(false);
    }
  }

  async function saveDisplayOrder() {
    setOrderBusy(true);
    setPublishNotice("");
    try {
      const result = await reorderHealthResource(articleId, version, Number(displayOrder));
      setVersion(result.version);
      setPublishNotice("Display order saved.");
    } catch (reason) {
      setPublishNotice("");
      setPublishErrors([reason.message || "The display order could not be saved."]);
    } finally {
      if (mounted.current) setOrderBusy(false);
    }
  }

  async function runPreview() {
    setPreviewBusy(true);
    setPreviewError("");
    try {
      setPreview(await previewHealthResource(articleId));
    } catch (reason) {
      setPreviewError(reason.message || "The preview could not be opened.");
    } finally {
      if (mounted.current) setPreviewBusy(false);
    }
  }

  if (loading) return <p role="status" className="hr-muted">Loading article…</p>;
  if (loadError) {
    return (
      <div className="hr-alert" role="alert">
        <p>{loadError}</p>
        <button type="button" className="hr-button" onClick={loadArticle}>Try again</button>
      </div>
    );
  }

  const checks = validateFormForDraft(form);
  const saveLabel = isNew ? "Create article" : dirty ? "Save draft" : "Draft saved";

  return (
    <div className="hr-editor">
      <header className="hr-editor__header">
        <button type="button" className="hr-button hr-button--ghost" onClick={onBack}>← Articles</button>
        <div className="hr-editor__title">
          <h2>{isNew ? "New article" : form.title || "Untitled article"}</h2>
          {!isNew ? <span className={`hr-badge hr-badge--${state.tone}`}>{state.label}</span> : null}
          {!isNew && lastSaved ? <span className="hr-muted hr-small">Saved {formatAdminDate(lastSaved)}</span> : null}
          {dirty ? <span className="hr-badge hr-badge--warning" role="status">Unsaved changes</span> : null}
        </div>
      </header>

      {readOnly ? <p className="hr-alert-inline" role="note">Read-only access. You can view and preview this article and its history, but not change it.</p> : null}
      {!isNew ? (
        <div className="hr-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "editor"} className={`hr-tab${tab === "editor" ? " hr-tab--active" : ""}`} onClick={() => setTab("editor")}>Editor</button>
          <button type="button" role="tab" aria-selected={tab === "history"} className={`hr-tab${tab === "history" ? " hr-tab--active" : ""}`} onClick={() => setTab("history")}>History</button>
        </div>
      ) : null}

      {tab === "history" && !isNew ? <RevisionHistory articleId={articleId} /> : (
        <div className="hr-editor__grid">
          <div className="hr-editor__main">
            {backupAvailable && !readOnly ? (
              <div className="hr-alert-inline" role="status">
                <p>{conflict ? "Your unsaved edits are kept on screen. You can load the latest saved version to compare." : "You have unsaved edits from an earlier session of this article."}</p>
                <div className="hr-row">
                  {conflict ? <button type="button" className="hr-button" onClick={loadLatestKeepingEdits}>Load the latest saved version</button> : null}
                  <button type="button" className="hr-button" onClick={restoreBackup}>Restore my edits</button>
                  <button type="button" className="hr-button hr-button--ghost" onClick={discardBackup}>Discard kept edits</button>
                </div>
              </div>
            ) : null}
            {saveError ? <p className="hr-alert" role="alert">{saveError}</p> : null}
            {saveErrors.length ? <ul className="hr-alert hr-alert--list" role="alert">{saveErrors.map((item) => <li key={item}>{item}</li>)}</ul> : null}
            {saveNotice ? <p className="hr-success-inline" role="status">{saveNotice}</p> : null}

            <fieldset className="hr-fieldset" disabled={readOnly || saving}>
              <section className="hr-section" aria-labelledby="hr-type-heading">
                <h3 id="hr-type-heading">Content type</h3>
                {isNew ? (
                  <>
                    <div className="hr-segmented" role="radiogroup" aria-label="Content type">
                      <label className="hr-segmented__option">
                        <input type="radio" name="hr-content-type" value={CONTENT_TYPE.WRITTEN} checked={!isPdfForm(form)} onChange={() => update({ contentType: CONTENT_TYPE.WRITTEN, documentMediaId: null })} />
                        <span>Write Article</span>
                      </label>
                      <label className="hr-segmented__option">
                        <input type="radio" name="hr-content-type" value={CONTENT_TYPE.PDF} checked={isPdfForm(form)} onChange={() => update({ contentType: CONTENT_TYPE.PDF, blocks: [] })} />
                        <span>Publish PDF</span>
                      </label>
                    </div>
                    <p className="hr-field__hint">Choose before the first save. It cannot be changed afterwards.</p>
                  </>
                ) : (
                  <p className="hr-muted">{isPdfForm(form) ? "Publish PDF. The original PDF is published unchanged." : "Write Article. Written in the article editor."} This cannot be changed after the first save.</p>
                )}
              </section>

              <section className="hr-section" aria-labelledby="hr-details">
                <h3 id="hr-details">Article details</h3>
                <label className="hr-field">
                  <span className="hr-field__row"><span className="hr-field__label">Title</span><LengthCounter value={form.title} max={HEALTH_RESOURCE_LIMITS.title} /></span>
                  <input className="hr-input" value={form.title} onChange={(event) => onTitleChange(event.target.value)} maxLength={HEALTH_RESOURCE_LIMITS.title + 40} />
                  {fieldErrors.title ? <span className="hr-field__error" role="alert">{fieldErrors.title}</span> : null}
                </label>
                <label className="hr-field">
                  <span className="hr-field__row"><span className="hr-field__label">Web address (slug)</span></span>
                  <span className="hr-row">
                    <input className="hr-input" value={form.slug} disabled={locked || readOnly} onChange={(event) => { setSlugTouched(true); update({ slug: event.target.value.toLowerCase() }); }} />
                  </span>
                  <span className="hr-field__hint">{locked ? "Locked after first publication so links stay stable." : "Lowercase letters, numbers and hyphens. Generated from the title until you change it."}</span>
                  {fieldErrors.slug ? <span className="hr-field__error" role="alert">{fieldErrors.slug}</span> : null}
                </label>
                <div className="hr-grid-2">
                  <label className="hr-field">
                    <span className="hr-field__row"><span className="hr-field__label">Category</span><LengthCounter value={form.category} max={HEALTH_RESOURCE_LIMITS.category} /></span>
                    <input className="hr-input" value={form.category} onChange={(event) => update({ category: event.target.value })} />
                  </label>
                  <label className="hr-field">
                    <span className="hr-field__label">Author name</span>
                    <input className="hr-input" value={form.authorName} onChange={(event) => update({ authorName: event.target.value })} />
                    {fieldErrors.authorName ? <span className="hr-field__error" role="alert">{fieldErrors.authorName}</span> : null}
                  </label>
                  <label className="hr-field">
                    <span className="hr-field__label">Author credentials</span>
                    <input className="hr-input" value={form.authorCredentials} onChange={(event) => update({ authorCredentials: event.target.value })} />
                  </label>
                  <label className="hr-field">
                    <span className="hr-field__label">Medical reviewer (optional)</span>
                    <input className="hr-input" value={form.medicalReviewerName} onChange={(event) => update({ medicalReviewerName: event.target.value })} />
                  </label>
                  <label className="hr-field">
                    <span className="hr-field__label">Reviewer credentials (optional)</span>
                    <input className="hr-input" value={form.medicalReviewerCredentials} onChange={(event) => update({ medicalReviewerCredentials: event.target.value })} />
                  </label>
                </div>
                <label className="hr-field">
                  <span className="hr-field__row"><span className="hr-field__label">Summary (shown on the article introduction)</span><LengthCounter value={form.introduction} max={HEALTH_RESOURCE_LIMITS.introduction} /></span>
                  <textarea className="hr-input" rows={3} value={form.introduction} onChange={(event) => update({ introduction: event.target.value })} />
                </label>
              </section>

              <section className="hr-section" aria-labelledby="hr-media-heading">
                <h3 id="hr-media-heading">Cover image and video</h3>
                <div className="hr-grid-2">
                  <MediaField label="Cover image" kind="COVER" mediaId={form.coverMediaId} required onUploaded={(id) => update({ coverMediaId: id })} onClear={() => update({ coverMediaId: null })} disabled={readOnly} helpText="JPEG, PNG or WebP, up to 5 MiB." />
                  <label className="hr-field">
                    <span className="hr-field__row"><span className="hr-field__label">Cover image description</span><LengthCounter value={form.coverImageAlt} max={HEALTH_RESOURCE_LIMITS.coverImageAlt} /></span>
                    <input className="hr-input" value={form.coverImageAlt} onChange={(event) => update({ coverImageAlt: event.target.value })} />
                    <span className="hr-field__hint">Describe the image for people using screen readers.</span>
                  </label>
                  <MediaField label="Video" kind="VIDEO" mediaId={form.videoMediaId} onUploaded={(id) => update({ videoMediaId: id })} onClear={() => update({ videoMediaId: null, videoThumbnailMediaId: null })} disabled={readOnly} helpText="MP4, up to 100 MiB." />
                  <MediaField label="Video thumbnail" kind="VIDEO_THUMBNAIL" mediaId={form.videoThumbnailMediaId} onUploaded={(id) => update({ videoThumbnailMediaId: id })} onClear={() => update({ videoThumbnailMediaId: null })} disabled={readOnly} helpText="JPEG, PNG or WebP, up to 2 MiB." />
                </div>
                <p className="hr-field__hint">A video is shown once at the top of the article in the app. It is not a content block.</p>
              </section>

              {isPdfForm(form) ? (
                <section className="hr-section" aria-labelledby="hr-pdf-heading">
                  <h3 id="hr-pdf-heading">Original PDF</h3>
                  <MediaField label="PDF document" kind="DOCUMENT" mediaId={form.documentMediaId} required onUploaded={(id) => update({ documentMediaId: id })} onClear={() => update({ documentMediaId: null })} disabled={readOnly} helpText="PDF, up to 20 MiB. Shown in the app exactly as uploaded. Replacing it on a draft does not change the published version." />
                  <p className="hr-field__hint">The PDF is shown unchanged, with its own formatting, images and diagrams. Text is not extracted or converted.</p>
                </section>
              ) : (
              <section className="hr-section" aria-labelledby="hr-content-heading">
                <h3 id="hr-content-heading">Article content</h3>
                <p className="hr-muted hr-small">Content size: {checks.contentBytes < 1024 ? 'less than 1' : Math.round(checks.contentBytes / 1024)} KB of {HEALTH_RESOURCE_LIMITS.serializedContentBytes / 1024} KB.</p>
                <BlockEditor blocks={form.blocks} onChange={(blocks) => update({ blocks })} disabled={readOnly || saving} blockErrors={checks.blockErrors} />
              </section>
              )}

              <section className="hr-section" aria-labelledby="hr-refs-heading">
                <h3 id="hr-refs-heading">References</h3>
                {form.references.map((reference, index) => (
                  <div className="hr-reference" key={index}>
                    <label className="hr-field">
                      <span className="hr-field__row"><span className="hr-field__label">Reference {index + 1}</span><LengthCounter value={reference.text} max={HEALTH_RESOURCE_LIMITS.referenceText} /></span>
                      <input className="hr-input" value={reference.text} onChange={(event) => update({ references: form.references.map((item, i) => (i === index ? { ...item, text: event.target.value } : item)) })} />
                      {fieldErrors[`reference-${index}-text`] ? <span className="hr-field__error" role="alert">{fieldErrors[`reference-${index}-text`]}</span> : null}
                    </label>
                    <label className="hr-field">
                      <span className="hr-field__label">Web link (https, optional)</span>
                      <input className="hr-input" value={reference.url} onChange={(event) => update({ references: form.references.map((item, i) => (i === index ? { ...item, url: event.target.value } : item)) })} />
                      {fieldErrors[`reference-${index}-url`] ? <span className="hr-field__error" role="alert">{fieldErrors[`reference-${index}-url`]}</span> : null}
                    </label>
                    <button type="button" className="hr-button hr-button--ghost hr-button--small" onClick={() => update({ references: form.references.filter((_, i) => i !== index) })}>Remove reference</button>
                  </div>
                ))}
                <button type="button" className="hr-button hr-button--ghost" disabled={form.references.length >= HEALTH_RESOURCE_LIMITS.references} onClick={() => update({ references: [...form.references, { text: "", url: "" }] })}>Add reference</button>
              </section>
            </fieldset>

            {!readOnly ? (
              <div className="hr-savebar">
                <span className="hr-muted hr-small">{dirty ? "You have unsaved changes." : "All changes are saved."}</span>
                <button type="button" className="hr-button hr-button--primary" disabled={saving || (!dirty && !isNew)} onClick={save}>
                  {saving ? "Saving…" : saveLabel}
                </button>
              </div>
            ) : null}
          </div>

          <aside className="hr-editor__side">
            <PublicationPanel
              capabilities={capabilities}
              status={status}
              isLive={isLive}
              hasUnpublishedChanges={hasUnpublishedChanges}
              hasDraft={hasDraft && !isNew}
              dirty={dirty}
              requirements={requirements}
              busy={publishBusy || orderBusy}
              errors={publishErrors}
              onAction={runPublication}
            />
            {publishNotice ? <p className="hr-success-inline" role="status">{publishNotice}</p> : null}

            {!isNew && capabilities.canDraft && !readOnly ? (
              <section className="hr-panel">
                <h2>Display order</h2>
                <p className="hr-muted hr-small">Lower numbers appear first in the app.</p>
                <div className="hr-row">
                  <input className="hr-input hr-input--compact" type="number" min={0} max={10000} value={displayOrder} onChange={(event) => setDisplayOrder(event.target.value)} aria-label="Display order" />
                  <button type="button" className="hr-button" disabled={orderBusy || version === undefined} onClick={saveDisplayOrder}>{orderBusy ? "Saving…" : "Save order"}</button>
                </div>
              </section>
            ) : null}

            <section className="hr-panel">
              <h2>Preview</h2>
              <p className="hr-muted hr-small">Preview shows the saved draft, or the live version if there is no draft. It never publishes anything.</p>
              <button type="button" className="hr-button" disabled={isNew || previewBusy} onClick={runPreview}>{previewBusy ? "Opening…" : "Open preview"}</button>
              {previewError ? <p className="hr-alert" role="alert">{previewError}</p> : null}
              {preview ? (
                <div className="hr-preview">
                  <p className="hr-alert-inline" role="note">
                    {preview.source === "draft"
                      ? `Previewing the saved draft (version ${preview.version}). ${dirty ? "Your unsaved edits are not shown." : ""}`
                      : preview.source === "published"
                        ? "Previewing the live published version. No draft is waiting."
                        : "Nothing to preview yet."}
                  </p>
                  {preview.article ? <ArticleRenderer article={preview.article} mediaUrls={preview.mediaUrls} label="Article preview" /> : null}
                </div>
              ) : null}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
