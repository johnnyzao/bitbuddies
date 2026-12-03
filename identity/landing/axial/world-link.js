{
  const cover = document.createElement('div');
  cover.className = 'world-departure';
  cover.setAttribute('aria-hidden', 'true');
  let departing = false;
  window.addEventListener('pageshow', () => { departing = false; cover.remove(); });

  for (const link of document.querySelectorAll('a.world-link')) {
    const worldUrl = new URL(link.href);
    link.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      if (departing) return;
      departing = true;
      const arrival = new URL(worldUrl);
      arrival.searchParams.set('chegada', '1');
      document.body.append(cover);
      const animation = cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-in', fill: 'both' });
      void animation.finished.then(() => location.assign(arrival.href)).catch(() => { departing = false; cover.remove(); });
    });
  }
}
