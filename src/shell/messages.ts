// Console <-> background protocol. The console never calls chrome.tabs,
// chrome.bookmarks or chrome.sessions; it asks the background through these
// messages. The background validates every request with isConsoleRequest.

export const CONSOLE_PATH = 'console.html';
export const JAR_FOLDER_TITLE = 'Spellcaster Jar';

export interface GhostTab {
  readonly id: number;
  readonly title: string;
  readonly url: string;
  /** A data: or chrome-extension: URL that loads without the network, or null. */
  readonly favIconUrl: string | null;
  readonly lastAccessed: number | null;
  readonly index: number;
}

export type ConsoleRequest =
  | { readonly type: 'listTabs'; readonly windowId: number }
  | { readonly type: 'banish'; readonly windowId: number; readonly tabId: number }
  | { readonly type: 'jar'; readonly windowId: number; readonly tabId: number }
  | { readonly type: 'undo'; readonly sessionId: string; readonly bookmarkId?: string };

export type Failure = { readonly ok: false; readonly error: string };
export type ListTabsResponse = { readonly ok: true; readonly windowId: number; readonly tabs: readonly GhostTab[] } | Failure;
export type ActionResponse =
  | { readonly ok: true; readonly sessionId?: string; readonly bookmarkId?: string }
  | Failure;
export type UndoResponse = { readonly ok: true } | Failure;

export type ResponseFor<R extends ConsoleRequest> = R['type'] extends 'listTabs'
  ? ListTabsResponse
  : R['type'] extends 'undo'
    ? UndoResponse
    : ActionResponse;

export type Broadcast = { readonly type: 'tabsChanged' };

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isShortString = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 256;

export function isConsoleRequest(m: unknown): m is ConsoleRequest {
  if (typeof m !== 'object' || m === null) return false;
  const r = m as Record<string, unknown>;
  switch (r.type) {
    case 'listTabs':
      return isId(r.windowId);
    case 'banish':
    case 'jar':
      return isId(r.windowId) && isId(r.tabId);
    case 'undo':
      return isShortString(r.sessionId) && (r.bookmarkId === undefined || isShortString(r.bookmarkId));
    default:
      return false;
  }
}

export function isBroadcast(m: unknown): m is Broadcast {
  return typeof m === 'object' && m !== null && (m as { type?: unknown }).type === 'tabsChanged';
}

/** Typed request from the console to the background. Never throws. */
export async function send<R extends ConsoleRequest>(req: R): Promise<ResponseFor<R>> {
  try {
    const res = (await chrome.runtime.sendMessage(req)) as ResponseFor<R> | undefined;
    if (!res) return { ok: false, error: 'The background did not answer.' } as ResponseFor<R>;
    return res;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) } as ResponseFor<R>;
  }
}
