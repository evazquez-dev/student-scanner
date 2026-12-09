/* EAGLENEST_NURSE_RESUME_FIX_V1 — fallback only; never handles credentials. */
(function () {
  var b = document.getElementById('retry-login');
  var f = document.getElementById('station-unlock');
  var s = document.getElementById('login-status');
  if (!b || !f || !s) return;
  b.disabled = false;
  function fallback(e) {
    if (e) e.preventDefault();
    s.textContent = 'Station controls did not finish loading. Reload the office-specific link in Safari. If this persists, check the deployed script and iPadOS version.';
  }
  b.onclick = fallback;
  f.onsubmit = fallback;
}());
