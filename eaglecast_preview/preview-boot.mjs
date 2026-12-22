// EAGLECAST Display Settings — preview host (HAND-WRITTEN; not synced).
//
// preview.html is generated from the canonical player shell and loads THIS file
// instead of the player's display.mjs. It sets the preview flag, loads the
// canonical renderer, and renders a playlist + draft settings supplied by the
// parent editor via postMessage. It makes no network request of its own.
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

const STANDALONE = new URL(location.href).searchParams.get('standalone') === '1';

if (STANDALONE) {
  void startStandalone();
} else {
  window.addEventListener('message', (event) => {
    const message = event.data;
    if (!message || message.type !== 'eaglecast-preview') return;
    if (message.playlist) api.setPlaylist(message.playlist);
    if (message.settings) apply(message.settings);
  });

  // Tell the editor the preview is ready for its first render.
  try {
    window.parent?.postMessage({ type: 'eaglecast-preview-ready' }, '*');
  } catch { /* no parent yet; the editor also pushes on load */ }

  apply(null);
  api.setPlaylist({ state: 'welcome', revision: null, items: [] });
}

// Standalone (new-tab) mode: render the payload the editor stored for this tab,
// fetching its own private slide assets with the editor's session. It performs
// no writes, so the saved draft and published settings are untouched. The
// canonical shell already fills the viewport (position: fixed; inset: 0) and
// preserves each slide's aspect ratio (object-fit: contain).
async function startStandalone() {
  const params = new URL(location.href).searchParams;
  const sid = params.get('sid') || '';
  const apiBase = params.get('api') || (document.querySelector('meta[name="api-base"]')?.content || location.origin);
  const base = apiBase.endsWith('/') ? apiBase : `${apiBase}/`;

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

  let payload = null;
  try { payload = JSON.parse(localStorage.getItem('eaglecast_display_preview_v1') || 'null'); } catch { /* none */ }
  const displayKey = payload?.display_key || 'hs-lobby';
  const items = [];
  for (const item of (payload?.playlist?.items || [])) {
    if (!item || !item.file) continue;
    try {
      const response = await fetch(`${base}admin/eaglecast/active_slide_asset/${encodeURIComponent(item.file)}?display_key=${encodeURIComponent(displayKey)}`, {
        headers: sid ? { 'x-admin-session': sid } : {},
        cache: 'no-store'
      });
      if (!response.ok) continue;
      items.push({ id: item.id, title: item.title, seconds: item.seconds, media: URL.createObjectURL(await response.blob()) });
    } catch { /* skip an unavailable asset */ }
  }
  api.setPlaylist(items.length
    ? { state: 'playing', revision: payload?.playlist?.revision ?? 1, items }
    : { state: 'welcome', revision: null, items: [] });
  apply(payload?.settings || null);
}
