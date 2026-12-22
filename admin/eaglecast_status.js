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
      const [deviceData, publicationData] = await Promise.all([
        api('/admin/eaglecast/devices'),
        api('/admin/eaglecast/publication').catch(() => ({ channels: [] }))
      ]);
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
      msg(`Stale threshold: ${Math.round((deviceData.stale_threshold_ms || 0) / 60000)} minutes. Server time ${nice(deviceData.server_time)}.`);
    } catch (e) { msg('Unable to load displays: ' + e.message, 'error'); }
  }

  async function pair() {
    msg('Generating a single-use pairing code…');
    try {
      const data = await api('/admin/eaglecast/pair_code', 'POST', { display_key: 'hs-lobby' });
      $('ecPairResult').innerHTML = `<strong class="ecCode">${h(data.code)}</strong><div class="ecMuted">For ${h(data.display_name)} · expires ${nice(data.expires_at)} (${h(data.ttl_seconds)}s). Enter it on the Pi with the pairing prompt; it is single-use and is not stored in audit logs.</div>`;
      msg('Pairing code created.', 'success');
      await load();
    } catch (e) { msg('Unable to create a pairing code: ' + e.message, 'error'); }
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
  $('ecPair').addEventListener('click', pair);
  $('ecRefresh').addEventListener('click', load);
  authenticate();
})();
