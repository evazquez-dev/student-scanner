// EagleCast widget-preview helpers (local, opt-in).
//
// Dependency-free, DOM-free pure functions shared by the browser display
// (`display.mjs`) and the Node tests. Keeping the decision logic here means the
// widget layer can be unit-tested without a browser and stays independent of the
// slide renderer.
//
// Scope: this module only describes the *sample* widget preview (a local clock,
// a clearly labelled sample period/bell card and an announcement ticker). It
// carries no live schedule data and never talks to the network.

export const WIDGETS_PARAM = 'widgets';
export const WIDGETS_SAMPLE = 'sample';

// Finite freshness limit for the last successful fixture fetch. A stalled or
// failing refresh cannot leave a snapshot on screen indefinitely: once the last
// success is older than this, the fixture-derived regions (rail + ticker) are
// hidden until a fresh fetch succeeds. The clock is local and unaffected.
export const FRESHNESS_MS = 12000;
// How often the fixture is re-fetched. Kept well under FRESHNESS_MS so a healthy
// preview stays fresh; a stalled refresh is what trips the freshness limit.
export const REFRESH_MS = 6000;
// How often expiry (and the local clock) is re-evaluated. Runs independently of
// fetching, so content disappears even while a request is pending.
export const TICK_MS = 1000;

// The widget preview is enabled only by an EXACT opt-in: `?widgets=sample`.
// Fixture presence alone must never enable it, and any other value is refused.
export function isSampleOptIn(search, expected = WIDGETS_SAMPLE) {
  if (typeof search !== 'string') return false;
  let value = null;
  try {
    value = new URLSearchParams(search).get(WIDGETS_PARAM);
  } catch {
    return false;
  }
  return value === expected;
}

// Normalize the raw fixture JSON into a relative-lifetime model, or return null
// for a structurally invalid fixture (which hides every widget region). A valid
// but empty fixture returns a model with no content, so an "empty content" case
// is distinct from an "invalid" one. The fixture carries *relative* lifetimes so
// it stays reusable; they are anchored to absolute expiry by `anchorExpiry`.
export function parseFixture(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const label = typeof raw.label === 'string' ? raw.label : '';

  const railRaw = raw.rail && typeof raw.rail === 'object' && !Array.isArray(raw.rail) ? raw.rail : null;
  const railEnabled = Boolean(railRaw && railRaw.enabled === true);

  const bell = (entry) => {
    if (!railEnabled) return null;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const period = typeof entry.period === 'string' ? entry.period.trim() : '';
    const detail = typeof entry.detail === 'string' ? entry.detail.trim() : '';
    const seconds = entry.expiresInSeconds;
    if (!period) return null;
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    return { period, detail, expiresInSeconds: seconds };
  };

  const tickerRaw = raw.ticker && typeof raw.ticker === 'object' && !Array.isArray(raw.ticker) ? raw.ticker : null;
  const listRaw = tickerRaw && Array.isArray(tickerRaw.announcements) ? tickerRaw.announcements : [];
  const announcements = [];
  for (const entry of listRaw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const text = typeof entry.text === 'string' ? entry.text.trim() : '';
    const seconds = entry.expiresInSeconds;
    if (!text) continue;
    if (!Number.isFinite(seconds) || seconds <= 0) continue;
    announcements.push({ text, expiresInSeconds: seconds });
  }

  return { label, railEnabled, current: bell(railRaw && railRaw.current), next: bell(railRaw && railRaw.next), announcements };
}

// Anchor relative lifetimes to absolute expiry from ONE session start. Because
// the anchor is fixed at session start, re-fetching does NOT renew an expired
// entry.
export function anchorExpiry(relative, anchorMs) {
  const abs = (entry) => (entry
    ? { period: entry.period, detail: entry.detail, expiresAtMs: anchorMs + entry.expiresInSeconds * 1000 }
    : null);
  return {
    label: relative.label || '',
    railEnabled: relative.railEnabled === true,
    anchoredAtMs: anchorMs,
    current: abs(relative.current),
    next: abs(relative.next),
    announcements: (relative.announcements || []).map((a) => ({ text: a.text, expiresAtMs: anchorMs + a.expiresInSeconds * 1000 })),
  };
}

// The unexpired bell entries at `nowMs`. An entry expires at its `expiresAtMs`
// (exclusive), so a boundary tick at exactly `expiresAtMs` is expired.
export function bellState(model, nowMs) {
  if (!model) return { current: null, next: null };
  const pick = (entry) => (entry && nowMs < entry.expiresAtMs ? { period: entry.period, detail: entry.detail } : null);
  return { current: pick(model.current), next: pick(model.next) };
}

// The unexpired announcement texts at `nowMs`.
export function announcementsAt(model, nowMs) {
  if (!model || !Array.isArray(model.announcements)) return [];
  return model.announcements.filter((a) => nowMs < a.expiresAtMs).map((a) => a.text);
}

export function tickerText(list) {
  return (list || []).join('   \u2022   ');
}

// Whether the last successful fetch is still within the freshness limit.
// `age === freshnessMs` is still fresh; a missing/skewed timestamp is not.
export function snapshotFresh(lastSuccessMs, nowMs, freshnessMs = FRESHNESS_MS) {
  if (!Number.isFinite(lastSuccessMs)) return false;
  const age = nowMs - lastSuccessMs;
  return age >= 0 && age <= freshnessMs;
}

// Local 12-hour clock (the device's own time). No network, no schedule data.
export function formatClock(date) {
  const hours24 = date.getHours();
  const meridiem = hours24 < 12 ? 'AM' : 'PM';
  let hours = hours24 % 12;
  if (hours === 0) hours = 12;
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return { time: `${hours}:${minutes}`, meridiem };
}

// ---- Delivered per-display settings → widget presentation (Increment 2) -----
// Pure mapping from a published settings document to the SAME widget model the
// preview API uses, so the Pi renderer and the editor preview share one shape.
// The next-bell card is deliberately SAMPLE-ONLY and stays confined to the editor
// preview: here `bell` is always false and `current`/`next` are null, so a live
// device never shows a sample bell. Announcements carry an absolute `expiresAt`
// (ms); a missing expiry never expires. Expiry is evaluated against the device's
// own clock, so announcements keep expiring while offline.
export function settingsModel(settings) {
  const src = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  const ticker = src.ticker && typeof src.ticker === 'object' && !Array.isArray(src.ticker) ? src.ticker : {};
  const list = Array.isArray(ticker.announcements) ? ticker.announcements : [];
  const announcements = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const text = typeof entry.text === 'string' ? entry.text.trim() : '';
    if (!text) continue;
    const expiresAtMs = Number.isFinite(entry.expiresAt) ? entry.expiresAt : Number.MAX_SAFE_INTEGER;
    announcements.push({ text, expiresAtMs });
  }
  const clock = src.clock === true;
  return { label: '', railEnabled: clock, current: null, next: null, announcements };
}

// The presentation object the shared renderer consumes for a live device.
export function presentationFromSettings(settings) {
  const src = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  const ticker = src.ticker && typeof src.ticker === 'object' && !Array.isArray(src.ticker) ? src.ticker : {};
  return {
    caption: src.caption !== false,
    clock: src.clock === true,
    bell: false,                     // sample-only: never on a live device
    ticker: ticker.enabled === true,
    railEnabled: src.clock === true,
    label: '',
    model: settingsModel(src)
  };
}

