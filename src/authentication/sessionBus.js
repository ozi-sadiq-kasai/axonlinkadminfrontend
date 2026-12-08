// Coordinates the admin session across browser tabs of the same origin and tracks unsaved editor changes, so that signing
// out can warn before it discards work. Nothing here stores credentials: access tokens stay in memory, and the refresh
// token is an HttpOnly cookie that scripts cannot read.
const CHANNEL_NAME = "axonlink-admin-session";
const CHECK_WINDOW_MS = 400;

let channel = null;
const listeners = new Set();
const unsavedSources = new Set();

function getChannel() {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.addEventListener("message", (event) => {
      listeners.forEach((listener) => listener(event.data));
    });
  }
  return channel;
}

// Tells every other tab that this tab has signed out, so they stop using the session and show the sign-in screen.
export function announceSignOut() {
  getChannel()?.postMessage({ type: "signed-out" });
}

// Subscribes to session messages from other tabs. Returns an unsubscribe function.
export function subscribeSessionMessages(listener) {
  getChannel();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Asks other tabs whether they hold unsaved changes. Resolves with true if any tab answers that it does, after a short
// window. Tabs that do not answer (closed, or not running this console) count as having none.
export function askOtherTabsForUnsavedChanges() {
  const ch = getChannel();
  if (!ch) return Promise.resolve(false);
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve) => {
    let found = false;
    const unsubscribe = subscribeSessionMessages((message) => {
      if (message?.type === "unsaved-status" && message.requestId === requestId && message.hasUnsaved) found = true;
    });
    ch.postMessage({ type: "unsaved-check", requestId });
    setTimeout(() => {
      unsubscribe();
      resolve(found);
    }, CHECK_WINDOW_MS);
  });
}

// Answers another tab's unsaved-changes question. Called from the listener in the app shell.
export function answerUnsavedCheck(requestId) {
  getChannel()?.postMessage({ type: "unsaved-status", requestId, hasUnsaved: hasUnsavedChanges() });
}

// Editors register while they hold changes that a sign-out would discard.
export function setUnsavedChanges(source, hasChanges) {
  if (hasChanges) unsavedSources.add(source);
  else unsavedSources.delete(source);
}

export function hasUnsavedChanges() {
  return unsavedSources.size > 0;
}

// Test helper: clears the registry between tests.
export function resetSessionBusForTests() {
  unsavedSources.clear();
  listeners.clear();
  channel?.close();
  channel = null;
}
