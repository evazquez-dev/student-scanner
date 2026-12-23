/* EAGLECAST Display Settings (Increment 1) — super-admin editor.
 *
 * Local rehearsal mode: an explicit local API target and a seeded synthetic
 * super-admin session (?sid=). It loads no Google sign-in and reads no stored
 * (production) session. Production mode uses the shared EagleNEST admin session.
 *
 * Saving writes a DRAFT only — it never publishes and never changes a display.
 * The preview renders with the SAME player renderer (served from
 * ../eaglecast_preview/) using the selected screen's active slide playlist.
 *
 * Loaded as a MODULE so the screen-profile bounds come from the canonical
 * `screen-profile.mjs` — the SAME module the Worker validates with — rather than
 * a second, hand-maintained copy.
 */
import {
  SCREEN_DEFAULTS, LAYOUT_DEFAULTS, LAYOUT_FIELDS,
  SCREEN_WIDTH_RANGE, SCREEN_HEIGHT_RANGE,
  orientationFor, layoutBounds, safeMarginMax, tickerTextMax, clampScreen, clampLayout,
} from '../eaglecast_preview/screen-profile.mjs';

(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const DISPLAY_DEFAULT = 'hs-lobby';
  // The selected display (from ?display= or the selector). The Worker resolves the
  // name and channel server-side; this only chooses which display to edit.
  let DISPLAY = new URLSearchParams(location.search).get('display') || DISPLAY_DEFAULT;
  const API_BASE = (document.querySelector('meta[name="api-base"]')?.content || '').replace(/\/+$/, '') + '/';
  // Cache-busting token shared with the preview host (see tools/eaglecast_preview_assets.cjs).
  const PREVIEW_BUILD = '20261228-preview1';
  const CLIENT_ID = document.querySelector('meta[name="google-client-id"]')?.content || '';
  const LOCAL = document.body?.dataset?.localRehearsal === '1';
  const LOCAL_SID = new URLSearchParams(location.search).get('sid') || '';
  const sid = () => (LOCAL ? LOCAL_SID : (window.EAGLENEST_AUTH?.getSid?.() || ''));
  const url = (path) => new URL(String(path).replace(/^\/+/, ''), API_BASE);
  const msg = (text, kind = '') => { const e = $('ecMessage'); e.className = `ecMessage ${kind}`.trim(); e.textContent = text; };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // The server-owned displays with their CURRENT names. Loaded once; a display may
  // be renamed on the Displays page, and this selector shows the resolved name.
  let displays = [];
  let displaysPromise = null;
  function renderDisplaySelect() {
    const sel = $('ecDisplaySelect');
    if (!sel) return;
    sel.replaceChildren(...displays.map((d) => {
      const option = document.createElement('option');
      option.value = d.display_key;
      option.textContent = `${d.display_name} · ${d.display_key}`;
      return option;
    }));
    if (displays.some((d) => d.display_key === DISPLAY)) sel.value = DISPLAY;
    else if (displays[0]) DISPLAY = displays[0].display_key;
  }
  async function ensureDisplays() {
    if (displays.length) return { name_resolved: true };
    if (!displaysPromise) {
      displaysPromise = api('/admin/eaglecast/displays').then((data) => {
        displays = data.displays || [];
        renderDisplaySelect();
        return data;
      }).catch((error) => { displaysPromise = null; throw error; });
    }
    return displaysPromise;
  }

  function defaultSettings() {
    return { schema: 1, caption: true, clock: false, nextBell: { enabled: false, mode: 'sample' }, ticker: { enabled: false, announcements: [] } };
  }
  // A genuine "no expiry" is null. Coerce carefully: Number(null) is 0, which the
  // Worker rejects as announcement_expiry, so null/''/0/negative must stay null.
  function normalizeExpiry(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
  }
  function normalizeSettings(raw) {
    if (!raw || typeof raw !== 'object') return defaultSettings();
    const out = {
      schema: 1,
      caption: raw.caption !== false,
      clock: raw.clock === true,
      nextBell: { enabled: raw.nextBell?.enabled === true, mode: 'sample' },
      ticker: {
        enabled: raw.ticker?.enabled === true,
        announcements: Array.isArray(raw.ticker?.announcements)
          ? raw.ticker.announcements.map((a, i) => ({
            id: String(a?.id || `a${i}`),
            text: String(a?.text || ''),
            expiresAt: normalizeExpiry(a?.expiresAt)
          }))
          : []
      }
    };
    // Preserve the ABSENCE of the screen/layout sections: an older draft without
    // them must round-trip unchanged. When present they are clamped into range
    // (so a resolution/orientation change can never show an out-of-range value).
    if (raw.screen && typeof raw.screen === 'object' && !Array.isArray(raw.screen)) out.screen = clampScreen(raw.screen);
    if (raw.layout && typeof raw.layout === 'object' && !Array.isArray(raw.layout)) out.layout = clampLayout(raw.layout, out.screen);
    return out;
  }

  let settings = defaultSettings();
  let playlist = { state: 'welcome', revision: null, items: [] };
  // Increment 2B — the last read-only display observation for this screen. It is
  // DISPLAY-ONLY: it never writes to `settings`/`ctl` and never triggers a save.
  let detected = null;
  // Increment 2 — publish state. `savedDraft` is the exact SAVED draft the Publish
  // action sends (revision + digest); `dirty` is true while there are unsaved edits,
  // and publishing is blocked until Save draft succeeds. `published`/`lastReported`
  // are the published settings revision and the revision the device last APPLIED.
  let dirty = false;
  let savedDraft = null;
  let published = null;
  let lastReported = null;
  let activeSlideRevision = null;
  let currentDisplayName = DISPLAY;
  function markDirty() { dirty = true; updateActions(); }
  function updateActions() {
    const publish = $('ecPublish');
    if (!publish) return;
    const ready = Boolean(savedDraft) && !dirty;
    publish.disabled = !ready;
    publish.title = ready
      ? `Publish the saved settings revision ${savedDraft.settings_revision} to this display`
      : savedDraft ? 'Save draft first — publishing requires the exact saved draft.' : 'Save a draft first.';
    const hint = $('edPublishHint');
    if (hint) {
      hint.textContent = dirty
        ? 'Unsaved edits — press Save draft, then Publish settings.'
        : savedDraft
          ? `Ready to publish saved revision ${savedDraft.settings_revision}. Publishing changes the display.`
          : 'Save a draft to enable publishing.';
    }
  }
  // The preview payload carries the already-fetched slide Blobs (structured
  // cloneable) + the current draft settings. The preview host creates and revokes
  // its OWN object URLs, so a full-screen snapshot survives the editor reloading
  // or closing. Every authenticated asset read stays here in the editor.

  async function api(path, method = 'GET', payload) {
    const headers = new Headers();
    if (sid()) headers.set('x-admin-session', sid());
    if (payload !== undefined) headers.set('content-type', 'application/json');
    const res = await fetch(url(path), { method, headers, credentials: 'include', cache: 'no-store', ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}) });
    const next = res.headers.get('x-admin-session'); if (next) window.EAGLENEST_AUTH?.setSid?.(next);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    return data;
  }
  async function apiBlob(path) {
    const headers = new Headers();
    if (sid()) headers.set('x-admin-session', sid());
    const res = await fetch(url(path), { headers, credentials: 'include', cache: 'no-store' });
    if (!res.ok) throw new Error(`asset_http_${res.status}`);
    return res.blob();
  }

  // ---- Preview ------------------------------------------------------------
  function pushPreview() {
    // Restrict to the exact origin, to the expected inline frame.
    const frame = $('edPreviewFrame');
    frame?.contentWindow?.postMessage({ type: 'eaglecast-preview', playlist, settings }, location.origin);
  }

  // ---- Form ---------------------------------------------------------------
  const TOGGLES = [
    { key: 'caption', label: 'Slide caption', note: 'Title bar under each slide (on by default)' },
    { key: 'clock', label: 'Clock', note: 'Local device clock in the right rail' },
    { key: 'nextBell', label: 'Next-bell card (sample)', note: 'Sample-only; no live schedule' },
    { key: 'ticker', label: 'Announcement ticker', note: 'Scrolling announcements along the bottom' }
  ];
  function renderToggles() {
    $('edToggles').replaceChildren(...TOGGLES.map((t) => {
      const row = document.createElement('div'); row.className = 'edToggle';
      const input = document.createElement('input'); input.type = 'checkbox'; input.id = `edToggle-${t.key}`;
      input.checked = (t.key === 'nextBell' ? settings.nextBell.enabled : t.key === 'ticker' ? settings.ticker.enabled : settings[t.key]) === true;
      input.addEventListener('change', () => {
        if (t.key === 'nextBell') settings.nextBell.enabled = input.checked;
        else if (t.key === 'ticker') settings.ticker.enabled = input.checked;
        else settings[t.key] = input.checked;
        markDirty();
        pushPreview();
      });
      const label = document.createElement('label'); label.htmlFor = input.id; label.textContent = t.label;
      const note = document.createElement('span'); note.className = 'ecMuted'; note.textContent = t.note;
      row.append(input, label, note);
      return row;
    }));
  }

  function toLocalInput(ms) {
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms); const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fromLocalInput(value) {
    if (!value) return null;
    const t = Date.parse(value);
    return Number.isFinite(t) ? t : null;
  }
  function renderAnnouncements() {
    const wrap = $('edAnnouncements');
    const list = settings.ticker.announcements;
    if (!list.length) { wrap.innerHTML = '<p class="ecMuted">No announcements.</p>'; return; }
    wrap.replaceChildren(...list.map((a, index) => {
      const card = document.createElement('div'); card.className = 'edAnn';
      const row = document.createElement('div'); row.className = 'edAnnRow';
      const text = document.createElement('input'); text.type = 'text'; text.value = a.text; text.placeholder = 'Announcement text'; text.maxLength = 280;
      text.addEventListener('input', () => { a.text = text.value; markDirty(); pushPreview(); });
      const up = document.createElement('button'); up.type = 'button'; up.textContent = '\u2191'; up.title = 'Move up'; up.disabled = index === 0;
      up.addEventListener('click', () => moveAnn(index, -1));
      const down = document.createElement('button'); down.type = 'button'; down.textContent = '\u2193'; down.title = 'Move down'; down.disabled = index === list.length - 1;
      down.addEventListener('click', () => moveAnn(index, 1));
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Remove';
      remove.addEventListener('click', () => { list.splice(index, 1); renderAnnouncements(); markDirty(); pushPreview(); });
      row.append(text, up, down, remove);

      const row2 = document.createElement('div'); row2.className = 'edAnnRow';
      const expLabel = document.createElement('span'); expLabel.className = 'ecMuted'; expLabel.textContent = 'Expires:';
      const expiry = document.createElement('input'); expiry.type = 'datetime-local'; expiry.value = toLocalInput(a.expiresAt);
      const noExpiry = document.createElement('input'); noExpiry.type = 'checkbox'; noExpiry.id = `edNoExp-${a.id}`; noExpiry.checked = !Number.isFinite(a.expiresAt);
      expiry.disabled = noExpiry.checked;
      expiry.addEventListener('change', () => { a.expiresAt = fromLocalInput(expiry.value); markDirty(); pushPreview(); });
      noExpiry.addEventListener('change', () => {
        if (noExpiry.checked) { a.expiresAt = null; expiry.value = ''; expiry.disabled = true; } else { expiry.disabled = false; }
        markDirty();
        pushPreview();
      });
      const noLabel = document.createElement('label'); noLabel.htmlFor = noExpiry.id; noLabel.textContent = 'No expiry';
      row2.append(expLabel, expiry, noExpiry, noLabel);
      card.append(row, row2);
      return card;
    }));
  }
  function moveAnn(index, delta) {
    const list = settings.ticker.announcements;
    const j = index + delta;
    if (j < 0 || j >= list.length) return;
    [list[index], list[j]] = [list[j], list[index]];
    renderAnnouncements(); markDirty(); pushPreview();
  }
  let annSeq = 0;
  function addAnnouncement() {
    annSeq += 1;
    settings.ticker.announcements.push({ id: `new-${Date.now()}-${annSeq}`, text: '', expiresAt: null });
    renderAnnouncements(); markDirty(); pushPreview();
  }

  // ---- Screen & layout controls -------------------------------------------
  // The control model is always defined (the controls show current values,
  // defaulting to the pre-profile look). `layoutEngaged` stays false until the
  // draft carries a profile OR the operator changes a control: while false the
  // preview and the saved draft OMIT screen/layout, preserving the absence for an
  // older draft. Reset Layout clears the overrides and re-shows the defaults,
  // without touching the widget toggles or announcements.
  let ctl = defaultCtl();
  let layoutEngaged = false;

  function defaultCtl() {
    return {
      width: SCREEN_DEFAULTS.width, height: SCREEN_DEFAULTS.height,
      top: 0, right: 0, bottom: 0, left: 0,
      railWidth: LAYOUT_DEFAULTS.railWidth, clockSize: LAYOUT_DEFAULTS.clockSize,
      bellSize: LAYOUT_DEFAULTS.bellSize, tickerHeight: LAYOUT_DEFAULTS.tickerHeight,
      tickerTextSize: LAYOUT_DEFAULTS.tickerTextSize,
    };
  }
  function ctlFromSettings(model) {
    const out = defaultCtl();
    if (model?.screen) {
      out.width = model.screen.width; out.height = model.screen.height;
      const m = model.screen.safeMargin || {};
      out.top = m.top ?? 0; out.right = m.right ?? 0; out.bottom = m.bottom ?? 0; out.left = m.left ?? 0;
    }
    if (model?.layout) for (const f of LAYOUT_FIELDS) out[f] = model.layout[f] ?? out[f];
    return out;
  }
  // Clamp the whole model into range so a resolution/orientation change visibly
  // moves any out-of-range value in the controls before preview or save.
  function clampCtl() {
    const screen = clampScreen({ width: ctl.width, height: ctl.height, safeMargin: { top: ctl.top, right: ctl.right, bottom: ctl.bottom, left: ctl.left } });
    ctl.width = screen.width; ctl.height = screen.height;
    ctl.top = screen.safeMargin.top; ctl.right = screen.safeMargin.right; ctl.bottom = screen.safeMargin.bottom; ctl.left = screen.safeMargin.left;
    const layout = clampLayout(
      { railWidth: ctl.railWidth, clockSize: ctl.clockSize, bellSize: ctl.bellSize, tickerHeight: ctl.tickerHeight, tickerTextSize: ctl.tickerTextSize },
      { width: ctl.width, height: ctl.height });
    for (const f of LAYOUT_FIELDS) ctl[f] = layout[f];
  }
  function applyCtlToSettings() {
    if (!layoutEngaged) { delete settings.screen; delete settings.layout; return; }
    settings.screen = {
      width: ctl.width, height: ctl.height, orientation: orientationFor(ctl.width, ctl.height),
      safeMargin: { top: ctl.top, right: ctl.right, bottom: ctl.bottom, left: ctl.left },
    };
    settings.layout = { railWidth: ctl.railWidth, clockSize: ctl.clockSize, bellSize: ctl.bellSize, tickerHeight: ctl.tickerHeight, tickerTextSize: ctl.tickerTextSize };
  }
  function updatePreviewFrame() {
    const frame = $('edPreviewFrame');
    if (frame) frame.style.aspectRatio = layoutEngaged ? `${ctl.width} / ${ctl.height}` : '';
  }
  function renderLayoutState() {
    const el = $('edLayoutState');
    if (el) {
      el.className = `ecMuted${layoutEngaged ? ' edLayoutOn' : ''}`;
      el.textContent = layoutEngaged
        ? `Custom profile active \u2014 ${ctl.width} \u00d7 ${ctl.height} (${orientationFor(ctl.width, ctl.height)}). Saved with the draft.`
        : 'Default layout (no overrides saved). Adjust a control to apply a per-screen profile.';
    }
  }

  const LAYOUT_LABELS = {
    railWidth: 'Right-rail width',
    clockSize: 'Clock text size',
    bellSize: 'Next-bell text size',
    tickerHeight: 'Ticker height',
    tickerTextSize: 'Ticker text size',
  };
  const layoutInputs = {};

  function makeNumber(key, min, max) {
    const input = document.createElement('input');
    input.type = 'number'; input.id = `edLay-${key}`;
    input.min = String(min); input.max = String(max); input.step = '1';
    input.addEventListener('input', () => editCtl(key, Number(input.value)));
    input.addEventListener('blur', () => { if (layoutEngaged) commit(); });
    layoutInputs[key] = input;
    return input;
  }
  function makeRange(key) {
    const input = document.createElement('input');
    input.type = 'range'; input.id = `edLay-${key}`; input.step = '1';
    input.addEventListener('input', () => editCtl(key, Number(input.value)));
    layoutInputs[key] = input;
    return input;
  }
  function fieldRow(text, key, min, max) {
    const row = document.createElement('div'); row.className = 'edLayoutRow';
    const label = document.createElement('label'); label.textContent = text; label.htmlFor = `edLay-${key}`;
    row.append(label, makeNumber(key, min, max));
    return row;
  }
  function sliderRow(field) {
    const row = document.createElement('div'); row.className = 'edLayoutRow edSlider';
    const label = document.createElement('label'); label.htmlFor = `edLay-${field}`;
    const value = document.createElement('span'); value.className = 'edSliderValue';
    row.append(label, makeRange(field), value);
    return row;
  }
  function renderLayout() {
    const host = $('edLayout');
    if (!host) return;
    host.replaceChildren();

    // Increment 2B — the detected-display readout + "Use detected size" action,
    // shown beside the manual screen dimensions below.
    host.append(buildDetectedPanel().wrap);

    const size = document.createElement('div'); size.className = 'edLayoutGrid';
    size.append(
      fieldRow('Screen width (px)', 'width', SCREEN_WIDTH_RANGE.min, SCREEN_WIDTH_RANGE.max),
      fieldRow('Screen height (px)', 'height', SCREEN_HEIGHT_RANGE.min, SCREEN_HEIGHT_RANGE.max),
    );
    const orRow = document.createElement('div'); orRow.className = 'edLayoutRow';
    const orLabel = document.createElement('label'); orLabel.textContent = 'Orientation'; orLabel.htmlFor = 'edLay-orientation';
    const orSelect = document.createElement('select'); orSelect.id = 'edLay-orientation';
    for (const o of ['landscape', 'portrait']) { const opt = document.createElement('option'); opt.value = o; opt.textContent = o; orSelect.append(opt); }
    orSelect.addEventListener('change', () => setOrientation(orSelect.value));
    layoutInputs.orientation = orSelect;
    orRow.append(orLabel, orSelect);
    size.append(orRow);
    host.append(size);

    const margins = document.createElement('div'); margins.className = 'edLayoutGrid';
    for (const side of ['top', 'right', 'bottom', 'left']) margins.append(fieldRow(`Safe margin ${side} (px)`, side, 0, 0));
    host.append(margins);

    for (const field of LAYOUT_FIELDS) host.append(sliderRow(field));
    syncLayoutControls();
  }

  function syncLayoutControls() {
    const setValue = (input, v) => { if (input && document.activeElement !== input) input.value = String(v); };
    if (layoutInputs.width) { layoutInputs.width.min = String(SCREEN_WIDTH_RANGE.min); layoutInputs.width.max = String(SCREEN_WIDTH_RANGE.max); setValue(layoutInputs.width, ctl.width); }
    if (layoutInputs.height) { layoutInputs.height.min = String(SCREEN_HEIGHT_RANGE.min); layoutInputs.height.max = String(SCREEN_HEIGHT_RANGE.max); setValue(layoutInputs.height, ctl.height); }
    if (layoutInputs.orientation) layoutInputs.orientation.value = orientationFor(ctl.width, ctl.height);
    const mMax = safeMarginMax(ctl.width, ctl.height);
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const input = layoutInputs[side];
      if (input) { input.max = String(mMax); setValue(input, ctl[side]); }
    }
    const bounds = layoutBounds({ width: ctl.width, height: ctl.height });
    const tMax = Math.max(bounds.tickerTextSize.min, Math.min(bounds.tickerTextSize.max, tickerTextMax(ctl.tickerHeight)));
    for (const field of LAYOUT_FIELDS) {
      const input = layoutInputs[field];
      if (!input) continue;
      input.min = String(bounds[field].min);
      input.max = String(field === 'tickerTextSize' ? tMax : bounds[field].max);
      setValue(input, ctl[field]);
      const row = input.closest('.edLayoutRow');
      const label = row?.querySelector('label');
      const value = row?.querySelector('.edSliderValue');
      if (label) label.textContent = LAYOUT_LABELS[field];
      if (value) value.textContent = `${ctl[field]} px`;
    }
  }

  // ---- Detected display (Increment 2B) ------------------------------------
  // Read-only geometry reported through the check-in. This block only DESCRIBES
  // a reading and offers an explicit "Use detected size" action; it never edits
  // the draft on its own and never publishes.
  function sizeInRange(size) {
    return !!size
      && size.width >= SCREEN_WIDTH_RANGE.min && size.width <= SCREEN_WIDTH_RANGE.max
      && size.height >= SCREEN_HEIGHT_RANGE.min && size.height <= SCREEN_HEIGHT_RANGE.max;
  }
  function describeAge(ms) {
    if (!Number.isFinite(ms)) return 'unknown';
    const delta = Date.now() - ms;
    if (delta < 0) return 'just now';
    const s = Math.round(delta / 1000);
    if (s < 60) return `${s} s ago`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h} h ago`;
    return new Date(ms).toLocaleString();
  }
  // Whether the reading can drive the "Use detected size" action: it must be a
  // FRESH, unambiguous, active reading with a supported effective frame.
  function detectedState() {
    const d = detected;
    if (!d || !d.report) {
      return { present: false, usable: false, kind: 'muted', label: 'no reading', reason: 'no reading yet' };
    }
    const r = d.report;
    const label = r.status === 'ok' ? (d.stale ? 'stale' : 'fresh')
      : r.status === 'advertised_only' ? 'advertised only'
        : r.status === 'ambiguous' ? 'ambiguous' : 'unavailable';
    const kind = r.status === 'ok' ? (d.stale ? 'warn' : 'good') : r.status === 'ambiguous' ? 'warn' : 'muted';
    let usable = false;
    let reason = '';
    if (r.status === 'advertised_only') reason = 'the active mode was not confirmed (advertised-only reading)';
    else if (r.status === 'ambiguous') reason = 'more than one output is active';
    else if (r.status !== 'ok') reason = 'the display is unavailable';
    else if (d.stale) reason = 'the reading is stale';
    else if (!r.effective) reason = 'no effective frame is available';
    else if (!sizeInRange(r.effective)) reason = 'the detected size is outside the supported range';
    else usable = true;
    return { present: true, usable, reason, kind, label, report: r, stale: d.stale === true };
  }
  function detectedLines(d, r) {
    const lines = [];
    if (r.status === 'ok' && r.active) {
      const hz = Number.isFinite(r.active.refresh_hz) ? ` @ ${r.active.refresh_hz} Hz` : '';
      lines.push(`Active output${r.output ? ` (${r.output})` : ''}: ${r.active.width} × ${r.active.height}${hz} — ${r.orientation || ''} — ${r.aspect || ''}`);
    } else if (r.status === 'ambiguous') {
      const list = (r.outputs || []).filter((o) => o.enabled).map((o) => `${o.output || 'output'} ${o.width}×${o.height}`).join(', ');
      lines.push(`Multiple outputs are active: ${list || 'see device'}. Resolve to a single output to use detection.`);
    } else if (r.status === 'advertised_only') {
      lines.push("The kiosk has not reported an active mode; showing the TV's advertised modes only.");
    } else {
      lines.push('The display is unavailable (disconnected, or the kiosk probe did not run).');
    }
    if (r.status === 'ok' && r.effective) {
      const est = r.effective_estimated ? ' — estimate' : '';
      lines.push(`Kiosk frame: ${r.effective.width} × ${r.effective.height}${est} (rotation ${r.active.transform}, scale ${r.active.scale}×)`);
    }
    if (r.preferred) {
      const hz = Number.isFinite(r.preferred.refresh_hz) ? ` @ ${r.preferred.refresh_hz} Hz` : '';
      lines.push(`TV preferred mode (source-identified): ${r.preferred.width} × ${r.preferred.height}${hz}`);
    } else {
      lines.push('TV preferred mode: not identified by the source');
    }
    if (Array.isArray(r.advertised) && r.advertised.length) {
      const sample = r.advertised.slice(0, 6).map((m) => `${m.width}×${m.height}`).join(', ');
      lines.push(`Advertised modes: ${sample}${r.advertised.length > 6 ? ' …' : ''}`);
    }
    if (r.panel) lines.push(`Panel size (optional): ~${r.panel.width_mm} × ${r.panel.height_mm} mm`);
    lines.push(`Observed: ${describeAge(d.observed_at_ms)}${d.stale ? ' (stale)' : ''}`);
    if (r.status !== 'ok' && d.last_good) {
      const size = d.last_good.effective || d.last_good.active;
      if (size) lines.push(`Last known good reading: ${size.width} × ${size.height} (${describeAge(d.last_good_at_ms)})`);
    }
    return lines;
  }
  function buildDetectedPanel() {
    const info = detectedState();
    const wrap = document.createElement('div'); wrap.className = 'edDetected'; wrap.id = 'edDetected';
    const head = document.createElement('div'); head.className = 'edDetectedHead';
    const title = document.createElement('strong'); title.textContent = 'Detected display';
    const badge = document.createElement('span'); badge.className = `edBadge ${info.kind}`; badge.textContent = info.label;
    // Read-only Screen Test page, served from the SAME delivered copy the player
    // serves (`screen-test.html`). Opens in a new tab; it performs no writes.
    const screenTest = document.createElement('a');
    screenTest.id = 'edScreenTest';
    screenTest.className = 'edScreenTest';
    screenTest.href = new URL('../eaglecast_preview/screen-test.html', location.href).href;
    screenTest.target = '_blank';
    screenTest.rel = 'noopener';
    screenTest.textContent = 'Open Screen Test \u2197';
    head.append(title, badge, screenTest); wrap.append(head);

    if (!info.present) {
      const p = document.createElement('p'); p.className = 'ecMuted';
      p.textContent = 'No display reading has been reported yet. A reading appears after the kiosk session runs and the player checks in.';
      wrap.append(p);
      return { wrap, info };
    }
    for (const text of detectedLines(detected, info.report)) {
      const p = document.createElement('p'); p.className = 'edDetectedLine'; p.textContent = text; wrap.append(p);
    }
    const row = document.createElement('div'); row.className = 'ecActions';
    const button = document.createElement('button'); button.type = 'button'; button.id = 'edUseDetected'; button.className = 'ecButton';
    button.textContent = 'Use detected size';
    button.disabled = !info.usable;
    button.title = info.usable
      ? `Apply ${info.report.effective.width} × ${info.report.effective.height} to the draft`
      : `Unavailable — ${info.reason}`;
    button.addEventListener('click', useDetectedSize);
    row.append(button); wrap.append(row);
    if (!info.usable) {
      const why = document.createElement('p'); why.className = 'ecMuted edDetectedWhy';
      why.textContent = `"Use detected size" is disabled — ${info.reason}. Manual entry below still works.`;
      wrap.append(why);
    }
    const note = document.createElement('p'); note.id = 'edDetectedNote'; note.className = 'edNote';
    wrap.append(note);
    return { wrap, info };
  }
  // Apply the detected effective frame to the DRAFT (in memory) and the inline
  // preview. Safe margins and layout values are clamped into the new frame (so
  // anything that no longer fits is visibly adjusted). Widget toggles and
  // announcements are untouched. Nothing is saved or published here.
  function useDetectedSize() {
    const info = detectedState();
    if (!info.usable) return;
    const before = { ...ctl };
    ctl.width = info.report.effective.width;
    ctl.height = info.report.effective.height;
    layoutEngaged = true;
    commit();
    renderDetectedNote(info, before);
  }
  function renderDetectedNote(info, before) {
    const note = $('edDetectedNote');
    if (!note) return;
    const changes = [];
    if (before.width !== ctl.width || before.height !== ctl.height) changes.push(`screen ${before.width}×${before.height} → ${ctl.width}×${ctl.height}`);
    if (before.top !== ctl.top || before.right !== ctl.right || before.bottom !== ctl.bottom || before.left !== ctl.left) {
      changes.push(`safe margins ${before.top}/${before.right}/${before.bottom}/${before.left} → ${ctl.top}/${ctl.right}/${ctl.bottom}/${ctl.left}`);
    }
    for (const field of LAYOUT_FIELDS) if (before[field] !== ctl[field]) changes.push(`${LAYOUT_LABELS[field]} ${before[field]} → ${ctl[field]}`);
    const parts = [`Applied detected size ${ctl.width} × ${ctl.height} to the draft (unsaved).`];
    parts.push('Widget toggles and announcements are unchanged.');
    parts.push(changes.length ? `Adjusted to fit: ${changes.join('; ')}.` : 'No other values needed adjustment.');
    parts.push('Press Save draft to keep this profile.');
    note.className = 'edNote edDetectedApplied';
    note.textContent = parts.join(' ');
  }
  function commit() {
    clampCtl();
    syncLayoutControls();
    applyCtlToSettings();
    updatePreviewFrame();
    markDirty();
    pushPreview();
    renderLayoutState();
  }
  function editCtl(key, value) {
    if (key === 'orientation') { setOrientation(value); return; }
    if (!Number.isFinite(value)) return;
    layoutEngaged = true;
    ctl[key] = value;
    commit();
  }
  function setOrientation(value) {
    const want = value === 'portrait' ? 'portrait' : 'landscape';
    if (want !== orientationFor(ctl.width, ctl.height)) { const t = ctl.width; ctl.width = ctl.height; ctl.height = t; }
    layoutEngaged = true;
    commit();
  }
  function resetLayout() {
    layoutEngaged = false;
    ctl = defaultCtl();
    commit();
  }

  function renderState(data) {
    if (data) {
      savedDraft = data.draft ? { settings_revision: data.draft.settings_revision, settings_sha256: data.draft.settings_sha256 } : null;
      published = data.published || null;
      lastReported = data.last_reported || null;
      activeSlideRevision = data.playlist?.revision ?? null;
    }
    const draft = data?.draft;
    const slideCount = data?.playlist?.items?.length ?? 0;
    $('ecState').innerHTML = `
      <h2>Saved state</h2>
      <p class="ecMuted">Draft = what you saved on this page. <strong>Publish settings</strong> sends the exact saved draft to this display; the device applies it and reports back which revision it applied.</p>
      <p><strong>Draft:</strong> ${savedDraft ? `revision ${savedDraft.settings_revision} (saved ${draft?.created_at || '\u2014'})` : 'none yet \u2014 saving creates revision 1'}</p>
      <p><strong>Published settings:</strong> ${published ? `revision ${published.settings_revision} (published ${published.published_at || '\u2014'})` : '\u2014 none yet'}</p>
      <p><strong>Last applied by the screen:</strong> ${lastReported ? `revision ${lastReported.settings_revision} (${lastReported.at || '\u2014'})` : '\u2014 none reported yet'}</p>
      <p><strong>Active slide revision (previewed):</strong> ${activeSlideRevision ?? '\u2014'} (${slideCount} slide(s))</p>`;
    updateActions();
  }

  // Load the active slide playlist as blob URLs. If the active revision changes
  // WHILE loading, reload rather than mixing slides from different revisions.
  async function loadPlaylist(data, attempt = 0) {
    const target = data.playlist;
    if (!target || !target.revision) {
      playlist = { state: 'welcome', revision: null, items: [] };
      $('edPreviewMeta').textContent = 'No published slide revision yet \u2014 the preview shows the neutral welcome.';
      pushPreview();
      return;
    }
    const items = [];
    for (const item of target.items) {
      // Authenticated asset read stays in the editor; the preview receives the
      // Blob itself (structured clone) and creates its own object URL.
      const blob = await apiBlob(`/admin/eaglecast/active_slide_asset/${encodeURIComponent(item.file)}?display_key=${encodeURIComponent(DISPLAY)}`);
      items.push({ id: item.id, title: item.title, seconds: item.seconds, media: blob });
    }
    const again = await api(`/admin/eaglecast/display_settings?display_key=${encodeURIComponent(DISPLAY)}`);
    if (again.playlist?.revision !== target.revision && attempt < 3) return loadPlaylist(again, attempt + 1);
    playlist = { state: 'playing', revision: target.revision, items };
    $('edPreviewMeta').textContent = `Active slide revision ${target.revision} \u00b7 ${items.length} slide(s)`;
    pushPreview();
  }

  async function load() {
    msg('Loading display settings\u2026');
    // Populate the display selector once (best effort — a failure here does not
    // block editing the selected display, and a load error still surfaces below).
    try { await ensureDisplays(); } catch { /* surfaced below if the name is unverifiable */ }
    let data;
    try {
      data = await api(`/admin/eaglecast/display_settings?display_key=${encodeURIComponent(DISPLAY)}`);
    } catch (e) {
      msg(`Unable to load display settings: ${e.message}. Reload to try again.`, 'error');
      return;
    }
    settings = data.draft?.settings ? normalizeSettings(data.draft.settings) : defaultSettings();
    // The screen/layout controls engage only when the draft already carries a
    // profile; otherwise the absence is preserved (an older draft round-trips).
    layoutEngaged = Boolean(settings.screen || settings.layout);
    // Increment 2B — the read-only display reading. Set BEFORE rendering so the
    // panel shows it; it is DISPLAY-ONLY and never edits `settings`/`ctl`. A new
    // reading can never overwrite the draft.
    detected = data.detected || null;
    ctl = ctlFromSettings(settings);
    clampCtl();
    applyCtlToSettings();
    renderToggles();
    renderLayout();
    renderAnnouncements();
    // A freshly loaded page has no unsaved edits; publishing is enabled only for the
    // loaded/saved draft.
    dirty = false;
    renderState(data);
    updatePreviewFrame();
    renderLayoutState();
    try {
      await loadPlaylist(data);
      // The heading reflects the CURRENT (possibly renamed) display name.
      currentDisplayName = data.display_name || DISPLAY;
      const desc = $('ecDisplayDesc');
      if (desc) desc.innerHTML = `Per-screen caption, clock, next-bell and announcement ticker for <strong>${esc(currentDisplayName)}</strong>. Save a draft and preview it; <strong>Publish settings</strong> then sends the exact saved revision to the selected display.`;
      if (data.name_resolved === false) {
        msg('Load error: the saved display name could not be verified (the name store was unreadable); showing the registry default. Editing and Save draft still work.', 'error');
      } else {
        msg('Loaded. Changes are previewed immediately and saved with Save draft.', '');
      }
    } catch (e) {
      // A preview-asset failure must NOT block editing or saving.
      $('edPreviewMeta').textContent = 'Slide preview unavailable: ' + e.message;
      msg(`Settings loaded, but the slide preview could not load its assets: ${e.message}. Editing and Save draft still work.`, 'error');
    }
  }

  async function saveDraft() {
    msg('Saving draft\u2026');
    try {
      const result = await api('/admin/eaglecast/display_settings_save', 'POST', { display_key: DISPLAY, settings });
      // The saved revision + digest are exactly what Publish will send, and the draft
      // is now the saved one (no unsaved edits).
      savedDraft = { settings_revision: result.settings_revision, settings_sha256: result.settings_sha256 };
      dirty = false;
      updateActions();
      // Refreshing the state view is optional and must not turn a successful save into
      // a reported failure.
      try { renderState(await api(`/admin/eaglecast/display_settings?display_key=${encodeURIComponent(DISPLAY)}`)); } catch { /* keep the success */ }
      msg(`Draft saved as revision ${result.settings_revision}. This does not publish or change any display; press Publish settings to apply it.`, 'success');
    } catch (e) {
      // Keep every edit on the form; the operator can fix the cause and retry.
      msg(`Save failed: ${e.message}. Your edits are kept below \u2014 fix the cause and press Save draft again. Nothing was published.`, 'error');
    }
  }

  // Publish the EXACT saved draft. Blocked while there are unsaved edits (Save draft
  // first) so only the confirmed, saved revision is published.
  async function publishSettings() {
    if (dirty || !savedDraft) {
      msg('Save draft first \u2014 publishing requires the exact saved draft.', 'error');
      updateActions();
      return;
    }
    const expected = published?.settings_revision ?? 0;
    if (!window.confirm(`Publish settings revision ${savedDraft.settings_revision} to “${currentDisplayName}”? The display will apply it on its next sync.`)) return;
    msg('Publishing settings\u2026');
    try {
      const result = await api('/admin/eaglecast/display_settings_publish', 'POST', {
        display_key: DISPLAY,
        settings_revision: savedDraft.settings_revision,
        settings_sha256: savedDraft.settings_sha256,
        expected_active_settings_revision: expected
      });
      msg(result.already_published
        ? `Settings revision ${result.settings_revision} is already published (no new publication).`
        : `Published settings revision ${result.settings_revision}. The display applies it on its next sync and reports back which revision it applied.`, 'success');
      try { renderState(await api(`/admin/eaglecast/display_settings?display_key=${encodeURIComponent(DISPLAY)}`)); } catch { /* keep the success */ }
    } catch (e) {
      msg(`Publish failed: ${e.message}. Nothing was published \u2014 reload and check the published revision.`, 'error');
    }
  }

  // Save the rollback-to-default as a new draft revision (caption restored, widgets
  // disabled, layout overrides cleared). It must then be published to take effect.
  async function revertToDefault() {
    if (!window.confirm('Save a rollback-to-default settings revision? It restores the caption, disables the clock, next-bell and ticker, and clears the layout overrides. You still press Publish settings to apply it.')) return;
    msg('Saving rollback-to-default settings\u2026');
    try {
      const result = await api('/admin/eaglecast/display_settings_default', 'POST', { display_key: DISPLAY });
      msg(`Saved rollback-to-default as revision ${result.settings_revision}. Press Publish settings to apply it.`, 'success');
      await load();
    } catch (e) {
      msg(`Could not save the default settings: ${e.message}.`, 'error');
    }
  }

  async function authenticate() {
    if (LOCAL) {
      // No Google sign-in and no production Worker: use the seeded local session.
      $('ecLogin').hidden = true; $('ecApp').hidden = false;
      await load();
      return;
    }
    try {
      const access = await api('/admin/access');
      if (access.role !== 'super_admin' || access.can?.super_admin !== true) throw new Error('System administrator access is required.');
      $('ecLogin').hidden = true; $('ecApp').hidden = false;
      await load();
    } catch (e) {
      $('ecLoginStatus').textContent = e.message || String(e);
      if (e.message === 'System administrator access is required.') return;
      let retries = 0;
      while (!window.google?.accounts?.id && retries++ < 60) await new Promise((r) => setTimeout(r, 100));
      if (!window.google?.accounts?.id) { $('ecLoginStatus').textContent = 'Google sign-in could not load.'; return; }
      window.google.accounts.id.initialize({ client_id: CLIENT_ID, callback: async (result) => {
        try {
          const response = await fetch(url('/admin/session/login_google'), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ id_token: result.credential }).toString(), credentials: 'include' });
          const payload = await response.json();
          if (!response.ok || !payload.ok) throw new Error(payload.error || 'Sign-in failed');
          window.EAGLENEST_AUTH?.setSid?.(payload.sid || response.headers.get('x-admin-session'));
          await authenticate();
        } catch (error) { $('ecLoginStatus').textContent = error.message || String(error); }
      } });
      window.google.accounts.id.renderButton($('g_id_signin'), { theme: 'outline', size: 'large' });
      $('ecLoginStatus').textContent = 'Sign in with your school account.';
    }
  }

  // Open a NEW TAB that renders the selected screen's playlist + the settings
  // currently in the editor (including UNSAVED changes). The tab reuses the
  // canonical player renderer and keeps `noopener`. The editor hands it the
  // already-fetched slide Blobs + settings over a same-origin BroadcastChannel
  // keyed by a fresh random id carried in the URL FRAGMENT (the only thing the
  // URL carries). No session token and no API destination go to the tab, and the
  // editor keeps every authenticated read. The snapshot survives the editor
  // reloading or closing.
  function openFullPreview() {
    const channelId = (crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);
    window.open(`../eaglecast_preview/preview.html?v=${PREVIEW_BUILD}#${channelId}`, '_blank', 'noopener');
    const channel = new BroadcastChannel(`eaglecast-preview:${channelId}`);
    let sent = false;
    const sendSnapshot = () => {
      if (sent) return;
      sent = true;
      try { channel.postMessage({ type: 'eaglecast-preview', playlist, settings }); } catch { /* best effort */ }
      try { channel.close(); } catch { /* best effort */ }
    };
    channel.addEventListener('message', (event) => { if (event.data?.type === 'eaglecast-preview-ready') sendSnapshot(); });
    // Safety net: do not leave an open channel if the tab never signals readiness.
    setTimeout(() => { try { channel.close(); } catch { /* best effort */ } }, 20000);
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin) return;
    const frame = $('edPreviewFrame');
    if (!frame || event.source !== frame.contentWindow) return;
    if (event.data?.type === 'eaglecast-preview-ready') pushPreview();
  });
  $('edAddAnn').addEventListener('click', addAnnouncement);
  $('edOpenFull').addEventListener('click', openFullPreview);
  $('edResetLayout')?.addEventListener('click', resetLayout);
  $('ecSave').addEventListener('click', saveDraft);
  $('ecPublish')?.addEventListener('click', publishSettings);
  $('ecDefault')?.addEventListener('click', revertToDefault);
  $('ecReload').addEventListener('click', load);
  // Switching the selected display reloads that display's own draft/published/settings.
  $('ecDisplaySelect')?.addEventListener('change', (event) => {
    DISPLAY = event.target.value || DISPLAY_DEFAULT;
    dirty = false; savedDraft = null; published = null; lastReported = null;
    updateActions();
    load();
  });
  updateActions();
  authenticate();
})();
