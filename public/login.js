/* Anmeldung und Pflicht-Passwortwechsel beim ersten Login */
const loginForm = $('loginForm'), pwForm = $('pwForm');
let role = null;

const goHome = () => { location.href = role === 'hr' ? '/hr' : '/mitarbeiter'; };

function showPwForm(name, oldPw) {
  loginForm.hidden = true;
  pwForm.hidden = false;
  $('lgTitle').textContent = 'Eigenes Passwort';
  $('lgSub').textContent = `Hallo ${name}, wähle dein Passwort.`; $('lgSub').hidden = false;
  pwForm.elements.pwOld.value = oldPw || '';
  $('pwOldWrap').hidden = !!oldPw;
  (oldPw ? pwForm.elements.pwNew : pwForm.elements.pwOld).focus();
}

loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  const f = loginForm.elements, msg = $('lgMsg'), btn = loginForm.querySelector('[type=submit]');
  if (!f.username.value.trim() || !f.password.value) { msg.textContent = 'Bitte Benutzername und Passwort eingeben.'; return; }
  msg.textContent = '';
  btn.disabled = true;
  try {
    const r = await api('POST', '/api/login', { username: f.username.value.trim(), password: f.password.value }, { stay: true });
    role = r.role;
    if (!r.mustChange) return goHome();
    const me = await api('GET', '/api/me');
    showPwForm(me.name, f.password.value);
    f.password.value = '';
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

bindPwForm(pwForm, $('pwMsg'), goHome);
$('pwCancel').onclick = logout;

api('GET', '/api/public', null, { stay: true }).then(c => { if (pwForm.hidden) $('lgTitle').textContent = c.name; Theme.accent(c.accent); }, () => {});

/* Schon angemeldet, aber Passwort noch nicht geändert? */
(async () => {
  try {
    const me = await api('GET', '/api/me', null, { stay: true });
    role = me.role;
    if (me.mustChange) showPwForm(me.name, ''); else goHome();
  } catch (e) {
    $('lgUser').focus();
  }
})();
