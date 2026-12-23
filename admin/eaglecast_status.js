/* EAGLECAST_PHASE2A — super-admin device pairing and status. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const API_BASE = (document.querySelector('meta[name="api-base"]')?.content || '').replace(/\/+$/, '') + '/';
  const CLIENT_ID = document.querySelector('meta[name="google-client-id"]')?.content || '';
  // Local rehearsal mode: an explicit local API target and a seeded synthetic
  // super-admin session. It must never load Google sign-in or read a stored
  // (production) session. Production mode is unchanged.
  const LOCAL = document.body?.dataset?.localRehearsal === '1';
  const LOCAL_SID = new URLSearchParams(location.search).get('sid') || '';
  const sid = () => LOCAL ? LOCAL_SID : (window.EAGLENEST_AUTH?.getSid?.() || '');
  const url = (path) => new URL(String(path).replace(/^\/+/, ''), API_BASE);
  const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nice = (value) => {
    if (!value) return '—';
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York' }) : String(value);
  };
  const msg = (text, kind = '') => { const e = $('ecMessage'); e.className = `ecMessage ${kind}`.trim(); e.textContent = text; };
  // The server-owned displays with their CURRENT names (from /admin/eaglecast/displays).
  let displays = [];
  const selectedKey = () => $('ecDisplay')?.value || 'hs-lobby';
  const currentDisplay = () => displays.find((d) => d.display_key === selectedKey()) || null;
  function syncNameInput() {
    const input = $('ecDisplayName');
    const display = currentDisplay();
    if (input && display) input.value = display.display_name;
  }
  function renderDisplayOptions() {
    const sel = $('ecDisplay');
    if (!sel) return;
    const prior = sel.value;
    sel.replaceChildren(...displays.map((d) => {
      const option = document.createElement('option');
      option.value = d.display_key;
      option.textContent = `${d.display_name} · ${d.display_key}`;
      return option;
    }));
    if (prior && displays.some((d) => d.display_key === prior)) sel.value = prior;
    syncNameInput();
  }

  async function api(path, method = 'GET', payload) {
    const headers = new Headers();
    if (sid()) headers.set('x-admin-session', sid());
    if (payload !== undefined) headers.set('content-type', 'application/json');
    const res = await fetch(url(path), { method, headers, credentials: 'include', cache: 'no-store', ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}) });
    const next = res.headers.get('x-admin-session');
    if (next) window.EAGLENEST_AUTH?.setSid?.(next);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    return data;
  }

  function render(devices, published = new Map(), publishedSettings = new Map()) {
    const body = $('ecDevices');
    if (!devices.length) { body.innerHTML = '<tr><td colspan="8" class="ecMuted">No EagleCast displays are paired yet.</td></tr>'; return; }
    body.innerHTML = devices.map((d) => {
      const status = d.status === 'revoked' ? '<span class="ecTag bad">Revoked</span>' : '<span class="ecTag good">Active</span>';
      const check = d.status === 'revoked' ? '—'
        : d.first_checkin_pending ? '<span class="ecTag">Awaiting first check-in</span>'
        : d.stale ? '<span class="ecTag warn">Stale</span>'
        : '<span class="ecTag good">Fresh</span>';
      const revision = d.last_reported_revision == null ? '—' : h(d.last_reported_revision);
      const publishedRevision = published.get(d.channel_id);
      const publishedCell = publishedRevision == null ? '—' : h(publishedRevision);
      // Increment 2 — the applied settings revision (device-reported) vs published.
      const appliedSettings = d.last_reported_settings_revision == null ? '—' : h(d.last_reported_settings_revision);
      const pubSettings = publishedSettings.get(d.display_key);
      const settingsCell = `${appliedSettings} / ${pubSettings == null ? '—' : h(pubSettings)}`;
      const revoke = d.status === 'revoked' ? '' : `<button type="button" class="ecSmall" data-revoke="${h(d.device_id)}">Revoke</button>`;
      return `<tr><td>${h(d.display_name)}<div class="ecMuted">${h(d.device_id)}</div></td><td>${status}</td><td>${nice(d.last_checkin_at)}</td><td>${check}</td><td>${revision}<div class="ecMuted">${h(d.player_version || '')}</div></td><td>${publishedCell}</td><td>${settingsCell}</td><td>${revoke}</td></tr>`;
    }).join('');
  }

  async function load() {
    msg('Loading displays…');
    try {
      const [deviceData, publicationData, displayData] = await Promise.all([
        api('/admin/eaglecast/devices'),
        api('/admin/eaglecast/publication').catch(() => ({ channels: [] })),
        api('/admin/eaglecast/displays').catch((error) => ({ ok: false, displays: [], name_resolved: false, error: error.message }))
      ]);
      displays = displayData.displays || [];
      renderDisplayOptions();
      const published = new Map((publicationData.channels || []).map((c) => [c.channel_id, c.active_revision]));
      // Per-display published SETTINGS revision (Increment 2). Best effort: a display
      // with no published settings simply shows “—”.
      const keys = [...new Set((deviceData.devices || []).map((d) => d.display_key).filter(Boolean))];
      const publishedSettings = new Map();
      await Promise.all(keys.map(async (key) => {
        try {
          const view = await api(`/admin/eaglecast/display_settings?display_key=${encodeURIComponent(key)}`);
          if (view?.published?.settings_revision != null) publishedSettings.set(key, view.published.settings_revision);
        } catch { /* leave as unknown */ }
      }));
      render(deviceData.devices || [], published, publishedSettings);
      // A load error is shown when the persisted display name could not be verified,
      // so an operator never mistakes the registry default for the saved name.
      if (deviceData.name_resolved === false || displayData.name_resolved === false) {
        msg('Load error: the saved display name(s) could not be verified — the name store was unreadable. Names shown may be the registry default.', 'error');
      } else {
        msg(`Stale threshold: ${Math.round((deviceData.stale_threshold_ms || 0) / 60000)} minutes. Server time ${nice(deviceData.server_time)}.`);
      }
    } catch (e) { msg('Unable to load displays: ' + e.message, 'error'); }
  }

  async function pair() {
    const displayKey = selectedKey();
    msg(`Generating a single-use pairing code for ${currentDisplay()?.display_name || displayKey}…`);
    try {
      const data = await api('/admin/eaglecast/pair_code', 'POST', { display_key: displayKey });
      $('ecPairResult').innerHTML = `<strong class="ecCode">${h(data.code)}</strong><div class="ecMuted">For ${h(data.display_name)} (${h(data.display_key)}) · expires ${nice(data.expires_at)} (${h(data.ttl_seconds)}s). Enter it on the Pi with the pairing prompt; it is single-use and is not stored in audit logs.</div>`;
      msg(data.name_resolved === false
        ? 'Pairing code created, but the saved display name could not be verified.'
        : 'Pairing code created.', data.name_resolved === false ? 'error' : 'success');
      await load();
    } catch (e) { msg('Unable to create a pairing code: ' + e.message, 'error'); }
  }

  // Rename the selected display (allowed before or after pairing). Persists the name
  // by KEY; the device key, credential, channel, settings and check-in history stay.
  async function rename() {
    const displayKey = selectedKey();
    const name = ($('ecDisplayName')?.value || '').trim();
    if (!name) { msg('Enter a display name first.', 'error'); return; }
    const display = currentDisplay();
    if (!window.confirm(`Rename “${display ? display.display_name : displayKey}” to “${name}”? The display keeps its key, channel, credential, settings and check-in history.`)) return;
    msg('Renaming display…');
    try {
      const result = await api('/admin/eaglecast/rename_display', 'POST', { display_key: displayKey, display_name: name });
      msg(`Renamed “${result.previous_name}” to “${result.display_name}”.`, 'success');
      await load();
    } catch (e) { msg('Unable to rename display: ' + e.message, 'error'); }
  }

  async function revoke(deviceId) {
    if (!window.confirm('Revoke this EagleCast display? Future check-ins stop; its local bulletin keeps playing.')) return;
    try { await api('/admin/eaglecast/revoke', 'POST', { device_id: deviceId }); msg('Display revoked. Its local bulletin keeps playing.', 'success'); await load(); }
    catch (e) { msg('Unable to revoke display: ' + e.message, 'error'); }
  }

  async function authenticate() {
    if (LOCAL) {
      // No Google sign-in and no production Worker: use the seeded local session.
      $('ecLogin').hidden = true; $('ecApp').hidden = false;
      try { await load(); } catch (e) { msg('Local rehearsal: ' + e.message, 'error'); }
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

  document.addEventListener('click', (e) => { const b = e.target.closest('[data-revoke]'); if (b) revoke(b.getAttribute('data-revoke')); });
  $('ecDisplay')?.addEventListener('change', syncNameInput);
  $('ecPair').addEventListener('click', pair);
  $('ecRename')?.addEventListener('click', rename);
  $('ecRefresh').addEventListener('click', load);
  authenticate();
})();
