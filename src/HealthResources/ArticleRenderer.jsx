import { RUN_STYLES, styleKeyOf, formatCalendarDate } from "./healthResourceModel";

// Renders an article the way the patient app presents it. Used for preview and for read-only history. It never
// fetches media: until media storage is configured, artwork and video show labelled placeholders.

function Runs({ runs = [] }) {
  return (
    <p className="hr-render__paragraph">
      {runs.map((run, index) => {
        const key = styleKeyOf(run);
        const style = RUN_STYLES.find((item) => item.key === key);
        if (key === "plain") return <span key={index}>{run.text}</span>;
        return (
          <span key={index} style={{ fontWeight: style.bold ? 700 : 400, fontStyle: style.italic ? "italic" : "normal" }}>{run.text}</span>
        );
      })}
    </p>
  );
}

function Block({ block }) {
  if (block.type === "heading") {
    const Tag = block.level === 3 ? "h4" : "h3";
    return <Tag className="hr-render__heading">{block.text}</Tag>;
  }
  if (block.type === "paragraph") return <Runs runs={block.runs} />;
  if (block.type === "list") {
    const Tag = block.ordered ? "ol" : "ul";
    return (
      <Tag className="hr-render__list">
        {block.items.map((item, index) => <li key={index}>{item.runs.map((run) => run.text).join("")}</li>)}
      </Tag>
    );
  }
  if (block.type === "statGroup") {
    return (
      <div className="hr-render__stats">
        {block.stats.map((stat, index) => (
          <div className="hr-render__stat" key={index}>
            <strong>{stat.value}</strong>
            <span>{stat.label}</span>
            {stat.note ? <small>{stat.note}</small> : null}
          </div>
        ))}
      </div>
    );
  }
  if (block.type === "callout") {
    return (
      <aside className={`hr-render__callout hr-render__callout--${block.tone}`}>
        {block.title ? <strong>{block.title}</strong> : null}
        <p>{block.text}</p>
      </aside>
    );
  }
  if (block.type === "image") {
    return <div className="hr-render__placeholder">Image placeholder{block.alt ? `: ${block.alt}` : ""}. Images appear in the app once media storage is configured.</div>;
  }
  return <div className="hr-render__placeholder">This content block is kept unchanged and is not shown by this preview.</div>;
}

export default function ArticleRenderer({ article, label }) {
  const blocks = article?.content?.blocks || [];
  return (
    <article className="hr-render" aria-label={label || "Article preview"}>
      <p className="hr-render__brand">Axonlink · Health Resources</p>
      <h2 className="hr-render__title">{article?.title || "Untitled article"}</h2>
      <p className="hr-render__meta">
        {article?.publishedAt ? formatCalendarDate(article.publishedAt) : "Not yet published"}
        {article?.authorName ? ` · ${article.authorName}` : ""}
      </p>
      {article?.videoMediaId ? (
        <div className="hr-render__placeholder hr-render__placeholder--video">Video placeholder. Playback appears in the app once media storage is configured.</div>
      ) : null}
      {article?.coverMediaId ? (
        <div className="hr-render__placeholder hr-render__placeholder--cover">Cover image{article.coverImageAlt ? `: ${article.coverImageAlt}` : ""} (not available until media storage is configured)</div>
      ) : (
        <div className="hr-render__placeholder hr-render__placeholder--cover">No cover image selected. Publication requires one.</div>
      )}
      {article?.introduction ? <p className="hr-render__intro">{article.introduction}</p> : null}
      <div className="hr-render__body">
        {blocks.map((block, index) => <Block key={index} block={block} />)}
      </div>
      {article?.references?.length ? (
        <section className="hr-render__references">
          <h3>References</h3>
          <ol>{article.references.map((reference, index) => <li key={index}>{reference.text}{reference.url ? ` (${reference.url})` : ""}</li>)}</ol>
        </section>
      ) : null}
    </article>
  );
}
