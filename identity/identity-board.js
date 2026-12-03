const gallery = document.documentElement;
const themeSwitch = document.querySelector('.identity-theme');
const themeButtons = [...themeSwitch.querySelectorAll('[data-gallery-theme]')];
const samples = [...document.querySelectorAll('.identity-tokens [data-token]')];

function showTheme(theme) {
  gallery.dataset.theme = theme;
  for (const button of themeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.galleryTheme === theme));
  }
  const palette = getComputedStyle(gallery);
  for (const sample of samples) {
    const color = palette.getPropertyValue(`--bitbuddies-color-${sample.dataset.token}`).trim();
    sample.querySelector('code').textContent = color.toUpperCase();
  }
}

for (const button of themeButtons) {
  button.addEventListener('click', () => showTheme(button.dataset.galleryTheme));
}
showTheme(gallery.dataset.theme);
themeSwitch.hidden = false;
