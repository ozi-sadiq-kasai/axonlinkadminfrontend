import { useCallback, useEffect, useState } from "react";
import { setUnsavedChanges } from "../authentication/sessionBus";
import ArticleEditor from "./ArticleEditor";
import ArticleList from "./ArticleList";
import ConfirmDialog from "./ConfirmDialog";
import { MEDIA_UPLOADS_CONFIGURED, capabilitiesFor } from "./healthResourceModel";
import "./healthResources.css";

// Container for the Health Resources section. It owns the view (list, new article, or one article) and blocks any
// navigation that would discard unsaved editor changes.
// embedded: rendered inside the Communication screen, which already provides the page header and sidebar.
export default function HealthResources({ currentAdmin, embedded = false }) {
  const Page = embedded ? "div" : "main";
  const capabilities = capabilitiesFor(currentAdmin?.role);
  const [view, setView] = useState({ mode: "list" });
  const [editorKey, setEditorKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(null);

  // Signing out checks this registry, so unsaved editor changes are never discarded without a warning.
  useEffect(() => { setUnsavedChanges("health-resources", dirty); }, [dirty]);
  useEffect(() => () => setUnsavedChanges("health-resources", false), []);

  const go = useCallback((next) => {
    setEditorKey((key) => key + 1);
    setDirty(false);
    setView(next);
  }, []);

  const requestNavigation = useCallback((next) => {
    if (dirty) setPending(next);
    else go(next);
  }, [dirty, go]);

  const confirmLeave = () => {
    const next = pending;
    setPending(null);
    if (next) go(next);
  };

  if (!capabilities.canRead) {
    return <Page className="hr-page"><p className="hr-alert" role="alert">You do not have access to Health Resources.</p></Page>;
  }

  return (
    <Page className="hr-page">
      <header className="hr-page__header">
        <div>
          {embedded ? null : <h1>Health Resources</h1>}
          <p className="hr-muted">Health resources shown to patients and clinicians in the app. Drafts are not visible until published.</p>
        </div>
      </header>

      {!MEDIA_UPLOADS_CONFIGURED ? (
        <p className="hr-alert-inline" role="note">Cover images, videos and image blocks cannot be uploaded yet. Media storage is set up in a later release step, so those controls are shown disabled.</p>
      ) : null}

      {view.mode === "list" ? (
        <ArticleList
          capabilities={capabilities}
          onOpen={(articleId) => requestNavigation({ mode: "edit", articleId })}
          onCreate={() => requestNavigation({ mode: "new" })}
        />
      ) : (
        <ArticleEditor
          key={`${editorKey}-${view.articleId || "new"}`}
          articleId={view.mode === "edit" ? view.articleId : undefined}
          capabilities={capabilities}
          onDirtyChange={setDirty}
          onCreated={(articleId) => go({ mode: "edit", articleId })}
          onBack={() => requestNavigation({ mode: "list" })}
        />
      )}

      <ConfirmDialog
        open={Boolean(pending)}
        title="Leave without saving?"
        confirmLabel="Discard changes"
        tone="danger"
        onConfirm={confirmLeave}
        onCancel={() => setPending(null)}
      >
        <p>You have unsaved changes to this article. Leaving now discards them. Save the draft first to keep them.</p>
      </ConfirmDialog>
    </Page>
  );
}
