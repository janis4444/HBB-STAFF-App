/* Farben sofort setzen, bevor die Seite erscheint */
(() => {
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* privater Modus */ } };
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const apply = () => {
    const t = get('theme') || 'auto';
    root.dataset.theme = t === 'auto' ? (mq.matches ? 'dark' : 'light') : t;
    root.dataset.accent = get('accent') || 'cyan';
    const m = document.querySelector('meta[name=theme-color]');
    if (m) m.content = root.dataset.theme === 'dark' ? '#0D1217' : '#F2F5F7';
  };
  mq.addEventListener('change', apply);
  window.Theme = { get: () => get('theme') || 'auto', set: t => { set('theme', t); apply(); }, accent: a => { if (a && get('accent') !== a) { set('accent', a); apply(); } root.dataset.accent = a; } };
  apply();
})();
