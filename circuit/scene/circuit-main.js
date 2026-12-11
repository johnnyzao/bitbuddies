const street = new URLSearchParams(location.search).get('street');
const hostedStreet = /^[A-Za-z0-9_-]{32}$/.test(street || '') ? street : null;
if (hostedStreet) {
  const account = document.getElementById('street-hosting');
  account.hidden = false;
  account.href = '/?join=' + hostedStreet + '&from=street';
  document.getElementById('circuit-return-local').textContent = 'Voltar ao Circuit';
}
window.CircuitScene.mount(document, hostedStreet ? { hostedStreet } : undefined).show();
