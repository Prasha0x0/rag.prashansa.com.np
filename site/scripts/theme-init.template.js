(() => {
  const root = document.documentElement;
  root.classList.add('js');
  let choice;
  let motion;
  try {
    choice = localStorage.getItem('SITE_KEY-theme');
    motion = localStorage.getItem('SITE_KEY-still');
  } catch { /* Use the system settings. */ }
  if (choice === 'light' || choice === 'dark') root.dataset.theme = choice;
  root.toggleAttribute('data-motion-paused', motion === '1');
  root.toggleAttribute('data-still', motion === '1' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches);
  const dark = root.dataset.theme === 'dark' ||
    (!root.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? 'DARK_COLOR' : 'LIGHT_COLOR');
})();
