import { useCallback, useEffect, useRef, useState } from "react";
import { listHealthResources } from "../authentication/authApi";
import { articleStateOf, formatAdminDate, formatCalendarDate } from "./healthResourceModel";

export const PAGE_SIZE = 20;

// Status filters use the backend's real statuses. "Draft" includes articles that were unpublished, because the backend
// stores them as drafts; each row still shows the precise state.
export const STATUS_FILTERS = Object.freeze([
  { value: "", label: "All articles" },
  { value: "DRAFT", label: "Drafts and unpublished" },
  { value: "PUBLISHED", label: "Published" },
  { value: "ARCHIVED", label: "Archived" },
]);

function StateBadge({ summary }) {
  const state = articleStateOf(summary);
  return <span className={`hr-badge hr-badge--${state.tone}`}>{state.label}</span>;
}

export default function ArticleList({ capabilities, onOpen, onCreate }) {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef(0);

  const load = useCallback(async (nextStatus, nextPage) => {
    const current = ++request.current;
    setLoading(true);
    setError("");
    try {
      const result = await listHealthResources({ status: nextStatus, page: nextPage, limit: PAGE_SIZE });
      if (request.current === current) setData(result);
    } catch (reason) {
      if (request.current === current) setError(reason.message || "Articles could not be loaded.");
    } finally {
      if (request.current === current) setLoading(false);
    }
  }, []);

  useEffect(() => { load(status, page); }, [load, status, page]);

  const total = data?.total ?? 0;
  const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, total);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section className="hr-list" aria-labelledby="hr-list-heading">
      <div className="hr-toolbar">
        <h2 id="hr-list-heading">Articles {data ? <span className="hr-muted">({total})</span> : null}</h2>
        <label className="hr-field hr-field--inline">
          <span className="hr-field__label">Show</span>
          <select className="hr-input hr-input--compact" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            {STATUS_FILTERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <div className="hr-toolbar__spacer" />
        <button type="button" className="hr-button" onClick={() => load(status, page)} disabled={loading}>Refresh</button>
        {capabilities.canDraft ? <button type="button" className="hr-button hr-button--primary" onClick={onCreate}>New article</button> : null}
      </div>
      {!capabilities.canDraft ? <p className="hr-muted">Read-only access: you can view articles, previews and history.</p> : null}

      {error ? (
        <div className="hr-alert" role="alert">
          <p>{error}</p>
          <button type="button" className="hr-button" onClick={() => load(status, page)}>Try again</button>
        </div>
      ) : null}
      {loading && !data ? <p role="status" className="hr-muted">Loading articles…</p> : null}

      {data && data.items.length === 0 && !loading ? (
        <div className="hr-empty-state">
          <strong>{status ? "No articles match this filter." : "No articles yet."}</strong>
          {capabilities.canDraft && !status ? <p>Create the first article to begin preparing patient education content.</p> : null}
        </div>
      ) : null}

      {data && data.items.length > 0 ? (
        <div className="hr-table-wrap">
          <table className="hr-table">
            <thead>
              <tr>
                <th scope="col">Cover</th>
                <th scope="col">Title</th>
                <th scope="col">Status</th>
                <th scope="col">Last modified</th>
                <th scope="col">First published</th>
                <th scope="col">Order</th>
                <th scope="col"><span className="hr-visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const title = item.draft?.title || item.published?.title || item.slug;
                const cover = item.draft?.coverMediaId || item.published?.coverMediaId;
                return (
                  <tr key={item.id}>
                    <td>
                      <div className="hr-thumb" aria-label={cover ? "Cover image reference set" : "No cover image"}>{cover ? "Image" : "No image"}</div>
                    </td>
                    <td>
                      <strong>{title}</strong>
                      <div className="hr-muted hr-small">{item.slug}</div>
                    </td>
                    <td>
                      <StateBadge summary={{ status: item.status, firstPublishedAt: item.firstPublishedAt, hasUnpublishedChanges: item.hasUnpublishedChanges }} />
                      {item.hasUnpublishedChanges && item.status === "PUBLISHED" ? <div className="hr-small hr-muted">The live version is unchanged.</div> : null}
                    </td>
                    <td>{formatAdminDate(item.updatedAt)}</td>
                    <td>{formatCalendarDate(item.firstPublishedAt)}</td>
                    <td>{item.displayOrder}</td>
                    <td className="hr-table__actions">
                      <button type="button" className="hr-button hr-button--ghost hr-button--small" onClick={() => onOpen(item.id)} aria-label={`${capabilities.canDraft ? "Edit" : "View"} ${title}`}>
                        {capabilities.canDraft ? "Edit" : "View"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {data && total > 0 ? (
        <nav className="hr-pagination" aria-label="Article pages">
          <span className="hr-muted">Showing {first}–{last} of {total}</span>
          <button type="button" className="hr-button hr-button--ghost" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pageCount}</span>
          <button type="button" className="hr-button hr-button--ghost" disabled={page >= pageCount || loading} onClick={() => setPage(page + 1)}>Next</button>
        </nav>
      ) : null}
    </section>
  );
}
