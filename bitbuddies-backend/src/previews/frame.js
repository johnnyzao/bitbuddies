// Runs inside a previewed page while the office shows it in the chat center panel. It tells the
// panel where the page is, and lets the panel go back, forward and reload. Nothing else crosses.
(office => {
  if (!office || window === top || parent !== top) return;
  const history = window.navigation;
  const tell = () => parent.postMessage({
    bitbuddiesPreview: location.pathname + location.search + location.hash,
    back: history?.canGoBack === true,
    forward: history?.canGoForward === true,
  }, office);
  // `navigation` covers this frame only: unlike `window.history`, it can never move the office.
  const moves = {
    back: () => history?.canGoBack && history.back(),
    forward: () => history?.canGoForward && history.forward(),
    reload: () => location.reload(),
  };
  addEventListener('message', event => {
    if (event.source !== parent || event.origin !== office) return;
    const move = event.data?.bitbuddiesPreview;
    if (typeof move === 'string' && Object.hasOwn(moves, move)) moves[move]();
  });
  history?.addEventListener('currententrychange', tell);
  for (const name of ['popstate', 'hashchange', 'pageshow']) addEventListener(name, tell);
  tell();
})
