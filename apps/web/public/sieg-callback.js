(() => {
  const params = new URLSearchParams(location.search || location.hash.slice(1));
  history.replaceState(null,'',location.pathname);
  const fields = new Map(Array.from(params, ([key,value]) => [key.toLowerCase(),value]));
  const state = fields.get('state');
  if (!/^[a-f0-9]{64}$/.test(state || '')) {
    document.getElementById('notice').textContent='Retorno inválido. Inicie uma nova autorização no Fiscal.';
    return;
  }
  const temporary = fields.get('accesstoken') || fields.get('access_token') || fields.get('token') || fields.get('code');
  const channel = new BroadcastChannel('orbe-sieg-'+state);
  channel.onmessage = event => {
    if (event.data === 'received') {
      channel.close();
      window.close();
    }
  };
  channel.postMessage({state,temporary:fields.has('error') ? null : temporary});
})();
