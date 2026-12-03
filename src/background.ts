// Spellcaster service worker. The ONLY module that calls chrome.tabs,
// chrome.bookmarks and chrome.sessions. Every close re-reads the tab first and
// refuses pinned, audible, console, and wrong-window tabs.

import {
  CONSOLE_PATH,
  isConsoleRequest,
  JAR_FOLDER_TITLE,
  type ActionResponse,
  type ConsoleRequest,
  type GhostTab,
  type ListTabsResponse,
  type UndoResponse,
} from './shell/messages';

const CONSOLE_URL = chrome.runtime.getURL(CONSOLE_PATH);
const HAS_FAVICON_PERMISSION = (chrome.runtime.getManifest().permissions ?? []).includes('favicon' as never);

const isConsoleUrl = (u: string | undefined): boolean => !!u && u.startsWith(CONSOLE_URL);

function isProtected(tab: chrome.tabs.Tab): boolean {
  return !!tab.pinned || !!tab.audible || isConsoleUrl(tab.url) || isConsoleUrl(tab.pendingUrl);
}

function protectedReason(tab: chrome.tabs.Tab): string {
  if (tab.pinned) return 'That tab is pinned, so it stays.';
  if (tab.audible) return 'That tab is playing sound, so it stays.';
  return 'The console cannot banish itself.';
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---------- Open or focus the console ----------

chrome.action.onClicked.addListener((tab) => {
  void openConsole(tab).catch((e) => console.error('Spellcaster: could not open the console', e));
});

async function openConsole(fromTab: chrome.tabs.Tab): Promise<void> {
  let windowId = fromTab.windowId;
  if (typeof windowId !== 'number' || windowId < 0) windowId = (await chrome.windows.getLastFocused()).id ?? -1;
  if (windowId < 0) return;
  const url = `${CONSOLE_URL}?window=${windowId}`;
  const all = await chrome.tabs.query({});
  const existing = all.find((t) => t.url === url || t.pendingUrl === url);
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ windowId, url, index: (fromTab.index ?? 0) + 1, active: true });
}

// ---------- Tab listing ----------

function faviconFor(tab: chrome.tabs.Tab): string | null {
  const url = tab.url ?? tab.pendingUrl ?? '';
  if (HAS_FAVICON_PERMISSION && /^https?:/.test(url)) {
    return `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(url)}&size=32`;
  }
  // Remote favicons would be network requests; only inline ones are allowed.
  const f = tab.favIconUrl ?? '';
  return f.startsWith('data:image/') ? f : null;
}

async function listTabs(windowId: number): Promise<ListTabsResponse> {
  const tabs = await chrome.tabs.query({ windowId });
  const ghosts: GhostTab[] = tabs
    .filter((t) => t.id !== undefined && !isProtected(t))
    .map((t) => ({
      id: t.id as number,
      title: t.title || t.url || t.pendingUrl || 'Untitled',
      url: t.url || t.pendingUrl || '',
      favIconUrl: faviconFor(t),
      lastAccessed: typeof t.lastAccessed === 'number' ? t.lastAccessed : null,
      index: t.index,
    }));
  return { ok: true, windowId, tabs: ghosts };
}

// ---------- Closing, jarring, restoring ----------

async function checkClosable(windowId: number, tabId: number): Promise<chrome.tabs.Tab> {
  let tab: chrome.tabs.Tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    throw new Error('That tab is already gone.');
  }
  if (tab.windowId !== windowId) throw new Error('That tab moved to another window.');
  if (isProtected(tab)) throw new Error(protectedReason(tab));
  return tab;
}

/** Finds the sessionId Chrome assigned to a tab we just closed. */
async function findSessionId(tab: chrome.tabs.Tab): Promise<string | undefined> {
  const url = tab.url || tab.pendingUrl;
  for (let attempt = 0; attempt < 6; attempt++) {
    const recent = await chrome.sessions.getRecentlyClosed({ maxResults: 25 });
    // Newest first. Session entries don't carry the live windowId (Chrome reports 0), so match on URL.
    const hit = recent.find((s) => s.tab?.url === url);
    if (hit?.tab?.sessionId) return hit.tab.sessionId;
    await sleep(60);
  }
  return undefined;
}

let jarFolderPromise: Promise<string> | null = null;

async function jarFolderId(): Promise<string> {
  const found = await chrome.bookmarks.search({ title: JAR_FOLDER_TITLE });
  const folder = found.find((n) => !n.url);
  if (folder) return folder.id;
  return (await chrome.bookmarks.create({ title: JAR_FOLDER_TITLE })).id;
}

function getJarFolder(): Promise<string> {
  // Serialise lookups so two quick jars can't create two folders.
  const p = (jarFolderPromise ?? Promise.resolve('')).then(
    () => jarFolderId(),
    () => jarFolderId(),
  );
  jarFolderPromise = p;
  return p;
}

async function banish(windowId: number, tabId: number): Promise<ActionResponse> {
  const tab = await checkClosable(windowId, tabId);
  await chrome.tabs.remove(tabId);
  const sessionId = await findSessionId(tab);
  return { ok: true, ...(sessionId ? { sessionId } : {}) };
}

async function jar(windowId: number, tabId: number): Promise<ActionResponse> {
  const first = await checkClosable(windowId, tabId);
  const url = first.url || first.pendingUrl;
  if (!url) throw new Error('That tab has no address to keep.');
  const parentId = await getJarFolder();
  const bookmark = await chrome.bookmarks.create({ parentId, title: first.title || url, url });
  let tab: chrome.tabs.Tab;
  try {
    tab = await checkClosable(windowId, tabId); // Re-check right before closing.
  } catch (e) {
    await chrome.bookmarks.remove(bookmark.id).catch(() => undefined);
    throw e;
  }
  await chrome.tabs.remove(tabId);
  const sessionId = await findSessionId(tab);
  return { ok: true, bookmarkId: bookmark.id, ...(sessionId ? { sessionId } : {}) };
}

async function undo(sessionId: string, bookmarkId: string | undefined, consoleTabId: number | undefined): Promise<UndoResponse> {
  try {
    await chrome.sessions.restore(sessionId);
  } catch {
    throw new Error('Chrome no longer remembers that tab, so it cannot return.');
  }
  if (bookmarkId) await chrome.bookmarks.remove(bookmarkId).catch(() => undefined);
  // Restoring focuses the restored tab; keep the console in front.
  if (consoleTabId !== undefined) await chrome.tabs.update(consoleTabId, { active: true }).catch(() => undefined);
  return { ok: true };
}

async function handle(req: ConsoleRequest, sender: chrome.runtime.MessageSender) {
  switch (req.type) {
    case 'listTabs':
      return listTabs(req.windowId);
    case 'banish':
      return banish(req.windowId, req.tabId);
    case 'jar':
      return jar(req.windowId, req.tabId);
    case 'undo':
      return undo(req.sessionId, req.bookmarkId, sender.tab?.id);
  }
}

chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
  // Only this extension's own console pages may ask for anything.
  if (sender.id !== chrome.runtime.id || !isConsoleUrl(sender.url)) return false;
  if (!isConsoleRequest(msg)) {
    sendResponse({ ok: false, error: 'Unknown request.' });
    return false;
  }
  handle(msg, sender).then(sendResponse, (e: unknown) =>
    sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
  );
  return true;
});

// ---------- Tell consoles when tabs change ----------

let notifyTimer: ReturnType<typeof setTimeout> | undefined;
function notify(): void {
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => {
    chrome.runtime.sendMessage({ type: 'tabsChanged' }).catch(() => undefined);
  }, 150);
}

chrome.tabs.onCreated.addListener(notify);
chrome.tabs.onRemoved.addListener(notify);
chrome.tabs.onMoved.addListener(notify);
chrome.tabs.onAttached.addListener(notify);
chrome.tabs.onDetached.addListener(notify);
chrome.tabs.onReplaced.addListener(notify);
chrome.tabs.onUpdated.addListener((_id, change) => {
  if (
    change.title !== undefined ||
    change.url !== undefined ||
    change.pinned !== undefined ||
    change.audible !== undefined ||
    change.favIconUrl !== undefined ||
    change.status === 'complete'
  ) {
    notify();
  }
});
