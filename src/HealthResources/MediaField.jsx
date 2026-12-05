import { MEDIA_UPLOADS_CONFIGURED } from "./healthResourceModel";

// Media selection for the cover, video and video thumbnail. Uploads are not configured until phase B6, so no upload
// request is made. Existing references remain visible, and a reference can be cleared when the article is editable.
export default function MediaField({ label, mediaId, onClear, disabled = false, required = false, helpText }) {
  return (
    <div className="hr-media">
      <div className="hr-media__header">
        <span className="hr-field__label">{label}{required ? " *" : ""}</span>
      </div>
      <div className="hr-media__state">
        {mediaId ? <span>Image selected</span> : <span className="hr-muted">None selected</span>}
      </div>
      <div className="hr-media__actions">
        {/* Read-only roles cannot prepare media, so they see no upload control. Editors see it disabled until B6. */}
        {disabled ? null : (
          <button type="button" className="hr-button hr-button--ghost" disabled aria-describedby={`${label}-upload-note`}>
            Upload {label.toLowerCase()}
          </button>
        )}
        {mediaId && onClear && !disabled ? (
          <button type="button" className="hr-button hr-button--ghost" onClick={onClear}>Remove</button>
        ) : null}
      </div>
      <p id={`${label}-upload-note`} className="hr-media__note">
        {MEDIA_UPLOADS_CONFIGURED ? helpText : "Media uploads are not configured in this environment yet. Uploads will be enabled after approved media storage is set up."}
      </p>
    </div>
  );
}
