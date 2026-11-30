/* Prihlásenie odtlačkom prsta na login stránke. */
(async function () {
  'use strict';
  const P = window.Player;
  const btn = document.getElementById('wa-login');
  const sep = document.getElementById('wa-sep');
  const err = document.getElementById('wa-error');
  if (!btn || !P.webauthn.supported()) return;
  btn.classList.remove('d-none');
  sep.classList.remove('d-none');

  btn.addEventListener('click', async () => {
    err.classList.add('d-none');
    btn.disabled = true;
    const username = document.getElementById('username').value.trim();
    try {
      const res = await P.webauthn.login(username);
      location.href = res.redirect || P.BASE;
    } catch (e) {
      err.textContent = P.webauthn.friendlyError(e);
      err.classList.remove('d-none');
    } finally {
      btn.disabled = false;
    }
  });
})();
