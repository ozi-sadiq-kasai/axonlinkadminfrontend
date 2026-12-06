import { finaliseHealthResourceMedia, requestHealthResourceMediaUpload, verifyHealthResourceMedia } from "../authentication/authApi";

// Client-side pre-checks only: the server re-checks type, size and content, and is authoritative.
const MIB = 1024 * 1024;
export const MEDIA_RULES = Object.freeze({
  COVER: { label: "cover image", types: ["image/jpeg", "image/png", "image/webp"], maxBytes: 5 * MIB },
  ILLUSTRATION: { label: "image", types: ["image/jpeg", "image/png", "image/webp"], maxBytes: 5 * MIB },
  VIDEO: { label: "video", types: ["video/mp4"], maxBytes: 100 * MIB },
  VIDEO_THUMBNAIL: { label: "video thumbnail", types: ["image/jpeg", "image/png", "image/webp"], maxBytes: 2 * MIB },
  // Must match the App backend ceiling (MEDIA_CEILINGS.documentBytes). Storage enforces the same limit in the upload policy.
  DOCUMENT: { label: "PDF document", types: ["application/pdf"], maxBytes: 20 * MIB },
});

export class MediaUploadError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "MediaUploadError";
    this.status = status;
  }
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export function validateMediaFile(kind, file) {
  const rules = MEDIA_RULES[kind];
  if (!rules) throw new MediaUploadError("Unsupported media kind.");
  if (!file) throw new MediaUploadError("Choose a file to upload.");
  if (!rules.types.includes(file.type)) {
    throw new MediaUploadError(`The ${rules.label} must be ${rules.types.map((t) => t.split("/")[1].toUpperCase()).join(", ")}.`);
  }
  if (file.size < 1 || file.size > rules.maxBytes) {
    throw new MediaUploadError(`The ${rules.label} must be no larger than ${rules.maxBytes / MIB} MiB.`);
  }
}

// Sends the browser form to storage with progress. The policy fields must precede the file; storage answers 204 on success.
export function postToStorage({ url, fields, file, onProgress }) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    Object.entries(fields).forEach(([name, value]) => form.append(name, value));
    form.append("file", file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status === 204 || xhr.status === 200 || xhr.status === 201) resolve();
      else reject(new MediaUploadError("The file could not be uploaded. Check the file and try again.", xhr.status));
    };
    xhr.onerror = () => reject(new MediaUploadError("The upload was interrupted. Check your connection and try again."));
    xhr.onabort = () => reject(new MediaUploadError("The upload was cancelled."));
    xhr.send(form);
  });
}

// Retries only conflicts that mean "not yet" (the object is still completing, or another request is finalising).
async function withRetry(operation, { attempts = 8, delayMs = 1500 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (error?.status !== 409 || attempt >= attempts) throw error;
      await wait(delayMs);
    }
  }
}

// Full upload: intent → presigned POST → verify → finalise. Each step is idempotent, so a failed step can be retried
// without creating a duplicate. Returns the media id to store on the article draft.
export async function uploadHealthResourceMedia({ kind, file, onPhase = () => {}, onProgress }) {
  validateMediaFile(kind, file);
  onPhase("requesting");
  const intent = await requestHealthResourceMediaUpload({ kind, contentType: file.type, bytes: file.size });
  if (!intent?.url || !intent?.fields) throw new MediaUploadError("Media storage is not available in this environment.", 503);
  if (new Date(intent.expiresAt).getTime() <= Date.now()) throw new MediaUploadError("The upload window has expired. Start again.", 410);

  onPhase("uploading");
  await postToStorage({ url: intent.url, fields: intent.fields, file, onProgress });

  onPhase("verifying");
  await withRetry(() => verifyHealthResourceMedia(intent.mediaId));

  onPhase("finalising");
  await withRetry(() => finaliseHealthResourceMedia(intent.mediaId));
  onPhase("done");
  return intent.mediaId;
}
