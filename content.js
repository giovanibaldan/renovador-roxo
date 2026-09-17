(async () => {
  const KEY = 'olxRenovador';
  const LIST_URL = 'https://conta.olx.com.br/anuncios/expirados';
  const DONE_URL = 'https://conta.olx.com.br/anuncios/publicados';
  const LIST_HOST = 'conta.olx.com.br';
  const BUY_HOST = 'adquirir.olx.com.br';
  const FREE_PRICE = 'r$ 0,00';
  const FREE_MARKS = ['sem destacar', 'gratis'];
  const PAID_PRICE = /\dx r\$|r\$ ?[1-9]/;
  const FREE_RADIO = 'input[aria-label="FREE_RENEW"]';
  const PRODUCT_CARD = '[data-testid="ProductCardWithRadio"]';
  const BLOCKED = ['forma de pagamento', 'cartao de credito', 'dados do cartao'];
  const CLICKABLE = 'button, a[href], [role="button"], input[type="submit"]';
  const RADIO = 'input[type="radio"], [role="radio"]';
  const PAUSE_EVERY = 10;
  const LONG_PAUSE = 15000;

  const defaults = { running: false, done: 0, limit: 62, delay: 2000, dryRun: true, log: [], pos: null, size: null, theme: 'dark', collapsed: false, enabled: true };
  let state = Object.assign({}, defaults, (await chrome.storage.local.get(KEY))[KEY]);
  state.log = state.log.filter((entry) => entry && typeof entry === 'object');

  async function set(patch) {
    state = Object.assign(state, patch);
    await chrome.storage.local.set({ [KEY]: state });
    render();
  }

  function stamp() {
    const now = new Date();
    return [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((part) => String(part).padStart(2, '0'))
      .join(':');
  }

  async function log(message, level) {
    const entry = { time: stamp(), text: message, level: level || 'info' };
    await set({ log: state.log.concat(entry).slice(-40) });
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const jitter = () => state.delay + Math.floor(Math.random() * 700);

  function norm(value) {
    return (value || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  }

  const isOwnUi = (el) => !!el.closest('#olx-renovador');

  function findButton(labels) {
    const pool = Array.from(document.querySelectorAll(CLICKABLE)).filter(isVisible).filter((el) => !isOwnUi(el));
    for (const wanted of labels) {
      const hit = pool.find((el) => {
        const text = norm(el.innerText || el.textContent || el.getAttribute('aria-label'));
        return text && text.length < 40 && text.includes(wanted);
      });
      if (hit) return hit;
    }
    return null;
  }

  async function waitFor(fn, timeout) {
    const deadline = performance.now() + timeout;
    while (performance.now() < deadline) {
      const value = fn();
      if (value) return value;
      await sleep(300);
    }
    return null;
  }

  function where() {
    if (location.host === BUY_HOST) {
      if (location.search.includes('free-renewal-success')) return 'success';
      if (location.pathname.includes('destaques')) return 'pricing';
      return 'buy-other';
    }
    if (location.host === LIST_HOST) {
      return location.pathname.includes('expirados') ? 'list' : 'list-other-tab';
    }
    return 'unknown';
  }

  function expiredCount() {
    const hit = norm(document.body.innerText).match(/expirados\s*\(?\s*(\d+)/);
    return hit ? Number(hit[1]) : null;
  }

  function firstLine(el) {
    const lines = (el.innerText || '').split('\n').map((line) => line.trim()).filter(Boolean);
    return lines[0] ? lines[0].slice(0, 44) : 'opcao gratuita';
  }

  function freeOption() {
    const native = document.querySelector(FREE_RADIO);
    if (native) {
      const card = native.closest(PRODUCT_CARD) || native.closest('label') || native.parentElement;
      const text = norm(card.innerText);
      if (PAID_PRICE.test(text)) return { error: 'card FREE_RENEW com preco pago, abortando' };
      if (!text.includes(FREE_PRICE) && !FREE_MARKS.some((mark) => text.includes(mark))) {
        return { error: 'card FREE_RENEW sem marca de gratuito' };
      }
      return { radio: native, el: native.closest('label') || card, label: firstLine(card) };
    }

    const blocks = Array.from(document.querySelectorAll('label, li, section, article, div'))
      .filter(isVisible)
      .map((el) => ({ el, text: norm(el.innerText) }))
      .filter((block) => block.text.length < 400
        && block.text.includes(FREE_PRICE)
        && FREE_MARKS.some((mark) => block.text.includes(mark))
        && !PAID_PRICE.test(block.text.replace(FREE_PRICE, '')));

    if (!blocks.length) {
      const radios = document.querySelectorAll(RADIO).length;
      return { error: 'sem FREE_RENEW e sem card gratuito (radios ' + radios + ')' };
    }

    blocks.sort((a, b) => a.text.length - b.text.length);
    const target = blocks[0];
    return { el: target.el, radio: target.el.querySelector(RADIO), label: firstLine(target.el) };
  }

  function blocked() {
    const text = norm(document.body.innerText);
    return BLOCKED.find((mark) => text.includes(mark)) || null;
  }

  async function finish(reason) {
    await set({ running: false });
    await log(reason, 'ok');
    await log('abrindo seus anuncios publicados');
    await sleep(1500);
    location.href = DONE_URL;
  }

  async function stop(reason) {
    await set({ running: false });
    await log(reason, 'stop');
  }

  function goToList() {
    location.href = LIST_URL;
  }

  async function step() {
    const spot = where();

    const danger = blocked();
    if (danger) {
      await stop('tela de pagamento detectada (' + danger + ')');
      return;
    }

    if (spot === 'success') {
      await set({ done: state.done + 1 });
      await log('renovado ' + state.done + '/' + state.limit, 'ok');
      if (state.done >= state.limit) {
        await finish('fim da fila, ' + state.done + ' renovados');
        return;
      }
      const pause = state.done % PAUSE_EVERY === 0 ? LONG_PAUSE : jitter();
      if (pause === LONG_PAUSE) await log('pausa longa apos ' + state.done, 'warn');
      await sleep(pause);
      goToList();
      return;
    }

    if (spot === 'pricing') {
      await log('tela de opcoes, procurando gratuita');
      const found = await waitFor(() => {
        const option = freeOption();
        return option.el || option.radio ? option : null;
      }, 12000) || freeOption();

      if (!found.el) {
        await stop(found.error);
        return;
      }
      if (state.dryRun) {
        await stop('dry-run, clicaria em "' + found.label + '"');
        return;
      }
      await log('selecionando "' + found.label + '"');
      (found.radio || found.el).click();
      await sleep(900);
      if (found.radio && !found.radio.checked) {
        await log('radio nao marcou, clicando no label', 'warn');
        found.el.click();
        await sleep(900);
      }
      await sleep(jitter());
      const go = await waitFor(() => {
        const button = findButton(['renovar agora']);
        if (!button) return null;
        const off = button.disabled || button.getAttribute('aria-disabled') === 'true';
        return off ? null : button;
      }, 10000);
      if (!go) {
        await stop('botao Renovar agora nao habilitou');
        return;
      }
      go.click();
      return;
    }

    if (spot === 'list-other-tab') {
      await log('aba errada, voltando para expirados', 'warn');
      await sleep(jitter());
      goToList();
      return;
    }

    if (spot === 'list') {
      const left = expiredCount();
      if (left === 0) {
        await finish('nao ha mais anuncios expirados');
        return;
      }
      const button = await waitFor(() => findButton(['renovar']), 12000);
      if (!button) {
        await stop('nenhum botao Renovar na lista');
        return;
      }
      await log('abrindo anuncio (restam ' + (left === null ? '?' : left) + ')');
      await sleep(jitter());
      button.click();
      return;
    }

    await stop('pagina inesperada: ' + location.host);
  }

  async function run() {
    try {
      await step();
    } catch (error) {
      await stop('erro: ' + ((error && error.message) || error));
    }
  }

  const TIP_LIMIT = 'Quantos anúncios renovar nesta rodada antes de parar sozinho. Ele também para antes disso se a aba de expirados esvaziar.';
  const TIP_DELAY = 'Espera entre um clique e o próximo, com variação aleatória de até 700ms. Menor deixa mais rápido e mais parecido com robô. A cada 10 renovações ele faz uma pausa longa de 15s, independente deste valor.';

  const TIP_DRY = 'Percorre o fluxo inteiro sem concluir: abre o anúncio, identifica a opção gratuita na tela de renovação e escreve no log qual card seria clicado. Não marca a opção nem clica em Renovar agora, então nada é renovado. Serve para conferir o alvo antes de soltar a fila.';

  const tip = (text) => ' <span class="orn-tip" data-tip="' + text + '">?</span>';

  const MARKS = { info: '\u00B7', ok: '\u2713', warn: '!', stop: '\u25A0' };

  let panel;
  let pill;
  let refs = {};

  function buildPill() {
    pill = document.createElement('button');
    pill.id = 'olx-renovador-pill';
    pill.type = 'button';
    pill.title = 'abrir Renovador Roxo';
    pill.textContent = '\u21BB';
    pill.hidden = true;
    pill.addEventListener('click', () => set({ collapsed: false }));
    document.body.appendChild(pill);
  }

  const GRIPS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  const MIN_WIDTH = 210;
  const MIN_HEIGHT = 150;

  const clamp = (value, max) => Math.min(Math.max(value, 0), Math.max(max, 0));

  function anchorTopLeft() {
    const rect = panel.getBoundingClientRect();
    panel.style.left = rect.left + 'px';
    panel.style.top = rect.top + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
  }

  function makeResizable() {
    GRIPS.forEach((side) => {
      const grip = document.createElement('div');
      grip.className = 'orn-grip orn-grip-' + side;
      grip.addEventListener('mousedown', (event) => startResize(event, side));
      panel.appendChild(grip);
    });
  }

  function startResize(event, side) {
    anchorTopLeft();
    const rect = panel.getBoundingClientRect();
    const fromX = event.clientX;
    const fromY = event.clientY;

    const onMove = (move) => {
      let width = rect.width;
      let height = rect.height;
      if (side.includes('e')) width = rect.width + (move.clientX - fromX);
      if (side.includes('w')) width = rect.width - (move.clientX - fromX);
      if (side.includes('s')) height = rect.height + (move.clientY - fromY);
      if (side.includes('n')) height = rect.height - (move.clientY - fromY);
      width = Math.max(MIN_WIDTH, width);
      height = Math.max(MIN_HEIGHT, height);
      panel.style.width = width + 'px';
      panel.style.height = height + 'px';
      if (side.includes('w')) panel.style.left = (rect.right - width) + 'px';
      if (side.includes('n')) panel.style.top = (rect.bottom - height) + 'px';
    };

    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      set({
        pos: { left: panel.offsetLeft, top: panel.offsetTop },
        size: { width: panel.offsetWidth, height: panel.offsetHeight }
      });
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    event.preventDefault();
    event.stopPropagation();
  }

  function placeAt(left, top) {
    panel.style.left = clamp(left, window.innerWidth - panel.offsetWidth) + 'px';
    panel.style.top = clamp(top, window.innerHeight - panel.offsetHeight) + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
  }

  function makeDraggable(handle) {
    let grabX = 0;
    let grabY = 0;

    const onMove = (event) => placeAt(event.clientX - grabX, event.clientY - grabY);

    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      set({ pos: { left: panel.offsetLeft, top: panel.offsetTop } });
    };

    handle.addEventListener('mousedown', (event) => {
      if (event.target.closest('button')) return;
      const rect = panel.getBoundingClientRect();
      grabX = event.clientX - rect.left;
      grabY = event.clientY - rect.top;
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      event.preventDefault();
    });
  }

  function build() {
    panel = document.createElement('div');
    panel.id = 'olx-renovador';
    panel.style.visibility = 'hidden';
    panel.innerHTML = [
      '<div class="orn-head"><span class="orn-dot"></span><strong>Renovador Roxo</strong>',
      '<button class="orn-theme" type="button"></button>',
      '<button class="orn-close" type="button" title="fechar">\u00D7</button></div>',
      '<div class="orn-row">',
      '<button class="orn-btn orn-start" type="button">Iniciar</button>',
      '<button class="orn-btn orn-stop" type="button">Parar</button>',
      '</div>',
      '<div class="orn-row orn-fields">',
      '<label><span class="orn-field">limite' + tip(TIP_LIMIT) + '</span>',
      '<input class="orn-limit" type="number" min="1" max="200"></label>',
      '<label><span class="orn-field">pausa (ms)' + tip(TIP_DELAY) + '</span>',
      '<input class="orn-delay" type="number" min="800" max="10000" step="100"></label>',
      '</div>',
      '<div class="orn-check-row"><label class="orn-check">',
      '<input class="orn-dry" type="checkbox"> dry-run</label>' + tip(TIP_DRY) + '</div>',
      '<div class="orn-status"></div>',
      '<div class="orn-log-head"><span>Log</span>',
      '<span class="orn-log-tools"><span class="orn-log-count"></span>',
      '<button class="orn-clear" type="button">limpar</button></span></div>',
      '<div class="orn-log"></div>'
    ].join('');
    document.body.appendChild(panel);
    makeResizable();
    if (state.size) {
      panel.style.width = state.size.width + 'px';
      panel.style.height = state.size.height + 'px';
    }
    if (state.pos) placeAt(state.pos.left, state.pos.top);
    panel.style.visibility = '';
    makeDraggable(panel.querySelector('.orn-head'));

    refs = {
      dot: panel.querySelector('.orn-dot'),
      status: panel.querySelector('.orn-status'),
      logBox: panel.querySelector('.orn-log'),
      logCount: panel.querySelector('.orn-log-count'),
      clear: panel.querySelector('.orn-clear'),
      theme: panel.querySelector('.orn-theme'),
      close: panel.querySelector('.orn-close'),
      limit: panel.querySelector('.orn-limit'),
      delay: panel.querySelector('.orn-delay'),
      dry: panel.querySelector('.orn-dry')
    };
    refs.limit.value = state.limit;
    refs.delay.value = state.delay;
    refs.dry.checked = state.dryRun;

    panel.querySelector('.orn-start').addEventListener('click', async () => {
      await set({
        running: true,
        done: 0,
        log: [],
        limit: Number(refs.limit.value) || defaults.limit,
        delay: Number(refs.delay.value) || defaults.delay,
        dryRun: refs.dry.checked
      });
      await log(state.dryRun ? 'iniciado em dry-run' : 'iniciado');
      run();
    });
    panel.querySelector('.orn-stop').addEventListener('click', () => stop('pedido manual'));
    refs.clear.addEventListener('click', () => set({ log: [] }));
    refs.close.addEventListener('click', () => set({ collapsed: true }));
    refs.theme.addEventListener('click', () => {
      set({ theme: state.theme === 'light' ? 'dark' : 'light' });
    });
  }

  function render() {
    if (!panel) return;
    const light = state.theme === 'light';
    const off = state.enabled === false;
    panel.hidden = off || !!state.collapsed;
    pill.hidden = off || !state.collapsed;
    pill.classList.toggle('orn-light', light);
    pill.classList.toggle('on', !!state.running);
    panel.classList.toggle('orn-light', light);
    refs.theme.textContent = light ? '\u263D' : '\u2600';
    refs.theme.title = light ? 'modo escuro' : 'modo claro';
    refs.dot.classList.toggle('on', !!state.running);
    const left = expiredCount();
    refs.status.textContent = (state.running ? 'rodando' : 'parado')
      + ' | feitos: ' + state.done
      + (left === null ? '' : ' | expirados: ' + left);
    refs.logCount.textContent = state.log.length ? state.log.length + ' eventos' : '';
    refs.clear.hidden = !state.log.length;
    refs.logBox.textContent = '';
    state.log.forEach((entry) => {
      const line = document.createElement('div');
      line.className = 'orn-line orn-line-' + entry.level;
      const time = document.createElement('span');
      time.className = 'orn-time';
      time.textContent = entry.time;
      const mark = document.createElement('span');
      mark.className = 'orn-mark';
      mark.textContent = MARKS[entry.level] || MARKS.info;
      const message = document.createElement('span');
      message.className = 'orn-msg';
      message.textContent = entry.text;
      line.append(time, mark, message);
      refs.logBox.appendChild(line);
    });
    refs.logBox.scrollTop = refs.logBox.scrollHeight;
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[KEY] || !changes[KEY].newValue) return;
    state = Object.assign(state, changes[KEY].newValue);
    render();
  });

  build();
  buildPill();
  render();
  if (state.running) {
    await sleep(1500);
    run();
  }
})();
