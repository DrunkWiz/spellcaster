// Refuses every network request that isn't to the extension itself.
//
// MediaPipe Tasks contains a usage-metrics sender that POSTs to a Google
// endpoint once a minute. Spellcaster promises "Video never leaves this
// device", and it also sends nothing else. This guard stops those requests in
// the page before they start. The manifest CSP (connect-src 'self') blocks
// them a second time at the browser level.
//
// Import this module first in main.ts, before anything that loads MediaPipe.

let blocked = 0;

function isLocal(input: string | URL): boolean {
  try {
    const u = new URL(String(input), location.href);
    return u.origin === location.origin || u.protocol === 'blob:';
  } catch {
    return false;
  }
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  if (!isLocal(urlOf(input))) {
    blocked++;
    return Promise.reject(new TypeError('Spellcaster blocks all network requests.'));
  }
  return realFetch(input, init);
};

const realOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function open(this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
  if (!isLocal(url)) {
    blocked++;
    throw new TypeError('Spellcaster blocks all network requests.');
  }
  return (realOpen as (...a: unknown[]) => void).call(this, method, url, ...rest);
} as typeof XMLHttpRequest.prototype.open;

if (typeof navigator.sendBeacon === 'function') {
  const realBeacon = navigator.sendBeacon.bind(navigator);
  navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
    if (!isLocal(url)) {
      blocked++;
      return false;
    }
    return realBeacon(url, data);
  };
}

/** How many outgoing requests were refused this session. */
export function blockedRequests(): number {
  return blocked;
}
