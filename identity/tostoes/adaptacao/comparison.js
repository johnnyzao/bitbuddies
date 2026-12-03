const themeControls = document.querySelectorAll('button[data-theme]');
const mark = document.querySelector('#marca');
const motionLinks = document.querySelectorAll('.motion-link');

function useTheme(theme) {
    document.documentElement.dataset.theme = theme;
    mark.src = mark.src.split('#')[0] + '#' + theme;
    for (const button of themeControls) button.setAttribute('aria-pressed', button.dataset.theme === theme);
    for (const link of motionLinks) {
        const url = new URL(link.href);
        url.searchParams.set('tema', theme);
        link.href = url.href;
    }
}

const incomingTheme = new URLSearchParams(location.search).get('tema');
useTheme(incomingTheme === 'noite' ? 'noite' : 'dia');
for (const button of themeControls) button.addEventListener('click', () => useTheme(button.dataset.theme));
