// EagleCast screen profile & bounded layout — CANONICAL shared contract.
//
// Dependency-free and DOM-free. This is the SINGLE source of truth for a per-TV
// screen profile (output resolution, orientation, safe margins) and the bounded
// dashboard layout controls (rail width, clock / next-bell / ticker sizes).
//
// It is imported by:
//   * the Cloudflare Worker display-settings service (the validating authority),
//   * the canonical player renderer (`display.mjs`), and
//   * the Display Settings editor.
// The renderer and the editor load a byte-identical delivered copy in
// `student-scanner/eaglecast_preview/` (see tools/eaglecast_preview_sync.cjs),
// guarded by a drift test — so there is exactly one bounds implementation.
//
// Two operations, deliberately DIFFERENT:
//   * `validateScreenProfile` REJECTS an out-of-range submission with a
//     field-specific error. The server never silently saves a different layout.
//   * `clampScreenProfile` ADJUSTS values into range. The editor uses it so a
//     resolution or orientation change visibly moves the controls before the
//     preview or save.
//
// Bounds are functions of the configured frame, so a portrait profile or a large
// widget still leaves the slide area usable.

// The frame used when a profile supplies a layout but no screen, and the fallback
// for any frame-independent computation. Both the validator and the renderer use
// this SAME reference so they always agree.
export const REFERENCE_FRAME = Object.freeze({ width: 1920, height: 1080 });

export const SCREEN_WIDTH_RANGE = Object.freeze({ min: 640, max: 7680 });
export const SCREEN_HEIGHT_RANGE = Object.freeze({ min: 480, max: 4320 });
export const ORIENTATIONS = Object.freeze(['landscape', 'portrait']);

// Safe margins may take at most this fraction of the smaller frame dimension.
export const SAFE_MARGIN_MAX_FRACTION = 0.08;
export const SAFE_MARGIN_CAP = 400;

// The slide area must always keep at least this much room (frame pixels) after
// the safe margins, the rail and the ticker are subtracted.
export const MIN_CONTENT_WIDTH = 320;
export const MIN_CONTENT_HEIGHT = 240;

// Fixed vertical chrome a ticker always adds (border + leading), so the ticker
// text can never consume the whole ticker height.
export const TICKER_CHROME_PX = 12;

// Per-control fraction-of-frame bounds with absolute floors/ceilings. `axis` is
// the frame dimension the bound is derived from.
const LAYOUT_SPEC = Object.freeze({
  railWidth: Object.freeze({ frac: [0.10, 0.50], abs: [120, 1000], axis: 'width' }),
  clockSize: Object.freeze({ frac: [0.03, 0.18], abs: [24, 240], axis: 'height' }),
  bellSize: Object.freeze({ frac: [0.02, 0.09], abs: [16, 120], axis: 'height' }),
  tickerHeight: Object.freeze({ frac: [0.04, 0.18], abs: [32, 260], axis: 'height' }),
  tickerTextSize: Object.freeze({ frac: [0.015, 0.075], abs: [12, 96], axis: 'height' }),
});

export const LAYOUT_FIELDS = Object.freeze(Object.keys(LAYOUT_SPEC));

// Defaults reproduce the pre-profile 1920x1080 look, so a display that adopts a
// profile starts from the current appearance.
export const SCREEN_DEFAULTS = Object.freeze({
  width: 1920, height: 1080, orientation: 'landscape',
  safeMargin: Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 }),
});
export const LAYOUT_DEFAULTS = Object.freeze({
  railWidth: 460, clockSize: 80, bellSize: 38, tickerHeight: 60, tickerTextSize: 27,
});

const SCREEN_SIDES = Object.freeze(['top', 'right', 'bottom', 'left']);

function intOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isInteger(n) ? n : null;
}

function within(value, range) {
  return value >= range.min && value <= range.max;
}

function clampInt(value, min, max) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(Math.max(n, min), max);
}

function snake(name) {
  return name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}


// The frame a profile is measured against. A missing/invalid screen falls back to
// the shared reference frame (the same fallback the validator uses).
export function frameOf(screen) {
  const width = intOrNull(screen?.width);
  const height = intOrNull(screen?.height);
  if (width !== null && height !== null && within(width, SCREEN_WIDTH_RANGE) && within(height, SCREEN_HEIGHT_RANGE)) {
    return { width, height };
  }
  return { width: REFERENCE_FRAME.width, height: REFERENCE_FRAME.height };
}

export function orientationFor(width, height) {
  return width >= height ? 'landscape' : 'portrait';
}

export function safeMarginMax(width, height) {
  return Math.min(Math.round(SAFE_MARGIN_MAX_FRACTION * Math.min(width, height)), SAFE_MARGIN_CAP);
}

// Reduce a margin pair so `total - a - b` keeps at least `floor` pixels.
function fitMarginPair(a, b, total, floor) {
  const headroom = Math.max(0, total - floor);
  if (a + b <= headroom) return [a, b];
  const scale = headroom / (a + b || 1);
  return [Math.floor(a * scale), Math.floor(b * scale)];
}

// Bounded range for every layout control at the given (or reference) frame. The
// maximum also accounts for the safe margins so an in-range rail/ticker can never
// starve the slide area (the editor sliders and the server agree exactly).
export function layoutBounds(screen) {
  const frame = frameOf(screen);
  const marginMax = safeMarginMax(frame.width, frame.height);
  const bounds = {};
  for (const field of LAYOUT_FIELDS) {
    const { frac, abs, axis } = LAYOUT_SPEC[field];
    const base = axis === 'width' ? frame.width : frame.height;
    const floor = axis === 'width' ? MIN_CONTENT_WIDTH : MIN_CONTENT_HEIGHT;
    const contentHeadroom = base - floor - 2 * marginMax;
    const min = clampInt(Math.round(frac[0] * base), abs[0], abs[1]);
    const max = Math.max(min, Math.min(clampInt(Math.round(frac[1] * base), abs[0], abs[1]), contentHeadroom));
    bounds[field] = { min, max };
  }
  return bounds;
}

// The largest ticker text that still fits a ticker box of `tickerHeight`.
export function tickerTextMax(tickerHeight) {
  return Math.max(0, Math.round(Number(tickerHeight) || 0) - TICKER_CHROME_PX);
}

// ADJUST a screen profile into range (editor UI). Never throws.
export function clampScreen(raw) {
  const width = clampInt(raw?.width ?? SCREEN_DEFAULTS.width, SCREEN_WIDTH_RANGE.min, SCREEN_WIDTH_RANGE.max);
  const height = clampInt(raw?.height ?? SCREEN_DEFAULTS.height, SCREEN_HEIGHT_RANGE.min, SCREEN_HEIGHT_RANGE.max);
  const marginMax = safeMarginMax(width, height);
  const m = (value) => clampInt(value ?? 0, 0, marginMax);
  let left = m(raw?.safeMargin?.left);
  let right = m(raw?.safeMargin?.right);
  let top = m(raw?.safeMargin?.top);
  let bottom = m(raw?.safeMargin?.bottom);
  [left, right] = fitMarginPair(left, right, width, MIN_CONTENT_WIDTH);
  [top, bottom] = fitMarginPair(top, bottom, height, MIN_CONTENT_HEIGHT);
  return {
    width, height, orientation: orientationFor(width, height),
    safeMargin: { top, right, bottom, left },
  };
}

// ADJUST layout controls into range (editor UI). `screen` selects the frame; a
// missing screen uses the shared reference frame.
export function clampLayout(raw, screen) {
  const bounds = layoutBounds(screen);
  const out = {};
  for (const field of LAYOUT_FIELDS) {
    out[field] = clampInt(raw?.[field] ?? LAYOUT_DEFAULTS[field], bounds[field].min, bounds[field].max);
  }
  const textMax = Math.max(bounds.tickerTextSize.min, Math.min(bounds.tickerTextSize.max, tickerTextMax(out.tickerHeight)));
  out.tickerTextSize = clampInt(out.tickerTextSize, bounds.tickerTextSize.min, textMax);
  return out;
}

// STRICT validation (server authority). Returns `{ ok, error, value }` where
// `error` is `{ field, reason }` (field is a stable machine identifier). Absent
// sections are preserved as absent — a legacy draft without a profile is stored
// unchanged.
export function validateScreenProfile({ screen, layout } = {}) {
  const fail = (field, reason) => ({ ok: false, error: { field, reason }, value: null });
  const value = {};

  if (screen !== undefined && screen !== null) {
    if (typeof screen !== 'object' || Array.isArray(screen)) return fail('screen', 'not_an_object');
    const width = intOrNull(screen.width);
    if (width === null || !within(width, SCREEN_WIDTH_RANGE)) return fail('screen_width', 'range');
    const height = intOrNull(screen.height);
    if (height === null || !within(height, SCREEN_HEIGHT_RANGE)) return fail('screen_height', 'range');
    if (screen.orientation !== undefined && screen.orientation !== null) {
      if (!ORIENTATIONS.includes(screen.orientation)) return fail('screen_orientation', 'value');
      if (screen.orientation !== orientationFor(width, height)) return fail('screen_orientation', 'mismatch');
    }
    const marginMax = safeMarginMax(width, height);
    const safeMargin = { top: 0, right: 0, bottom: 0, left: 0 };
    for (const side of SCREEN_SIDES) {
      const raw = screen.safeMargin?.[side];
      if (raw === undefined || raw === null) continue;
      const v = intOrNull(raw);
      if (v === null || v < 0 || v > marginMax) return fail('safe_margin', `range_${side}`);
      safeMargin[side] = v;
    }
    if (width - safeMargin.left - safeMargin.right < MIN_CONTENT_WIDTH) return fail('safe_margin_content', 'width');
    if (height - safeMargin.top - safeMargin.bottom < MIN_CONTENT_HEIGHT) return fail('safe_margin_content', 'height');
    value.screen = { width, height, orientation: orientationFor(width, height), safeMargin };
  }

  if (layout !== undefined && layout !== null) {
    if (typeof layout !== 'object' || Array.isArray(layout)) return fail('layout', 'not_an_object');
    const bounds = layoutBounds(value.screen);
    const out = {};
    for (const field of LAYOUT_FIELDS) {
      const v = intOrNull(layout[field]);
      if (v === null || v < bounds[field].min || v > bounds[field].max) return fail(`layout_${snake(field)}`, 'range');
      out[field] = v;
    }
    if (out.tickerTextSize > tickerTextMax(out.tickerHeight)) return fail('layout_ticker_text_size', 'exceeds_height');
    const frame = value.screen || REFERENCE_FRAME;
    const margin = value.screen ? value.screen.safeMargin : { top: 0, right: 0, bottom: 0, left: 0 };
    if ((frame.width - margin.left - margin.right) - out.railWidth < MIN_CONTENT_WIDTH) return fail('layout_rail_width', 'exceeds_content');
    if ((frame.height - margin.top - margin.bottom) - out.tickerHeight < MIN_CONTENT_HEIGHT) return fail('layout_ticker_height', 'exceeds_content');
    value.layout = out;
  }

  return { ok: true, error: null, value };
}


export function clampScreenProfile(input) {
  const screen = clampScreen(input?.screen);
  const layout = clampLayout(input?.layout, input?.screen ? screen : null);
  return { screen, layout };
}
