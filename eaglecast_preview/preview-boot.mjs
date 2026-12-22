// EAGLECAST Display Settings — preview host (HAND-WRITTEN; not synced).
//
// preview.html is generated from the canonical player shell and loads THIS file
// instead of the player's display.mjs. It sets the preview flag, loads the
// canonical renderer, and renders a slide playlist + draft settings handed to it
// by the editor. It makes NO network request of its own and reads NO credential;
// there is no URL-based session and no URL-supplied API destination.
//
//   * INLINE (framed): the editor posts the payload over postMessage; this host
//     accepts it only from the exact origin and the expected parent frame.
//   * FULL-SCREEN (a top-level tab, opened with `noopener`): the editor passes
//     the payload over a same-origin BroadcastChannel whose id rides in the URL
//     fragment; the fragment is cleared as soon as it is read. The host creates
//     and revokes its OWN object URLs for the slide Blobs it receives, so the
//     snapshot keeps playing after the editor reloads or closes.
//
// The next-bell card is deliberately SAMPLE-ONLY here and clearly labelled; it
// is confined to the preview and is not wired to any live schedule.

window.__EAGLECAST_PREVIEW__ = true;
await import('./display.mjs');

const api = window.__eaglecastPreview;
const SAMPLE_LABEL = 'SAMPLE DATA \u2014 not a live schedule';
const SAMPLE_BELL = {
  current: { period: 'Period 3', detail: 'Ends 10:55' },
  next: { period: 'Period 4', detail: 'Starts 11:00' }
};
const NO_EXPIRY = Number.MAX_SAFE_INTEGER;

function buildModel(settings) {
  const bellEnabled = settings?.nextBell?.enabled === true;
  return {
    label: SAMPLE_LABEL,
    railEnabled: (settings?.clock === true) || bellEnabled,
    current: bellEnabled ? { ...SAMPLE_BELL.current, expiresAtMs: NO_EXPIRY } : null,
    next: bellEnabled ? { ...SAMPLE_BELL.next, expiresAtMs: NO_EXPIRY } : null,
    announcements: (settings?.ticker?.announcements || [])
      .filter((a) => a && typeof a.text === 'string' && a.text.trim() !== '')
      .map((a) => ({
        text: a.text,
        expiresAtMs: Number.isFinite(a.expiresAt) ? a.expiresAt : NO_EXPIRY
      }))
  };
}

function apply(settings) {
  // Screen profile: absent sections render the current, unscaled layout (inert);
  // present sections render the fixed-size TV frame scaled to fit this viewport.
  api.setLayout({ screen: settings?.screen, layout: settings?.layout });
  api.setPresentation({
    caption: settings?.caption !== false,
    clock: settings?.clock === true,
    bell: settings?.nextBell?.enabled === true,
    ticker: settings?.ticker?.enabled === true,
    railEnabled: (settings?.clock === true) || (settings?.nextBell?.enabled === true),
    label: SAMPLE_LABEL,
    model: buildModel(settings)
  });
}

// ---- Snapshot rendering ----------------------------------------------------
// The editor hands over the already-fetched slide Blobs; this document creates
// and revokes its OWN object URLs, so a full-screen snapshot survives the editor
// reloading or closing. No fetch, no credential, no writes.
const objectUrls = [];
function revokeUrls() { while (objectUrls.length) { try { URL.revokeObjectURL(objectUrls.pop()); } catch { /* best effort */ } } }

function hydrate(playlist) {
  revokeUrls();
  const source = playlist && typeof playlist === 'object' ? playlist : {};
  const items = [];
  for (const item of (source.items || [])) {
    if (!item) continue;
    let media = item.media;
    if (typeof media !== 'string') {
      if (media instanceof Blob) {
        try { media = URL.createObjectURL(media); objectUrls.push(media); } catch { continue; }
      } else {
        continue;
      }
    }
    items.push({ id: item.id, title: item.title, seconds: item.seconds, media });
  }
  return items.length
    ? { state: 'playing', revision: Number.isSafeInteger(source.revision) ? source.revision : 1, items }
    : { state: 'welcome', revision: null, items: [] };
}

function applySnapshot(message) {
  if (!message || message.type !== 'eaglecast-preview') return;
  if (message.playlist) api.setPlaylist(hydrate(message.playlist));
  if (message.settings) apply(message.settings);
}

function showWelcome() {
  apply(null);
  api.setPlaylist({ state: 'welcome', revision: null, items: [] });
}

// Read-only "Full screen" button for a top-level (opened-tab) preview.
if (window.parent === window) {
  const button = document.createElement('button');
  button.id = 'ecFullscreen';
  button.type = 'button';
  button.textContent = 'Full screen';
  Object.assign(button.style, { position: 'fixed', right: '12px', bottom: '12px', zIndex: '9', padding: '8px 12px', borderRadius: '8px', border: '1px solid #556', background: 'rgba(8,17,28,.85)', color: '#e9effa', cursor: 'pointer', font: 'inherit' });
  button.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.();
  });
  document.body.appendChild(button);
}

if (window.parent !== window) {
  // INLINE iframe: accept the payload only from the exact origin and the
  // expected parent frame.
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    if (event.source !== window.parent) return;
    applySnapshot(event.data);
  });
  showWelcome();
  try { window.parent.postMessage({ type: 'eaglecast-preview-ready' }, location.origin); } catch { /* no parent yet */ }
} else {
  // FULL-SCREEN tab: the editor passes the snapshot over a same-origin
  // BroadcastChannel keyed by the id in the URL fragment. Read the id, then clear
  // the fragment so it is not left in history.
  const channelId = String(location.hash || '').replace(/^#/, '');
  if (location.hash) { try { history.replaceState(null, '', `${location.pathname}${location.search}`); } catch { /* keep as-is */ } }
  showWelcome();
  // No channel id (an old/legacy link): an inert welcome with no asset fetch.
  if (channelId) {
    let channel = null;
    try { channel = new BroadcastChannel(`eaglecast-preview:${channelId}`); } catch { channel = null; }
    if (channel) {
      channel.addEventListener('message', (event) => {
        const message = event.data;
        if (!message || message.type !== 'eaglecast-preview') return;
        applySnapshot(message);
        try { channel.close(); } catch { /* closed */ }
      });
      try { channel.postMessage({ type: 'eaglecast-preview-ready' }); } catch { /* no receiver */ }
    }
  }
}
