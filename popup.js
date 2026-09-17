const KEY = 'olxRenovador';

const el = (id) => document.getElementById(id);

async function readState() {
  return (await chrome.storage.local.get(KEY))[KEY] || {};
}

async function render() {
  const state = await readState();
  const enabled = state.enabled !== false;
  document.body.classList.toggle('light', state.theme === 'light');
  el('toggle').checked = enabled;
  el('dot').classList.toggle('on', enabled && !!state.running);
  if (!enabled) el('status').textContent = 'desativado';
  else el('status').textContent = state.running ? 'rodando, ' + (state.done || 0) + ' renovados' : 'parado';
}

el('toggle').addEventListener('change', async (event) => {
  const state = await readState();
  if (event.target.checked) Object.assign(state, { enabled: true, collapsed: false });
  else Object.assign(state, { enabled: false, running: false });
  await chrome.storage.local.set({ [KEY]: state });
});

chrome.storage.onChanged.addListener(render);
render();
