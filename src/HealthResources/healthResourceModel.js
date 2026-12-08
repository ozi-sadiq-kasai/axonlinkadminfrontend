// Pure Health Resources model for the Admin console. No React imports. It mirrors the App backend's B2 content schema:
// the mobile renderer supports exactly these block types, so the editor offers exactly these and nothing else.
// Client-side limits give immediate feedback only. The App backend remains the authority for every rule.

export const HEALTH_RESOURCE_LIMITS = Object.freeze({
  title: 140,
  slug: 90,
  category: 60,
  introduction: 600,
  authorName: 120,
  credentials: 160,
  coverImageAlt: 240,
  headingText: 160,
  runText: 1500,
  runsPerBlock: 40,
  listItems: 25,
  statGroupStats: 6,
  statValue: 24,
  statLabel: 80,
  statNote: 200,
  calloutTitle: 120,
  calloutText: 1000,
  imageAlt: 240,
  imageCaption: 240,
  referenceText: 400,
  referenceUrl: 500,
  references: 30,
  blocks: 120,
  serializedContentBytes: 80 * 1024,
});

// Article create and draft-update requests may be up to 128 KiB at the Admin proxy; every other Admin request keeps the
// 100 KiB limit. The editor checks the exact body size first, so an oversized article gets a clear message.
export const ADMIN_REQUEST_LIMIT_BYTES = 128 * 1024;

// Media uploads are enabled per deployment by the build flag. Off by default; set only where the bucket and IAM policy are approved.
// Image content blocks remain unavailable in the editor in every environment.
export const MEDIA_UPLOADS_CONFIGURED = import.meta.env.VITE_HEALTH_RESOURCE_MEDIA_UPLOADS === "true";

export const BLOCK_TYPES = Object.freeze([
  { type: "heading", label: "Heading", hint: "A section title or subheading.", available: true },
  { type: "paragraph", label: "Paragraph", hint: "Body text. Bold and italic can be applied to parts of the text.", available: true },
  { type: "list", label: "List", hint: "Bulleted or numbered points.", available: true },
  { type: "statGroup", label: "Key figures", hint: "Up to six labelled figures, shown as tiles.", available: true },
  { type: "callout", label: "Notice", hint: "A highlighted note, for information or caution.", available: true },
  { type: "image", label: "Image", hint: "A picture in the article, up to 5 MiB. Add a short description for screen readers.", available: MEDIA_UPLOADS_CONFIGURED },
]);

const SUPPORTED_TYPES = new Set(BLOCK_TYPES.map((item) => item.type));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

let idCounter = 0;
export const newBlockId = () => {
  idCounter += 1;
  return `block-${Date.now().toString(36)}-${idCounter}`;
};

export const ROLE_CAPABILITIES = Object.freeze({
  SUPER_ADMIN: { canRead: true, canDraft: true, canPublish: true },
  ADMIN: { canRead: true, canDraft: true, canPublish: false },
  AUDITOR: { canRead: true, canDraft: false, canPublish: false },
  SUPPORT: { canRead: false, canDraft: false, canPublish: false },
});

export function capabilitiesFor(role) {
  return ROLE_CAPABILITIES[role] || ROLE_CAPABILITIES.SUPPORT;
}

export function createBlock(type) {
  const id = newBlockId();
  switch (type) {
    case "heading": return { id, type, level: 2, text: "" };
    case "paragraph": return { id, type, runs: [{ text: "" }] };
    case "list": return { id, type, ordered: false, items: [{ runs: [{ text: "" }] }] };
    case "statGroup": return { id, type, stats: [{ value: "", label: "", note: "" }] };
    case "callout": return { id, type, tone: "info", title: "", text: "" };
    case "image": return { id, type, mediaId: null, alt: "", caption: "" };
    default: throw new Error(`Block type "${type}" is not supported by the editor.`);
  }
}

export const moveItem = (list, index, delta) => {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
};

// Runs: each run is { text, bold?, italic? }. A paragraph or list item can hold several runs with different styles.
const STYLE_OPTIONS = Object.freeze([
  { key: "plain", label: "Normal", bold: false, italic: false },
  { key: "bold", label: "Bold", bold: true, italic: false },
  { key: "italic", label: "Italic", bold: false, italic: true },
  { key: "bolditalic", label: "Bold italic", bold: true, italic: true },
]);
export const RUN_STYLES = STYLE_OPTIONS;
export const styleKeyOf = (run) => (run.bold && run.italic ? "bolditalic" : run.bold ? "bold" : run.italic ? "italic" : "plain");
export const runFromStyle = (text, styleKey) => {
  const style = STYLE_OPTIONS.find((item) => item.key === styleKey) || STYLE_OPTIONS[0];
  return { text, ...(style.bold ? { bold: true } : {}), ...(style.italic ? { italic: true } : {}) };
};
export const runsAreUniform = (runs) => runs.every((run) => styleKeyOf(run) === styleKeyOf(runs[0]));
export const plainTextOfRuns = (runs = []) => runs.map((run) => run.text).join("");

// Runs with no characters are dropped: the App backend rejects empty runs. Whitespace-only runs are kept, because a space
// between a bold and a plain run is meaningful text.
function cleanRuns(runs) {
  return runs
    .filter((run) => typeof run.text === "string" && run.text !== "")
    .map((run) => ({ text: run.text, ...(run.bold ? { bold: true } : {}), ...(run.italic ? { italic: true } : {}) }));
}

// Converts editor blocks to the B2 content shape. Editor-only identifiers never leave the browser.
export function contentFromBlocks(blocks) {
  return {
    schemaVersion: 1,
    blocks: blocks.map((block) => {
      if (block.unsupported) return block.raw;
      switch (block.type) {
        case "heading": return { type: "heading", level: block.level, text: block.text };
        case "paragraph": return { type: "paragraph", runs: cleanRuns(block.runs) };
        case "list": return { type: "list", ordered: Boolean(block.ordered), items: block.items.map((item) => ({ runs: cleanRuns(item.runs) })) };
        case "statGroup": return { type: "statGroup", stats: block.stats.map((stat) => ({ value: stat.value, label: stat.label, ...(stat.note ? { note: stat.note } : {}) })) };
        case "callout": return { type: "callout", tone: block.tone, ...(block.title ? { title: block.title } : {}), text: block.text };
        case "image": return { type: "image", mediaId: block.mediaId, alt: block.alt, ...(block.caption ? { caption: block.caption } : {}) };
        default: return block.raw;
      }
    }),
  };
}

export function blocksFromContent(content) {
  const blocks = Array.isArray(content?.blocks) ? content.blocks : [];
  return blocks.map((block) => {
    const id = newBlockId();
    if (!SUPPORTED_TYPES.has(block.type)) return { id, type: block.type, unsupported: true, raw: block };
    switch (block.type) {
      case "heading": return { id, type: "heading", level: block.level, text: block.text || "" };
      case "paragraph": return { id, type: "paragraph", runs: (block.runs || []).map((run) => ({ ...run })) };
      case "list": return { id, type: "list", ordered: Boolean(block.ordered), items: (block.items || []).map((item) => ({ runs: (item.runs || []).map((run) => ({ ...run })) })) };
      case "statGroup": return { id, type: "statGroup", stats: (block.stats || []).map((stat) => ({ value: stat.value || "", label: stat.label || "", note: stat.note || "" })) };
      case "callout": return { id, type: "callout", tone: block.tone || "info", title: block.title || "", text: block.text || "" };
      case "image": return { id, type: "image", mediaId: block.mediaId || null, alt: block.alt || "", caption: block.caption || "" };
      default: return { id, type: block.type, unsupported: true, raw: block };
    }
  });
}

// Content type is chosen before the first save and fixed afterwards. Written articles use blocks; PDF articles use one PDF.
export const CONTENT_TYPE = Object.freeze({ WRITTEN: "WRITTEN", PDF: "PDF" });

export const emptyForm = () => ({
  contentType: CONTENT_TYPE.WRITTEN,
  documentMediaId: null,
  slug: "",
  title: "",
  category: "",
  introduction: "",
  authorName: "",
  authorCredentials: "",
  medicalReviewerName: "",
  medicalReviewerCredentials: "",
  coverImageAlt: "",
  coverMediaId: null,
  videoMediaId: null,
  videoThumbnailMediaId: null,
  references: [],
  blocks: [],
});

export function formFromRow(row) {
  if (!row) return emptyForm();
  return {
    contentType: row.contentType === CONTENT_TYPE.PDF ? CONTENT_TYPE.PDF : CONTENT_TYPE.WRITTEN,
    documentMediaId: row.documentMediaId ?? null,
    slug: row.slug ?? "",
    title: row.title ?? "",
    category: row.category ?? "",
    introduction: row.introduction ?? "",
    authorName: row.authorName ?? "",
    authorCredentials: row.authorCredentials ?? "",
    medicalReviewerName: row.medicalReviewerName ?? "",
    medicalReviewerCredentials: row.medicalReviewerCredentials ?? "",
    coverImageAlt: row.coverImageAlt ?? "",
    coverMediaId: row.coverMediaId ?? null,
    videoMediaId: row.videoMediaId ?? null,
    videoThumbnailMediaId: row.videoThumbnailMediaId ?? null,
    references: (row.references || []).map((reference) => ({ text: reference.text || "", url: reference.url || "" })),
    blocks: blocksFromContent(row.content),
  };
}

// The editor opens the saved draft when one exists; otherwise it opens the live version as a starting copy.
// Saving from a live copy creates a draft. The live version is never changed by editing.
export function editorSourceOf(article) {
  if (article?.draft) return { source: "draft", row: article.draft };
  if (article?.published) return { source: "published", row: article.published };
  return { source: "none", row: null };
}

const FORM_FIELDS = ["contentType", "documentMediaId", "slug", "title", "category", "introduction", "authorName", "authorCredentials", "medicalReviewerName", "medicalReviewerCredentials", "coverImageAlt", "coverMediaId", "videoMediaId", "videoThumbnailMediaId", "references", "blocks"];

// Stable serialisation for unsaved-change detection. Block identifiers are excluded so re-rendering never looks like a change.
export function serializeForm(form) {
  const comparable = {};
  for (const field of FORM_FIELDS) {
    if (field === "blocks") comparable.blocks = contentFromBlocks(form.blocks);
    else comparable[field] = form[field] ?? null;
  }
  return JSON.stringify(comparable);
}

export const hasUnsavedChanges = (form, baseline) => serializeForm(form) !== baseline;

const optional = (value) => {
  const text = typeof value === "string" ? value.trim() : value;
  return text ? text : null;
};

// Draft save payload. Empty optional values are sent as null; the backend treats missing required values as draft gaps.
export const isPdfForm = (form) => form.contentType === CONTENT_TYPE.PDF;

export function draftPayloadFromForm(form, expectedVersion) {
  const pdf = isPdfForm(form);
  return {
    expectedVersion,
    contentType: form.contentType,
    documentMediaId: pdf ? form.documentMediaId || null : null,
    slug: form.slug.trim(),
    title: form.title.trim(),
    category: optional(form.category),
    introduction: optional(form.introduction),
    authorName: optional(form.authorName),
    authorCredentials: optional(form.authorCredentials),
    medicalReviewerName: optional(form.medicalReviewerName),
    medicalReviewerCredentials: optional(form.medicalReviewerCredentials),
    coverImageAlt: optional(form.coverImageAlt),
    coverMediaId: form.coverMediaId || null,
    videoMediaId: form.videoMediaId || null,
    videoThumbnailMediaId: form.videoThumbnailMediaId || null,
    references: form.references
      .filter((reference) => reference.text.trim() || reference.url.trim())
      .map((reference) => ({ text: reference.text.trim(), ...(reference.url.trim() ? { url: reference.url.trim() } : {}) })),
    content: pdf ? { schemaVersion: 1, blocks: [] } : contentFromBlocks(form.blocks),
  };
}

export function payloadBytes(value) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export function slugFromTitle(title) {
  return String(title || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, HEALTH_RESOURCE_LIMITS.slug)
    .replace(/-+$/g, "");
}

// Client-side field and block checks. Only length and format limits block saving a draft; missing items are reported
// separately, because drafts may be incomplete.
export function validateFormForDraft(form) {
  const fieldErrors = {};
  const limit = (key, value, max) => { if (value.length > max) fieldErrors[key] = `Use ${max} characters or fewer.`; };
  limit("title", form.title, HEALTH_RESOURCE_LIMITS.title);
  limit("category", form.category, HEALTH_RESOURCE_LIMITS.category);
  limit("introduction", form.introduction, HEALTH_RESOURCE_LIMITS.introduction);
  limit("authorName", form.authorName, HEALTH_RESOURCE_LIMITS.authorName);
  limit("authorCredentials", form.authorCredentials, HEALTH_RESOURCE_LIMITS.credentials);
  limit("medicalReviewerName", form.medicalReviewerName, HEALTH_RESOURCE_LIMITS.authorName);
  limit("medicalReviewerCredentials", form.medicalReviewerCredentials, HEALTH_RESOURCE_LIMITS.credentials);
  limit("coverImageAlt", form.coverImageAlt, HEALTH_RESOURCE_LIMITS.coverImageAlt);
  if (form.slug && (!SLUG.test(form.slug) || form.slug.length > HEALTH_RESOURCE_LIMITS.slug)) {
    fieldErrors.slug = "Use lowercase letters, numbers and single hyphens.";
  }
  if (form.references.length > HEALTH_RESOURCE_LIMITS.references) fieldErrors.references = `Use at most ${HEALTH_RESOURCE_LIMITS.references} references.`;
  form.references.forEach((reference, index) => {
    if (reference.text.length > HEALTH_RESOURCE_LIMITS.referenceText) fieldErrors[`reference-${index}-text`] = `Use ${HEALTH_RESOURCE_LIMITS.referenceText} characters or fewer.`;
    if (reference.url.trim()) {
      try {
        const url = new URL(reference.url.trim());
        if (url.protocol !== "https:" || url.username || url.password) fieldErrors[`reference-${index}-url`] = "Use a secure (https) address without a username or password.";
      } catch {
        fieldErrors[`reference-${index}-url`] = "Enter a complete web address starting with https://";
      }
    }
  });

  // A PDF article sends no written blocks, so the block rules do not apply to it.
  const pdf = isPdfForm(form);
  const blockErrors = {};
  if (!pdf && form.blocks.length > HEALTH_RESOURCE_LIMITS.blocks) blockErrors.__article = `Use at most ${HEALTH_RESOURCE_LIMITS.blocks} content blocks.`;
  for (const block of pdf ? [] : form.blocks) {
    const problems = blockProblems(block);
    if (problems.length) blockErrors[block.id] = problems;
  }
  const size = pdf ? 0 : payloadBytes(contentFromBlocks(form.blocks));
  const contentTooLarge = size > HEALTH_RESOURCE_LIMITS.serializedContentBytes;
  const blocking = Object.keys(fieldErrors).length > 0 || Object.keys(blockErrors).length > 0 || contentTooLarge;
  return { fieldErrors, blockErrors, contentBytes: size, contentTooLarge, blocking };
}

// Mirrors the App backend's rules for each block: required text may not be blank, lengths are counted as typed.
function blockProblems(block) {
  const problems = [];
  const check = (value, max, name) => { if (value.length > max) problems.push(`${name} must be ${max} characters or fewer.`); };
  const required = (value, name) => { if (!value.trim()) problems.push(`${name} needs text.`); };
  if (block.unsupported) return problems;
  switch (block.type) {
    case "image":
      if (!block.mediaId) problems.push("Upload a picture for this image block.");
      required(block.alt, "The image description");
      check(block.alt, HEALTH_RESOURCE_LIMITS.imageAlt, "The image description");
      check(block.caption || "", HEALTH_RESOURCE_LIMITS.imageCaption, "The image caption");
      break;
    case "heading":
      required(block.text, "The heading");
      check(block.text, HEALTH_RESOURCE_LIMITS.headingText, "The heading");
      break;
    case "paragraph":
      if (block.runs.length > HEALTH_RESOURCE_LIMITS.runsPerBlock) problems.push("This paragraph has too many formatting segments.");
      if (!block.runs.some((run) => run.text.trim())) problems.push("This paragraph needs text.");
      block.runs.forEach((run) => check(run.text, HEALTH_RESOURCE_LIMITS.runText, "Paragraph text"));
      break;
    case "list":
      if (block.items.length === 0) problems.push("A list needs at least one item.");
      if (block.items.length > HEALTH_RESOURCE_LIMITS.listItems) problems.push(`A list may contain at most ${HEALTH_RESOURCE_LIMITS.listItems} items.`);
      block.items.forEach((item) => {
        if (!item.runs.some((run) => run.text.trim())) problems.push("Every list item needs text.");
        item.runs.forEach((run) => check(run.text, HEALTH_RESOURCE_LIMITS.runText, "List item text"));
      });
      break;
    case "statGroup":
      if (block.stats.length === 0) problems.push("Key figures needs at least one figure.");
      if (block.stats.length > HEALTH_RESOURCE_LIMITS.statGroupStats) problems.push(`A key figures block may contain at most ${HEALTH_RESOURCE_LIMITS.statGroupStats} figures.`);
      block.stats.forEach((stat) => {
        if (!stat.value.trim() || !stat.label.trim()) problems.push("Each figure needs a value and a label.");
        check(stat.value, HEALTH_RESOURCE_LIMITS.statValue, "A figure");
        check(stat.label, HEALTH_RESOURCE_LIMITS.statLabel, "A figure label");
        check(stat.note, HEALTH_RESOURCE_LIMITS.statNote, "A figure note");
      });
      break;
    case "callout":
      required(block.text, "The notice text");
      check(block.title, HEALTH_RESOURCE_LIMITS.calloutTitle, "The notice title");
      check(block.text, HEALTH_RESOURCE_LIMITS.calloutText, "The notice text");
      break;
    default:
      break;
  }
  return problems;
}

// Items required before publication. The backend re-checks all of these and returns its own list; this list only
// helps the editor show what is missing.
export function publicationRequirements(form) {
  const missing = [];
  if (!form.title.trim()) missing.push("Add an article title.");
  if (!form.slug.trim()) missing.push("Add a web address (slug).");
  if (!form.category.trim()) missing.push("Choose a category.");
  if (!form.authorName.trim()) missing.push("Add the author's name.");
  if (!form.coverMediaId) missing.push("Add a cover image.");
  if (form.coverMediaId && !form.coverImageAlt.trim()) missing.push("Describe the cover image for people using screen readers.");
  if (isPdfForm(form)) {
    if (!form.documentMediaId) missing.push("Upload the PDF to publish.");
  } else if (!form.blocks.some((block) => !block.unsupported)) {
    missing.push("Add at least one content block.");
  }
  if (!form.references.some((reference) => reference.text.trim())) missing.push("Add at least one reference.");
  return missing;
}

export function articleStateOf(summary) {
  if (!summary) return { key: "unknown", label: "Unknown", tone: "neutral" };
  if (summary.status === "ARCHIVED") return { key: "archived", label: "Archived", tone: "archived" };
  if (summary.status === "PUBLISHED") {
    return summary.hasUnpublishedChanges
      ? { key: "published-with-changes", label: "Published · changes awaiting publication", tone: "warning" }
      : { key: "published", label: "Published", tone: "success" };
  }
  if (summary.firstPublishedAt) return { key: "unpublished", label: "Unpublished", tone: "neutral" };
  return { key: "draft", label: "Draft", tone: "neutral" };
}

export const REVISION_ACTION_LABELS = Object.freeze({
  CREATED: "Created",
  DRAFT_SAVED: "Draft saved",
  PUBLISHED: "Published",
  UNPUBLISHED: "Unpublished",
  ARCHIVED: "Archived",
  REORDERED: "Display order changed",
});

export const VERSION_STATE_LABELS = Object.freeze({
  DRAFT: "Draft",
  PUBLISHED: "Live",
  SUPERSEDED: "Superseded",
  WITHDRAWN: "Withdrawn",
});

export function formatAdminDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const formatCalendarDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

export const isUuid = (value) => typeof value === "string" && UUID.test(value);

// ── Article banner (preview) ─────────────────────────────────────────────────
// Mirrors the patient app's banner: every value comes from the article, nothing is hard-coded, and missing values are
// omitted. The date is the live publication date only; a draft that is not live shows an explicit unpublished state.
export const UNPUBLISHED_DATE_LABEL = "Not yet published";

const collapseSpaces = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

export function articleBannerContent(article) {
  return {
    category: collapseSpaces(article?.category).toUpperCase(),
    title: collapseSpaces(article?.title),
    author: collapseSpaces(article?.authorName),
  };
}

// Same wording as the patient app ("March 4, 2026"), in UTC so the date does not move with the editor's time zone.
export function formatBannerDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// The preview follows the editor's metadata as it is typed. The body and media still come from the saved draft that
// was last opened, and the date comes only from a live publication, never from a draft.
export function livePreviewArticle(preview, form, article) {
  if (!preview?.article) return null;
  const livePublishedAt = preview.source === "published" ? preview.article.publishedAt : article?.published?.publishedAt;
  return {
    ...preview.article,
    title: form.title,
    category: form.category,
    authorName: form.authorName,
    coverImageAlt: form.coverImageAlt,
    publishedAt: livePublishedAt || null,
  };
}
