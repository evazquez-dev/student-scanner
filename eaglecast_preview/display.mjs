// EagleCast full-screen display (Phase 1B).
//
// Polls the local player for the active revision and rotates its items. Audio is
// never played; playback is muted by default and an indicator makes that
// explicit. If no valid bulletin is available the page shows a neutral welcome
// screen. A failed poll keeps the current slide on screen.
//
// Optional widget preview (opt-in): with an explicit ?widgets=sample URL the
// slides render into a dedicated mount and the page also shows a local clock, a
// clearly labelled sample period/bell card and a bottom announcement ticker.
// Widget loading, refresh, expiry and errors are fully independent of slide
// rendering: a widget failure never clears rotation, resets the current slide or
// renders the welcome screen. With no opt-in the layout and behaviour are
// exactly as before and no widget data is requested.
//
// This file IS the canonical renderer (slide layout + rotation + widgets). The
// Display Settings preview loads the same file in preview mode
// (window.__EAGLECAST_PREVIEW__ === true), which renders a supplied playlist and
// draft settings with the same code and makes NO network request (see the
// preview API section). The delivered `student-scanner/eaglecast_preview/`
// copies are byte-identical and guarded by a drift test.
import {
  FRESHNESS_MS, REFRESH_MS, TICK_MS,
  isSampleOptIn, parseFixture, anchorExpiry,
  bellState, announcementsAt, tickerText, snapshotFresh, formatClock,
  presentationFromSettings,
} from './widgets.mjs';
import { REFERENCE_FRAME, clampScreenProfile } from './screen-profile.mjs';

const stage = document.getElementById('stage');
const welcomeTemplate = document.getElementById('welcome');
const slideTemplate = document.getElementById('slide');
const FIXTURE_URL = '/widgets.json';

// Rail/ticker/clock elements (present in the shell markup; inert until a widget
// layout is enabled). Looked up once and shared by every rendering path.
const screen = document.getElementById('screen');
const rail = document.getElementById('rail');
const track = document.getElementById('ticker-track');
const clockWrap = rail ? rail.querySelector('.clock') : null;
const clockTime = rail ? rail.querySelector('.clock .time') : null;
const clockMeridiem = rail ? rail.querySelector('.clock .meridiem') : null;
const bellCard = document.getElementById('bell-card');
const bellNow = bellCard ? bellCard.querySelector('.bell-now') : null;
const bellNext = bellCard ? bellCard.querySelector('.bell-next') : null;
const sampleTag = document.getElementById('sample-tag');

const audio = document.createElement('div');
audio.id = 'audio';
audio.textContent = 'MUTED';
audio.setAttribute('aria-label', 'Playback is muted');

let renderedKey = null;
let rotationTimer = null;
// The slide caption is on by default, so a screen with no settings matches the
// pre-existing behaviour.
let captionEnabled = true;

// Where welcome/slide content is rendered. Default is #stage (the existing
// layout); with the widget opt-in it is the dedicated slide mount inside #screen,
// so rendering a slide can never replace the rail or the ticker.
let mount = stage;
// Whether the widget/frame layout has been engaged, so the one-time switch to
// `#slide-mount` happens at most once and never blanks the current image.
let layoutEngaged = false;
// Whether published settings own the presentation. Once true the legacy
// ?widgets=sample fixture refresh must never overwrite them.
let settingsActive = false;

// Reveal the widget layout only for an EXACT ?widgets=sample opt-in. Fixture
// presence alone never enables it; with no opt-in this returns false and no
// widget request is made.
function initWidgetLayout(force = false) {
  if (!force && !isSampleOptIn(window.location.search)) return false;
  const screenEl = document.getElementById('screen');
  const slideMount = document.getElementById('slide-mount');
  if (!screenEl || !slideMount) return false; // markup missing: keep the default layout
  // Move whatever is currently on screen (the current slide or the welcome) into
  // the dedicated mount BEFORE switching, so revealing the layout never blanks the
  // image, reloads it, or restarts the rotation timer.
  const current = stage.firstElementChild;
  if (current && current.parentNode !== slideMount) slideMount.appendChild(current);
  screenEl.hidden = false;
  mount = slideMount;
  layoutEngaged = true;
  return true;
}

function clearRotation() {
  if (rotationTimer) {
    clearTimeout(rotationTimer);
    rotationTimer = null;
  }
}

function renderWelcome() {
  const key = 'welcome';
  if (renderedKey === key) return;
  renderedKey = key;
  clearRotation();
  mount.replaceChildren(welcomeTemplate.content.cloneNode(true));
  document.body.appendChild(audio);
}

function renderSlide(item) {
  const fragment = slideTemplate.content.cloneNode(true);
  const image = fragment.querySelector('.media');
  image.src = item.media;
  image.alt = item.title;
  fragment.querySelector('strong').textContent = item.title;
  const section = fragment.querySelector('.slide');
  if (section && captionEnabled === false) section.classList.add('no-caption');
  mount.replaceChildren(fragment);
  document.body.appendChild(audio);
}

function startRotation(items) {
  let index = 0;
  const show = () => {
    const item = items[index];
    renderSlide(item);
    const seconds = Number.isFinite(item.seconds) && item.seconds > 0 ? item.seconds : 10;
    rotationTimer = setTimeout(() => {
      index = (index + 1) % items.length;
      show();
    }, seconds * 1000);
  };
  clearRotation();
  show();
}

function applyState(state) {
  if (!state || state.state !== 'playing' || !Array.isArray(state.items) || state.items.length === 0) {
    renderWelcome();
    return;
  }
  const key = `${state.revision}:${state.items.map((item) => `${item.id}@${item.seconds}`).join(',')}`;
  if (renderedKey === key) return;
  renderedKey = key;
  clearRotation();
  startRotation(state.items);
}

async function poll() {
  try {
    const response = await fetch('/api/state', { cache: 'no-store' });
    if (!response.ok) return;
    applyState(await response.json());
  } catch {
    // Keep the current slide on screen; the next poll retries.
  }
}

// ---- Shared presentation rendering -----------------------------------------
// The widget presentation is rendered from a normalized state so the player's
// fixture path and the Display Settings preview use the SAME rendering code.
//   { model, fresh, railEnabled, clock, bell, ticker, label }
let widgetState = { model: null, fresh: false, railEnabled: false, clock: true, bell: true, ticker: true, label: '' };

function setBellNode(node, entry) {
  if (!node) return;
  node.hidden = !entry;
  if (!entry) return;
  node.querySelector('.period').textContent = entry.period;
  node.querySelector('.detail').textContent = entry.detail || '';
}

// Re-apply the caption visibility to the slide already on screen (used when a
// setting changes live in the preview, without restarting rotation).
function applyCaption() {
  const section = mount.querySelector('.slide');
  if (section) section.classList.toggle('no-caption', captionEnabled === false);
}

function renderWidgets(nowMs) {
  const fresh = widgetState.fresh === true;
  const railOn = fresh && widgetState.railEnabled === true;
  const showClock = railOn && widgetState.clock === true;

  if (clockWrap) clockWrap.hidden = !showClock;
  if (showClock && clockTime) {
    const { time, meridiem } = formatClock(new Date(nowMs));
    clockTime.textContent = time;
    clockMeridiem.textContent = meridiem;
  }

  const bell = (railOn && widgetState.bell === true)
    ? bellState(widgetState.model, nowMs)
    : { current: null, next: null };
  setBellNode(bellNow, bell.current);
  setBellNode(bellNext, bell.next);
  if (bellCard) bellCard.hidden = !(bell.current || bell.next);
  if (railOn && sampleTag) sampleTag.textContent = widgetState.label || '';
  if (sampleTag) sampleTag.hidden = !(railOn && widgetState.label);
  if (screen) screen.classList.toggle('rail-on', railOn);

  const list = (fresh && widgetState.ticker === true) ? announcementsAt(widgetState.model, nowMs) : [];
  const text = tickerText(list);
  const tickerOn = text.length > 0;
  if (track) {
    if (tickerOn) {
      if (track.textContent !== text) track.textContent = text; // only rewrite on change
    } else if (track.textContent) {
      track.textContent = '';
    }
  }
  if (screen) screen.classList.toggle('ticker-on', tickerOn);
}

// ---- Screen profile (fixed-size TV frame, scaled to fit) --------------------
// Applied from the preview API only. With no profile (screen + layout both
// absent) this is INERT: the class and every var are cleared, so a display with
// no profile — and the whole player/Pi path — keeps the layout above unchanged.
// It only sets CSS variables/classes; it never renders a slide, clears rotation
// or resets the welcome, so a resize or a layout change preserves the current
// slide and its rotation timing.
let scaleResizeBound = false;
const PROFILE_VARS = [
  '--ec-w', '--ec-h', '--ec-scale',
  '--ec-safe-top', '--ec-safe-right', '--ec-safe-bottom', '--ec-safe-left',
  '--rail-w', '--clock-size', '--bell-size', '--ticker-h', '--ticker-text',
];

function recomputeScale() {
  const el = document.getElementById('screen');
  if (!el || !el.classList.contains('scaled')) return;
  const w = Number(el.style.getPropertyValue('--ec-w')) || REFERENCE_FRAME.width;
  const h = Number(el.style.getPropertyValue('--ec-h')) || REFERENCE_FRAME.height;
  const scale = Math.min(window.innerWidth / w, window.innerHeight / h);
  el.style.setProperty('--ec-scale', String(Number.isFinite(scale) && scale > 0 ? scale : 1));
}

function clearScreenProfile() {
  const el = document.getElementById('screen');
  if (!el) return;
  for (const name of PROFILE_VARS) el.style.removeProperty(name);
  el.classList.remove('scaled');
}

// `input` is `{ screen, layout }`. Engaging requires at least one section; a
// layout without a screen uses the shared 1920x1080 reference frame (via the
// canonical clamp, which clamps exactly like the validator does).
function applyScreenProfile(input) {
  const el = document.getElementById('screen');
  if (!el) return;
  if (!input || (!input.screen && !input.layout)) { clearScreenProfile(); return; }
  const { screen: s, layout: l } = clampScreenProfile(input);
  const set = (name, value) => el.style.setProperty(name, String(value));
  set('--ec-w', s.width);
  set('--ec-h', s.height);
  set('--ec-safe-top', s.safeMargin.top);
  set('--ec-safe-right', s.safeMargin.right);
  set('--ec-safe-bottom', s.safeMargin.bottom);
  set('--ec-safe-left', s.safeMargin.left);
  set('--rail-w', `${l.railWidth}px`);
  set('--clock-size', l.clockSize);
  set('--bell-size', l.bellSize);
  set('--ticker-h', l.tickerHeight);
  set('--ticker-text', l.tickerTextSize);
  el.classList.add('scaled');
  if (!scaleResizeBound) { scaleResizeBound = true; window.addEventListener('resize', recomputeScale); }
  recomputeScale();
}

// ---- Preview API (host-injected; used by the Display Settings preview) ------
// The host sets window.__EAGLECAST_PREVIEW__ = true before this module loads and
// calls the exported API with a playlist and draft settings. No network here.
function startPreview() {
  initWidgetLayout(true);
  let tickTimer = null;
  const tick = () => renderWidgets(Date.now());
  window.__eaglecastPreview = {
    setPlaylist(state) { applyState(state); },
    setLayout(input) { applyScreenProfile(input); },
    setPresentation(presentation) {
      captionEnabled = !presentation || presentation.caption !== false;
      applyCaption();
      widgetState = {
        model: presentation && presentation.model ? presentation.model : null,
        fresh: Boolean(presentation && presentation.model),
        railEnabled: presentation ? presentation.railEnabled === true : false,
        clock: presentation ? presentation.clock === true : false,
        bell: presentation ? presentation.bell === true : false,
        ticker: presentation ? presentation.ticker === true : false,
        label: (presentation && presentation.label) || '',
      };
      tick();
      if (!tickTimer) tickTimer = setInterval(tick, TICK_MS);
    },
  };
  tick();
}

// ---- Widget preview controller (opt-in) ------------------------------------
// Deliberately isolated from the rotation above: it only feeds the shared widget
// presentation and never touches the slide renderer, rotation timer or welcome.
function startWidgets() {
  // Lifetimes are anchored ONCE here, so re-fetching never renews an expired
  // entry and the fixture file stays reusable across sessions.
  const sessionStartMs = Date.now();
  let model = null;
  let lastSuccessMs = null;

  function publish(nowMs) {
    if (settingsActive) return; // published settings own the presentation
    widgetState = {
      model,
      fresh: Boolean(model) && snapshotFresh(lastSuccessMs, nowMs, FRESHNESS_MS),
      railEnabled: Boolean(model) && model.railEnabled === true,
      clock: true,
      bell: true,
      ticker: true,
      label: model ? model.label : '',
    };
    renderWidgets(nowMs);
  }

  async function refresh() {
    if (settingsActive) return; // published settings own the presentation
    try {
      const response = await fetch(FIXTURE_URL, { cache: 'no-store' });
      if (!response.ok) {
        model = null; // missing fixture: hide the fixture-derived regions
        lastSuccessMs = null;
        publish(Date.now());
        return;
      }
      let raw;
      try {
        raw = await response.json();
      } catch {
        model = null; // invalid fixture: hide the affected regions
        lastSuccessMs = null;
        publish(Date.now());
        return;
      }
      const relative = parseFixture(raw);
      if (!relative) {
        model = null;
        lastSuccessMs = null;
        publish(Date.now());
        return;
      }
      model = anchorExpiry(relative, sessionStartMs);
      lastSuccessMs = Date.now();
    } catch {
      // Network/transport error: keep the last good snapshot. The freshness limit
      // hides it once the last successful fetch is too old.
    }
    publish(Date.now());
  }

  refresh();
  setInterval(refresh, REFRESH_MS);
  // Expiry and the clock are re-evaluated on their own timer, independently of
  // fetching, so content disappears even while a request is pending.
  setInterval(() => publish(Date.now()), TICK_MS);
}

// ---- Delivered per-display settings (Increment 2) ---------------------------
// The player serves the last VALIDATED settings revision at `/api/settings`. The
// renderer APPLIES it and then ACKNOWLEDGES the apply back to the player, so a
// revision is reported as applied ONLY once this canonical renderer has applied it
// (a device that only downloaded settings, or a device with no Chromium, never
// advances Last applied). Applying settings sets CSS vars/classes and the caption +
// widget state; it never resets the current slide or its rotation timer, so
// playback continues undisturbed.
function applyPlayerSettings(doc) {
  if (!doc || typeof doc !== 'object' || !doc.settings || typeof doc.settings !== 'object') return false;
  // The first settings revision reveals the layout, PRESERVING the current slide
  // (and its rotation timer): initWidgetLayout moves the on-screen node rather
  // than clearing it. Published settings then own the presentation.
  if (!layoutEngaged) initWidgetLayout(true);
  settingsActive = true;
  const settings = doc.settings;
  applyScreenProfile({ screen: settings.screen, layout: settings.layout });
  captionEnabled = settings.caption !== false;
  applyCaption();
  const presentation = presentationFromSettings(settings);
  widgetState = {
    model: presentation.model,
    fresh: true,
    railEnabled: presentation.railEnabled === true,
    clock: presentation.clock === true,
    bell: presentation.bell === true,
    ticker: presentation.ticker === true,
    label: presentation.label || '',
  };
  renderWidgets(Date.now());
  return true;
}

// Tell the player this exact settings revision was applied. Idempotent; a failure
// is retried on the next refresh.
async function ackApplied(revision) {
  if (!Number.isSafeInteger(revision)) return;
  try {
    await fetch('/api/settings/applied', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ settings_revision: revision })
    });
  } catch { /* the next refresh re-acks while the player reports not-applied */ }
}

async function loadSettings() {
  try {
    const response = await fetch('/api/settings', { cache: 'no-store' });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data || data.ok !== true || !data.settings || !Number.isSafeInteger(data.settings_revision)) return null;
    return data;
  } catch { return null; }
}

// Settings-driven widgets: refresh on REFRESH_MS and re-evaluate expiry (and the
// local clock) on TICK_MS independently — so announcements keep expiring offline
// and while a refresh is pending. Never touches the slide rotation.
function startSettingsWidgets() {
  setInterval(() => renderWidgets(Date.now()), TICK_MS);
  setInterval(async () => {
    const doc = await loadSettings();
    if (!doc) return; // transient fetch failure / no publication: keep the last applied settings
    // Acknowledge ONLY the exact revision the renderer successfully applied.
    if (!applyPlayerSettings(doc)) return;
    // The player tells us whether this revision is already acknowledged; re-ack a
    // revision the player no longer considers applied (e.g. after a player restart).
    if (doc.applied !== true) await ackApplied(doc.settings_revision);
  }, REFRESH_MS);
}

// Entry point.
if (window.__EAGLECAST_PREVIEW__ === true) {
  startPreview();
} else {
  void startPlayer();
}

async function startPlayer() {
  const doc = await loadSettings();
  const hasSettings = !!doc && !!doc.settings;
  const optIn = isSampleOptIn(window.location.search);
  if (hasSettings) {
    // Settings drive this screen from the start: reveal the layout, then apply.
    initWidgetLayout(true);
    applyPlayerSettings(doc);
  } else if (optIn) {
    // Legacy ?widgets=sample fixture layout, only while no published settings exist.
    initWidgetLayout(true);
    startWidgets();
  }
  // ALWAYS poll /api/settings. A revision may be published AFTER this page loaded
  // (the kiosk-open-before-settings case); a null read keeps the last applied state.
  startSettingsWidgets();
  renderWelcome();
  poll();
  setInterval(poll, 5000);
  if (hasSettings) await ackApplied(doc.settings_revision);
}
