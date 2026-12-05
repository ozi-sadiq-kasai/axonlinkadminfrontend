import { useState } from "react";
import ConfirmDialog from "./ConfirmDialog";

// Publication controls. The buttons reflect the role matrix; the backend enforces it again on every request.
// Each action states its effect before it runs. Nothing is published from preview or from saving a draft.
const ACTIONS = {
  publish: {
    title: "Publish this article?",
    confirm: "Publish to patients",
    body: "Patients will see the saved content in the Axonlink app as soon as this completes. The previously live version is kept in the article history.",
    tone: "primary",
  },
  "publish-update": {
    title: "Publish the updated draft?",
    confirm: "Publish update",
    body: "This replaces the version patients currently see with the saved draft. The current live version is kept in the article history.",
    tone: "primary",
  },
  unpublish: {
    title: "Unpublish this article?",
    confirm: "Unpublish",
    body: "Patients will no longer see this article. Its content is kept in the history and it returns to draft, so it can be edited and published again.",
    tone: "danger",
  },
  archive: {
    title: "Archive this article?",
    confirm: "Archive article",
    body: "Archived articles are hidden from patients and cannot be edited afterwards from this console.",
    tone: "danger",
  },
};

export default function PublicationPanel({ capabilities, status, isLive, hasUnpublishedChanges, hasDraft, dirty, requirements, busy, errors, onAction }) {
  const [pending, setPending] = useState(null);
  const isArchived = status === "ARCHIVED";
  const canPublish = capabilities.canPublish && !isArchived;
  const publishKind = isLive ? "publish-update" : "publish";
  const publishable = canPublish && hasDraft && (!isLive || hasUnpublishedChanges);
  const pendingCopy = pending ? ACTIONS[pending] : null;

  return (
    <section className="hr-panel" aria-labelledby="hr-publication-heading">
      <h2 id="hr-publication-heading">Publication</h2>

      {!capabilities.canPublish && !isArchived ? (
        <p className="hr-muted">Only a super administrator can publish, unpublish or archive articles.</p>
      ) : null}
      {isArchived ? <p className="hr-muted">This article is archived. It is hidden from patients and cannot be edited.</p> : null}

      {capabilities.canPublish && !isArchived && publishable ? (
        <>
          {requirements.length > 0 ? (
            <div className="hr-checklist">
              <strong>Needed before publication</strong>
              <ul>{requirements.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          ) : (
            <p className="hr-success-text">All required items are complete. The server will still check the article when you publish.</p>
          )}
          {dirty ? <p className="hr-alert-inline" role="status">Save your changes before publishing. Publication uses the saved draft.</p> : null}
          <button type="button" className="hr-button hr-button--primary" disabled={busy || dirty || requirements.length > 0} onClick={() => setPending(publishKind)}>
            {isLive ? "Publish updated draft" : "Publish article"}
          </button>
        </>
      ) : null}

      {capabilities.canPublish && !isArchived && isLive && !hasUnpublishedChanges ? (
        <p className="hr-muted">The latest saved content is already live. Edit the article to prepare an update.</p>
      ) : null}

      {errors.length > 0 ? (
        <div className="hr-alert" role="alert">
          <strong>The article cannot be published yet</strong>
          <ul>{errors.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      ) : null}

      {capabilities.canPublish && !isArchived ? (
        <div className="hr-panel__danger">
          {isLive ? <button type="button" className="hr-button hr-button--ghost" disabled={busy} onClick={() => setPending("unpublish")}>Unpublish</button> : null}
          <button type="button" className="hr-button hr-button--ghost" disabled={busy} onClick={() => setPending("archive")}>Archive</button>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(pending)}
        title={pendingCopy?.title || ""}
        confirmLabel={pendingCopy?.confirm || "Confirm"}
        tone={pendingCopy?.tone}
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={() => { const kind = pending; setPending(null); onAction(kind); }}
      >
        <p>{pendingCopy?.body}</p>
      </ConfirmDialog>
    </section>
  );
}
