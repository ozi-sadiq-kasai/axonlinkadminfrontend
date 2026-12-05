import { useState } from "react";
import MediaField from "./MediaField";
import {
  BLOCK_TYPES, HEALTH_RESOURCE_LIMITS, RUN_STYLES, createBlock, moveItem, plainTextOfRuns, runFromStyle, runsAreUniform, styleKeyOf,
} from "./healthResourceModel";

// Counter that turns amber near the limit and red over it. Limits are informational here; the backend enforces them.
export function LengthCounter({ value = "", max }) {
  const length = String(value).length;
  const state = length > max ? "over" : length > max * 0.9 ? "near" : "ok";
  return <span className={`hr-counter hr-counter--${state}`} aria-live="polite">{length} / {max}</span>;
}

function TextField({ label, value, onChange, max, multiline = false, disabled, error, hint, id }) {
  const Field = multiline ? "textarea" : "input";
  return (
    <label className="hr-field">
      <span className="hr-field__row"><span className="hr-field__label">{label}</span><LengthCounter value={value} max={max} /></span>
      <Field id={id} className="hr-input" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} rows={multiline ? 3 : undefined} />
      {hint ? <span className="hr-field__hint">{hint}</span> : null}
      {error ? <span className="hr-field__error" role="alert">{error}</span> : null}
    </label>
  );
}

// Text with formatting. A uniform style is edited as one text box with a style choice. Mixed formatting is edited as
// separate segments, so existing bold or italic parts are preserved without writing any markup.
export function RunsEditor({ label, runs, onChange, disabled, max = HEALTH_RESOURCE_LIMITS.runText, id }) {
  if (runs.length === 0) runs = [{ text: "" }];
  if (runsAreUniform(runs)) {
    const style = styleKeyOf(runs[0]);
    return (
      <div className="hr-runs">
        <div className="hr-runs__controls">
          <label className="hr-field">
            <span className="hr-field__label">Style</span>
            <select className="hr-input hr-input--compact" value={style} disabled={disabled} onChange={(event) => onChange([runFromStyle(plainTextOfRuns(runs), event.target.value)])}>
              {RUN_STYLES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </label>
        </div>
        <TextField id={id} label={label} value={plainTextOfRuns(runs)} max={max} multiline disabled={disabled} onChange={(text) => onChange([runFromStyle(text, style)])} />
      </div>
    );
  }
  const updateSegment = (index, patch) => onChange(runs.map((run, i) => (i === index ? { ...run, ...patch } : run)));
  return (
    <div className="hr-runs hr-runs--mixed">
      <p className="hr-field__hint">This text has mixed formatting. Edit each part below, or use one style for all of it.</p>
      <button type="button" className="hr-button hr-button--ghost hr-button--small" disabled={disabled} onClick={() => onChange([runFromStyle(plainTextOfRuns(runs), styleKeyOf(runs[0]))])}>
        Use one style for all of this text
      </button>
      {runs.map((run, index) => (
        <div className="hr-segment" key={index}>
          <label className="hr-field">
            <span className="hr-field__label">Part {index + 1}</span>
            <select className="hr-input hr-input--compact" value={styleKeyOf(run)} disabled={disabled} onChange={(event) => updateSegment(index, runFromStyle(run.text, event.target.value))}>
              {RUN_STYLES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </label>
          <TextField label={`Text part ${index + 1}`} value={run.text} max={max} multiline disabled={disabled} onChange={(text) => updateSegment(index, { text })} />
          <button type="button" className="hr-button hr-button--ghost hr-button--small" disabled={disabled || runs.length === 1} onClick={() => onChange(runs.filter((_, i) => i !== index))}>Remove part</button>
        </div>
      ))}
      <button type="button" className="hr-button hr-button--ghost hr-button--small" disabled={disabled || runs.length >= HEALTH_RESOURCE_LIMITS.runsPerBlock} onClick={() => onChange([...runs, { text: "" }])}>Add part</button>
    </div>
  );
}

function BlockBody({ block, onChange, disabled, errors, blockIndex }) {
  const prefix = `block-${blockIndex}`;
  switch (block.type) {
    case "heading":
      return (
        <>
          <label className="hr-field">
            <span className="hr-field__label">Level</span>
            <select className="hr-input hr-input--compact" value={block.level} disabled={disabled} onChange={(event) => onChange({ level: Number(event.target.value) })}>
              <option value={2}>Section heading</option>
              <option value={3}>Subheading</option>
            </select>
          </label>
          <TextField id={`${prefix}-text`} label="Heading text" value={block.text} max={HEALTH_RESOURCE_LIMITS.headingText} disabled={disabled} onChange={(text) => onChange({ text })} />
        </>
      );
    case "paragraph":
      return <RunsEditor id={`${prefix}-text`} label="Paragraph text" runs={block.runs} disabled={disabled} onChange={(runs) => onChange({ runs })} />;
    case "list":
      return (
        <>
          <label className="hr-field hr-field--inline">
            <input type="checkbox" checked={block.ordered} disabled={disabled} onChange={(event) => onChange({ ordered: event.target.checked })} />
            <span>Numbered list</span>
          </label>
          {block.items.map((item, index) => (
            <div className="hr-list-item" key={index}>
              <RunsEditor id={`${prefix}-item-${index}`} label={`Item ${index + 1}`} runs={item.runs} disabled={disabled} onChange={(runs) => onChange({ items: block.items.map((other, i) => (i === index ? { runs } : other)) })} />
              <button type="button" className="hr-button hr-button--ghost hr-button--small" disabled={disabled || block.items.length === 1} onClick={() => onChange({ items: block.items.filter((_, i) => i !== index) })}>Remove item</button>
            </div>
          ))}
          <button type="button" className="hr-button hr-button--ghost hr-button--small" disabled={disabled || block.items.length >= HEALTH_RESOURCE_LIMITS.listItems} onClick={() => onChange({ items: [...block.items, { runs: [{ text: "" }] }] })}>Add item</button>
        </>
      );
    case "statGroup":
      return (
        <>
          {block.stats.map((stat, index) => (
            <fieldset className="hr-stat" key={index}>
              <legend>Figure {index + 1}</legend>
              <TextField id={`${prefix}-stat-${index}-value`} label="Figure" value={stat.value} max={HEALTH_RESOURCE_LIMITS.statValue} disabled={disabled} onChange={(value) => onChange({ stats: block.stats.map((s, i) => (i === index ? { ...s, value } : s)) })} />
              <TextField label="What the figure describes" value={stat.label} max={HEALTH_RESOURCE_LIMITS.statLabel} disabled={disabled} onChange={(label) => onChange({ stats: block.stats.map((s, i) => (i === index ? { ...s, label } : s)) })} />
              <TextField label="Note (optional)" value={stat.note} max={HEALTH_RESOURCE_LIMITS.statNote} disabled={disabled} onChange={(note) => onChange({ stats: block.stats.map((s, i) => (i === index ? { ...s, note } : s)) })} />
              <button type="button" className="hr-button hr-button--ghost hr-button--small" disabled={disabled || block.stats.length === 1} onClick={() => onChange({ stats: block.stats.filter((_, i) => i !== index) })}>Remove figure</button>
            </fieldset>
          ))}
          <button type="button" className="hr-button hr-button--ghost hr-button--small" disabled={disabled || block.stats.length >= HEALTH_RESOURCE_LIMITS.statGroupStats} onClick={() => onChange({ stats: [...block.stats, { value: "", label: "", note: "" }] })}>Add figure</button>
        </>
      );
    case "image":
      return (
        <>
          <MediaField label="Image" kind="ILLUSTRATION" mediaId={block.mediaId} disabled={disabled} onUploaded={(mediaId) => onChange({ mediaId })} onClear={() => onChange({ mediaId: null })} helpText="JPEG, PNG or WebP, up to 5 MiB." />
          <TextField id={`${prefix}-alt`} label="Image description" value={block.alt} max={HEALTH_RESOURCE_LIMITS.imageAlt} disabled={disabled} onChange={(alt) => onChange({ alt })} hint="Describe the picture for people using screen readers." />
          <TextField label="Caption (optional)" value={block.caption} max={HEALTH_RESOURCE_LIMITS.imageCaption} disabled={disabled} onChange={(caption) => onChange({ caption })} />
        </>
      );
    case "callout":
      return (
        <>
          <label className="hr-field">
            <span className="hr-field__label">Type of notice</span>
            <select className="hr-input hr-input--compact" value={block.tone} disabled={disabled} onChange={(event) => onChange({ tone: event.target.value })}>
              <option value="info">Information</option>
              <option value="caution">Caution</option>
            </select>
          </label>
          <TextField label="Notice title (optional)" value={block.title} max={HEALTH_RESOURCE_LIMITS.calloutTitle} disabled={disabled} onChange={(title) => onChange({ title })} />
          <TextField id={`${prefix}-text`} label="Notice text" value={block.text} max={HEALTH_RESOURCE_LIMITS.calloutText} multiline disabled={disabled} onChange={(text) => onChange({ text })} />
        </>
      );
    default:
      return (
        <p className="hr-field__hint">
          This content block was created with an earlier version of the editor (or with media that is not yet configured). It is kept unchanged when the article is saved.
        </p>
      );
  }
  // errors are rendered by the caller
}

export default function BlockEditor({ blocks, onChange, disabled = false, blockErrors = {} }) {
  const [addType, setAddType] = useState("paragraph");
  const update = (id, patch) => onChange(blocks.map((block) => (block.id === id ? { ...block, ...patch } : block)));
  const available = BLOCK_TYPES.filter((item) => item.available);
  const label = (type) => BLOCK_TYPES.find((item) => item.type === type)?.label || "Unsupported block";

  return (
    <section className="hr-blocks" aria-label="Article content">
      {blocks.length === 0 ? <p className="hr-empty">No content yet. Add a heading or paragraph to begin.</p> : null}
      {blocks.map((block, index) => {
        const problems = [...(blockErrors[block.id] || [])];
        return (
          <article className={`hr-block${problems.length ? " hr-block--error" : ""}`} key={block.id} aria-label={`${label(block.type)} ${index + 1}`}>
            <header className="hr-block__header">
              <strong>{index + 1}. {label(block.type)}</strong>
              {!disabled ? (
                <div className="hr-block__controls">
                  <button type="button" className="hr-button hr-button--ghost hr-button--small" aria-label={`Move ${label(block.type)} ${index + 1} up`} disabled={index === 0} onClick={() => onChange(moveItem(blocks, index, -1))}>↑</button>
                  <button type="button" className="hr-button hr-button--ghost hr-button--small" aria-label={`Move ${label(block.type)} ${index + 1} down`} disabled={index === blocks.length - 1} onClick={() => onChange(moveItem(blocks, index, 1))}>↓</button>
                  <button type="button" className="hr-button hr-button--ghost hr-button--small" aria-label={`Remove ${label(block.type)} ${index + 1}`} onClick={() => onChange(blocks.filter((item) => item.id !== block.id))}>Remove</button>
                </div>
              ) : null}
            </header>
            <div className="hr-block__body">
              <BlockBody block={block} blockIndex={index} disabled={disabled} errors={problems} onChange={(patch) => update(block.id, patch)} />
            </div>
            {problems.map((problem) => <p className="hr-field__error" role="alert" key={problem}>{problem}</p>)}
          </article>
        );
      })}
      {!disabled ? (
        <div className="hr-add-block">
          <label className="hr-field">
            <span className="hr-field__label">Add content</span>
            <select className="hr-input hr-input--compact" value={addType} onChange={(event) => setAddType(event.target.value)}>
              {available.map((item) => <option key={item.type} value={item.type}>{item.label}</option>)}
              {BLOCK_TYPES.filter((item) => !item.available).map((item) => <option key={item.type} value={item.type} disabled>{item.label} (not available yet)</option>)}
            </select>
            <span className="hr-field__hint">{BLOCK_TYPES.find((item) => item.type === addType)?.hint}</span>
          </label>
          <button type="button" className="hr-button hr-button--primary" disabled={blocks.length >= HEALTH_RESOURCE_LIMITS.blocks} onClick={() => onChange([...blocks, createBlock(addType)])}>Add to article</button>
        </div>
      ) : null}
    </section>
  );
}
