import { useEffect, useState } from "react";
import { getHealthResourceRevision, getHealthResourceVersion, listHealthResourceRevisions, listHealthResourceVersions } from "../authentication/authApi";
import ArticleRenderer from "./ArticleRenderer";
import { REVISION_ACTION_LABELS, VERSION_STATE_LABELS, formatAdminDate } from "./healthResourceModel";

// Read-only history. Versions show each stored revision of the article; activity shows administrative events. Opening
// any entry shows the stored content only. There is no restore or edit action here, by design.
const REVISION_PAGE = 20;

export default function RevisionHistory({ articleId }) {
  const [tab, setTab] = useState("versions");
  const [versions, setVersions] = useState(null);
  const [activity, setActivity] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [snapshot, setSnapshot] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const load = tab === "versions"
      ? listHealthResourceVersions(articleId).then((result) => { if (active) setVersions(result.items); })
      : listHealthResourceRevisions(articleId, { page, limit: REVISION_PAGE }).then((result) => { if (active) setActivity(result); });
    load.catch((reason) => { if (active) setError(reason.message || "History could not be loaded."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [articleId, tab, page]);

  async function open(kind, identifier) {
    setSelected({ kind, identifier });
    setSnapshot(null);
    setError("");
    try {
      const result = kind === "version"
        ? await getHealthResourceVersion(articleId, identifier)
        : (await getHealthResourceRevision(articleId, identifier)).snapshot;
      setSnapshot(result);
    } catch (reason) {
      setError(reason.message || "This entry could not be opened.");
    }
  }

  const totalPages = activity ? Math.max(1, Math.ceil(activity.total / REVISION_PAGE)) : 1;

  return (
    <section className="hr-history" aria-labelledby="hr-history-heading">
      <h2 id="hr-history-heading">History</h2>
      <p className="hr-muted hr-small">Stored history is read-only. Entries cannot be changed or restored from this console.</p>
      <div className="hr-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "versions"} className={`hr-tab${tab === "versions" ? " hr-tab--active" : ""}`} onClick={() => { setTab("versions"); setSelected(null); setSnapshot(null); }}>Versions</button>
        <button type="button" role="tab" aria-selected={tab === "activity"} className={`hr-tab${tab === "activity" ? " hr-tab--active" : ""}`} onClick={() => { setTab("activity"); setPage(1); setSelected(null); setSnapshot(null); }}>Activity</button>
      </div>

      {loading ? <p role="status" className="hr-muted">Loading history…</p> : null}
      {error ? <p className="hr-alert" role="alert">{error}</p> : null}

      {tab === "versions" && versions && !loading ? (
        versions.length === 0 ? <p className="hr-empty">No versions are stored yet.</p> : (
          <ol className="hr-timeline">
            {versions.map((version) => (
              <li key={version.versionNumber}>
                <button type="button" className="hr-timeline__item" onClick={() => open("version", version.versionNumber)}>
                  <strong>Version {version.versionNumber}</strong>
                  <span className={`hr-badge hr-badge--${version.state === "PUBLISHED" ? "success" : version.state === "WITHDRAWN" ? "archived" : "neutral"}`}>{VERSION_STATE_LABELS[version.state] || version.state}</span>
                  <small>{version.title}</small>
                  <small>Created {formatAdminDate(version.createdAt)}{version.publishedAt ? ` · Published ${formatAdminDate(version.publishedAt)}` : ""}{version.supersededAt ? ` · Superseded ${formatAdminDate(version.supersededAt)}` : ""}{version.withdrawnAt ? ` · Withdrawn ${formatAdminDate(version.withdrawnAt)}` : ""}</small>
                </button>
              </li>
            ))}
          </ol>
        )
      ) : null}

      {tab === "activity" && activity && !loading ? (
        activity.items.length === 0 ? <p className="hr-empty">No administrative activity is recorded yet.</p> : (
          <>
            <ol className="hr-timeline">
              {activity.items.map((revision) => (
                <li key={revision.id}>
                  <button type="button" className="hr-timeline__item" onClick={() => open("revision", revision.id)}>
                    <strong>{REVISION_ACTION_LABELS[revision.action] || revision.action}</strong>
                    {revision.versionNumber ? <span className="hr-muted">Version {revision.versionNumber}</span> : null}
                    <small>{formatAdminDate(revision.createdAt)}</small>
                    <small className="hr-muted">Administrator {revision.actorAdminId.slice(0, 8)}</small>
                  </button>
                </li>
              ))}
            </ol>
            <nav className="hr-pagination" aria-label="History pages">
              <button type="button" className="hr-button hr-button--ghost" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page} of {totalPages}</span>
              <button type="button" className="hr-button hr-button--ghost" disabled={page >= totalPages || loading} onClick={() => setPage(page + 1)}>Next</button>
            </nav>
          </>
        )
      ) : null}

      {selected && snapshot ? (
        <div className="hr-history__snapshot">
          <p className="hr-alert-inline" role="note">
            Read-only {selected.kind === "version" ? `version ${selected.identifier}` : "snapshot of a recorded change"}. This content cannot be edited here.
          </p>
          <ArticleRenderer article={snapshot} label="Historical content (read only)" dateLabel={null} />
        </div>
      ) : !selected ? (
        <p className="hr-empty hr-history__hint">Select a version or a recorded change to see its stored content here.</p>
      ) : null}
    </section>
  );
}
