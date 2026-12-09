import { RUN_STYLES, styleKeyOf, articleBannerContent, formatBannerDate, UNPUBLISHED_DATE_LABEL } from "./healthResourceModel";
import axonlinkLogo from "../assets/axonlink-logo-white.png";

// Renders an article the way the patient app presents it. Used for preview and for read-only history.
// Media is shown from mediaUrls, the admin-only read URLs returned with a preview. Where a URL is not available
// (for example in read-only history, or a media item not yet finalised), a labelled placeholder is shown instead.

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

function Block({ block, mediaUrls }) {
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
    const url = block.mediaId ? mediaUrls?.[block.mediaId] : null;
    if (!url) {
      return <div className="hr-render__placeholder">Image{block.alt ? `: ${block.alt}` : ""} is not available to preview.</div>;
    }
    return (
      <figure className="hr-render__figure">
        <img className="hr-render__image" src={url} alt={block.alt || ""} />
        {block.caption ? <figcaption>{block.caption}</figcaption> : null}
      </figure>
    );
  }
  return <div className="hr-render__placeholder">This content block is kept unchanged and is not shown by this preview.</div>;
}

// dateLabel: null hides the date (history snapshots do not record a publication date); undefined shows the article's
// own publication date, or the unpublished state when it has none.
export default function ArticleRenderer({ article, label, mediaUrls = {}, dateLabel }) {
  const blocks = article?.content?.blocks || [];
  const coverUrl = article?.coverMediaId ? mediaUrls[article.coverMediaId] : null;
  const videoUrl = article?.videoMediaId ? mediaUrls[article.videoMediaId] : null;
  const thumbnailUrl = article?.videoThumbnailMediaId ? mediaUrls[article.videoThumbnailMediaId] : null;
  const pdfUrl = article?.documentMediaId ? mediaUrls[article.documentMediaId] : null;
  const banner = articleBannerContent(article);
  const shownDate = dateLabel === undefined ? (formatBannerDate(article?.publishedAt) || UNPUBLISHED_DATE_LABEL) : dateLabel;
  return (
    <article className="hr-render" aria-label={label || "Article preview"}>
      <header className="hr-banner" data-testid="hr-banner">
        <img className="hr-banner__logo" src={axonlinkLogo} alt="Axonlink" />
        {banner.category ? <p className="hr-banner__category" data-testid="hr-banner-category">{banner.category}</p> : null}
        <h2 className="hr-banner__title" data-testid="hr-banner-title">{banner.title || "Untitled article"}</h2>
        {shownDate || banner.author ? (
          <div className="hr-banner__meta">
            {shownDate ? <span className="hr-banner__date" data-testid="hr-banner-date">{shownDate}</span> : null}
            {banner.author ? <span className="hr-banner__author" data-testid="hr-banner-author">{banner.author}</span> : null}
          </div>
        ) : null}
      </header>
      {article?.coverMediaId ? (
        coverUrl ? (
          <img className="hr-render__cover" src={coverUrl} alt={article.coverImageAlt || ""} />
        ) : (
          <div className="hr-render__placeholder hr-render__placeholder--cover">Cover image{article.coverImageAlt ? `: ${article.coverImageAlt}` : ""} is not available to preview.</div>
        )
      ) : (
        <div className="hr-render__placeholder hr-render__placeholder--cover">No cover image selected. Publication requires one.</div>
      )}
      {article?.videoMediaId ? (
        videoUrl ? (
          <video className="hr-render__video" controls preload="metadata" src={videoUrl} poster={thumbnailUrl || undefined} />
        ) : (
          <div className="hr-render__placeholder hr-render__placeholder--video">Video is not available to preview.</div>
        )
      ) : null}
      {article?.introduction ? <p className="hr-render__intro">{article.introduction}</p> : null}
      {article?.contentType === "PDF" ? (
        pdfUrl ? (
          <iframe className="hr-render__pdf" src={pdfUrl} title="Original PDF, as shown in the app" />
        ) : (
          <div className="hr-render__placeholder">The PDF is not available to preview.</div>
        )
      ) : (
        <div className="hr-render__body">
          {blocks.map((block, index) => <Block key={index} block={block} mediaUrls={mediaUrls} />)}
        </div>
      )}
      {article?.references?.length ? (
        <section className="hr-render__references">
          <h3>References</h3>
          <ol>{article.references.map((reference, index) => <li key={index}>{reference.text}{reference.url ? ` (${reference.url})` : ""}</li>)}</ol>
        </section>
      ) : null}
    </article>
  );
}
