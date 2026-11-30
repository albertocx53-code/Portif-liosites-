// Testes de ponta a ponta do site (Playwright + Chrome).
// Uso: node tests/qa.js http://localhost:8765/index.html
// Saída: uma linha por teste (PASS/FAIL) e código de saída 1 se algo falhar.
const path = require('path');
let pw;
try { pw = require('playwright'); } catch (e) { pw = require('/opt/node22/lib/node_modules/playwright'); }
const { chromium } = pw;
const URL = process.argv[2] || 'http://localhost:8765/index.html';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name, String(e && e.message || e).split('\n')[0]]); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// stubs: window.open e clipboard controláveis pelo teste
const STUBS = () => {
  window.__opened = []; window.__copied = []; window.__popupOK = true; window.__clipOK = true;
  const realOpen = window.open;
  window.open = (url) => { window.__opened.push(url); return window.__popupOK ? { opener: 1, closed: false } : null; };
  try {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: (t) => { window.__copied.push(t); return window.__clipOK ? Promise.resolve() : Promise.reject(new Error('negado')); }
    } });
  } catch (e) {}
  const realExec = document.execCommand.bind(document);
  document.execCommand = (cmd) => (cmd === 'copy' ? window.__clipOK : realExec(cmd));
};

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME });
  async function page(opts = {}) {
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, isMobile: !!opts.mobile, hasTouch: !!opts.mobile, reducedMotion: opts.reducedMotion || 'no-preference' });
    const p = await ctx.newPage();
    p.__errors = [];
    p.on('pageerror', (e) => p.__errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') p.__errors.push(m.type() + ': ' + m.text()); });
    await p.addInitScript(STUBS);
    if (opts.patch) {
      await p.route(URL, async (route) => {
        const res = await route.fetch();
        let body = await res.text();
        for (const [a, b] of opts.patch) { if (!body.includes(a)) throw new Error('patch não encontrou: ' + a); body = body.replace(a, b); }
        await route.fulfill({ response: res, body });
      });
    }
    if (opts.storage) await p.addInitScript((s) => { if (!sessionStorage.getItem('__seeded')) { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); sessionStorage.setItem('__seeded', '1'); } }, opts.storage);
    await p.goto(URL, { waitUntil: 'load' });
    await p.addStyleTag({ content: 'html{scroll-behavior:auto!important}' });
    return p;
  }
  const count = (p) => p.$eval('[data-count]', (e) => Number(e.textContent));
  const close = (p) => p.context().close();

  // 1. carrega sem erros, catálogo completo
  await test('carrega sem erros no console e renderiza catálogo', async () => {
    const p = await page();
    assert(await p.$$eval('.card', (a) => a.length) === 6, 'esperado 6 peças');
    assert(await p.$$eval('.tile', (a) => a.length) === 2, 'esperado 2 blocos de chamada');
    assert(!(await p.$('.feed, #insta')), 'o feed do Insta deveria ter saído (página mais curta)');
    assert((await p.textContent('#result')) === '6 peças', 'contagem da arara errada');
    assert(p.__errors.length === 0, 'erros: ' + p.__errors.join(' | '));
    await close(p);
  });

  // 2. todas as imagens carregam (rolando a página para as lazy)
  await test('todas as imagens carregam', async () => {
    const p = await page();
    const H = await p.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < H; y += 600) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(60); }
    await p.waitForTimeout(400);
    const bad = await p.$$eval('img', (imgs) => imgs.filter((i) => i.offsetParent && !(i.complete && i.naturalWidth > 0)).map((i) => i.outerHTML.slice(0, 80)));
    assert(bad.length === 0, 'não carregaram: ' + bad.join(' | '));
    await close(p);
  });

  // 3. responsividade em 9 larguras
  for (const w of [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920]) {
    await test('sem rolagem horizontal nem corte em ' + w + 'px', async () => {
      const p = await page({ viewport: { width: w, height: w < 800 ? 800 : 900 }, mobile: w < 800 });
      await p.addStyleTag({ content: 'html,body{overflow-x:visible!important}' });
      const r = await p.evaluate(() => {
        const W = innerWidth, out = [];
        document.querySelectorAll('body *').forEach((el) => {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed' || el.closest('.drawer,dialog,.toast,.hero-ph') || el.parentElement.closest('.bar')) return;
          const b = el.getBoundingClientRect();
          if (b.width && (b.right > W + 1 || b.left < -1)) out.push(el.className || el.tagName);
        });
        const clipped = [...document.querySelectorAll('.ann ul,.btn,.tagline,.badge,.tile-btn,.link,.chip,.look-tag')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.className);
        return { sw: document.documentElement.scrollWidth, W, out: out.slice(0, 5), clipped };
      });
      assert(r.sw <= r.W, 'scrollWidth ' + r.sw + ' > ' + r.W);
      assert(r.out.length === 0, 'fora da tela: ' + r.out.join(', '));
      assert(r.clipped.length === 0, 'texto cortado: ' + r.clipped.join(', '));
      await close(p);
    });
  }

  // 4. tamanho rápido no card -> sacola + aviso com ação
  await test('separar pelo tamanho do card atualiza contador e mostra aviso', async () => {
    const p = await page();
    await p.click('.card[data-id="conjunto-sh"] .size:nth-child(2)');
    assert(await count(p) === 1, 'contador deveria ser 1');
    assert(await p.isVisible('#toast.is-on'), 'aviso não apareceu');
    assert((await p.textContent('#toastAct')) === 'Ver sacola', 'ação do aviso errada');
    await p.click('#toastAct');
    await p.waitForTimeout(350);
    assert(await p.evaluate(() => document.body.classList.contains('bag-open')), 'sacola não abriu');
    assert(await p.evaluate(() => document.querySelector('main').inert === true), 'fundo deveria ficar inerte');
    assert(await p.evaluate(() => document.documentElement.classList.contains('is-locked')), 'rolagem do fundo deveria travar');
    await close(p);
  });

  // 5. quantidade, remover e desfazer
  await test('quantidade, remover e desfazer na sacola', async () => {
    const p = await page();
    await p.click('.card[data-id="bone"] .size');   // boné único
    await p.click('[data-open-bag].iconbtn');
    await p.waitForTimeout(350);
    assert(await p.isDisabled('[data-act=dec]'), '− deveria estar desativado com 1');
    await p.click('[data-act=inc]');
    assert((await p.textContent('.qty output')) === '2', 'quantidade deveria ser 2');
    assert(await count(p) === 2, 'contador deveria ser 2');
    await p.click('[data-act=rm]');
    assert(await count(p) === 0, 'deveria esvaziar');
    assert(await p.isVisible('.empty'), 'estado vazio não apareceu');
    assert((await p.textContent('#toastAct')) === 'Desfazer', 'sem opção desfazer');
    await p.click('#toastAct');
    assert(await count(p) === 2, 'desfazer não restaurou');
    await close(p);
  });

  // 6. persistência
  await test('sacola persiste após recarregar', async () => {
    const p = await page();
    await p.click('.card[data-id="kit-anjos"] .size:nth-child(3)');
    await p.reload({ waitUntil: 'load' });
    assert(await count(p) === 1, 'perdeu a sacola');
    await close(p);
  });

  // 7. dados corrompidos no armazenamento
  await test('armazenamento corrompido ou inválido é saneado', async () => {
    const p = await page({ storage: { 'segundacasa:sacola:v1': JSON.stringify([{ id: 'bone', s: 'Único', q: 999 }, { id: 'nao-existe', s: 'M', q: 1 }, { id: 'kit-cinza', s: 'XXL', q: 1 }, { id: 'kit-cinza', s: 'M', q: -5 }, null]) } });
    const items = await p.evaluate(() => window.__sc.Bag.list());
    assert(items.length === 2, 'esperado 2 itens válidos, veio ' + JSON.stringify(items));
    assert(items[0].q === 20 && items[1].q === 1, 'quantidades não foram limitadas: ' + JSON.stringify(items));
    await close(p);
    const p2 = await page({ storage: { 'segundacasa:sacola:v1': '{isso não é json' } });
    assert(await count(p2) === 0, 'JSON inválido deveria virar sacola vazia');
    assert(p2.__errors.length === 0, 'erro no console: ' + p2.__errors.join(' | '));
    await close(p2);
  });

  // 8. migração da chave antiga
  await test('sacola da versão anterior é aproveitada', async () => {
    const p = await page({ storage: { 'sc5-bag': JSON.stringify([{ id: 'conjunto-sh', s: 'G', q: 2 }]) } });
    assert(await count(p) === 2, 'não migrou a sacola antiga');
    await close(p);
  });

  // 9. modal: validação de tamanho, teclado, separar
  await test('modal exige tamanho, aceita setas e separa', async () => {
    const p = await page();
    await p.click('.card[data-id="conjunto-sh"] .card-name button');
    assert(await p.isVisible('#pd[open]'), 'modal não abriu');
    assert(await p.evaluate(() => document.documentElement.classList.contains('is-locked')), 'rolagem não travou com o modal');
    await p.click('#pdAdd');
    assert((await p.textContent('#pdErr')).includes('Escolha um tamanho'), 'sem mensagem de erro');
    assert(await p.evaluate(() => document.activeElement.classList.contains('size')), 'foco não foi para os tamanhos');
    await p.keyboard.press('ArrowRight');
    assert((await p.getAttribute('#pdSizes .size:nth-child(2)', 'aria-checked')) === 'true', 'seta não selecionou M');
    await p.click('#pdAdd');
    await p.waitForTimeout(350);
    assert(!(await p.isVisible('#pd[open]')), 'modal deveria fechar');
    assert(await p.evaluate(() => document.body.classList.contains('bag-open')), 'sacola deveria abrir');
    const items = await p.evaluate(() => window.__sc.Bag.list());
    assert(items.length === 1 && items[0].s === 'M', 'item errado: ' + JSON.stringify(items));
    await close(p);
  });

  // 10. ESC fecha modal e sacola, foco volta
  await test('ESC fecha modal e sacola e devolve o foco', async () => {
    const p = await page();
    await p.focus('.card[data-id="kit-anjos"] .card-name button');
    await p.keyboard.press('Enter');
    assert(await p.isVisible('#pd[open]'), 'Enter não abriu o modal');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(100);
    assert(!(await p.isVisible('#pd[open]')), 'ESC não fechou o modal');
    assert(!(await p.evaluate(() => document.documentElement.classList.contains('is-locked'))), 'rolagem ficou travada');
    assert((await p.evaluate(() => location.hash)) === '', 'link da peça ficou no endereço depois de fechar');
    await p.focus('[data-open-bag].iconbtn');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(350);
    await p.keyboard.press('Escape');
    await p.waitForTimeout(350);
    assert(!(await p.evaluate(() => document.body.classList.contains('bag-open'))), 'ESC não fechou a sacola');
    assert(await p.evaluate(() => document.activeElement.matches('[data-open-bag].iconbtn')), 'foco não voltou ao botão da sacola');
    await close(p);
  });

  // 11-13. envio do pedido: sucesso, pop-up bloqueado, cópia negada
  await test('enviar pedido: abre o direct e copia a lista', async () => {
    const p = await page();
    await p.click('.card[data-id="conjunto-sh"] .size:nth-child(1)');
    await p.click('.card[data-id="bone"] .size');
    await p.click('[data-open-bag].iconbtn');
    await p.waitForTimeout(350);
    await p.click('#bagSend');
    await p.waitForSelector('#bagStatus:not([hidden])');
    const st = await p.evaluate(() => ({ opened: window.__opened, copied: window.__copied }));
    assert(st.opened[0] === 'https://ig.me/m/segundacasaskate', 'abriu URL errada: ' + st.opened[0]);
    assert(st.copied[0].includes('1x Conjunto Second House preto (tam. P)') && st.copied[0].includes('1x Five Panel Second House preto (tam. Único)'), 'mensagem errada: ' + st.copied[0]);
    assert((await p.textContent('#bagStatus')).includes('Mensagem copiada'), 'status de sucesso ausente');
    await close(p);
  });
  await test('enviar pedido com pop-up bloqueado mostra link para continuar', async () => {
    const p = await page();
    await p.evaluate(() => { window.__popupOK = false; });
    await p.click('.card[data-id="conjunto-sh"] .size:nth-child(1)');
    await p.click('[data-open-bag].iconbtn');
    await p.waitForTimeout(350);
    await p.click('#bagSend');
    await p.waitForSelector('#bagStatus:not([hidden])');
    assert(await p.evaluate(() => document.querySelector('#bagStatus').classList.contains('is-warn')), 'deveria ser aviso');
    assert(await p.$('#bagStatus a[href="https://ig.me/m/segundacasaskate"]'), 'sem link para o direct');
    await close(p);
  });
  await test('enviar pedido sem permissão de cópia mostra a mensagem para copiar', async () => {
    const p = await page();
    await p.evaluate(() => { window.__clipOK = false; });
    await p.click('.card[data-id="conjunto-sh"] .size:nth-child(1)');
    await p.click('[data-open-bag].iconbtn');
    await p.waitForTimeout(350);
    await p.click('#bagSend');
    await p.waitForSelector('#bagStatus textarea');
    assert((await p.inputValue('#bagStatus textarea')).includes('Conjunto Second House'), 'textarea sem a mensagem');
    await close(p);
  });

  // 14. esvaziar com confirmação e desfazer
  await test('esvaziar sacola pede confirmação e permite desfazer', async () => {
    const p = await page();
    await p.click('.card[data-id="conjunto-sh"] .size:nth-child(1)');
    await p.click('.card[data-id="kit-anjos"] .size:nth-child(1)');
    await p.click('[data-open-bag].iconbtn');
    await p.waitForTimeout(350);
    await p.click('#bagClear');
    assert(await count(p) === 2, 'esvaziou sem confirmar');
    assert((await p.textContent('#bagClear')).includes('de novo'), 'não pediu confirmação');
    await p.click('#bagClear');
    assert(await count(p) === 0, 'não esvaziou após confirmar');
    await p.click('#toastAct');
    assert(await count(p) === 2, 'desfazer não restaurou');
    await close(p);
  });

  // 15. menu do celular
  await test('menu do celular abre, fecha com ESC e ao tocar num link', async () => {
    const p = await page({ viewport: { width: 390, height: 844 }, mobile: true });
    await p.click('#menuBtn');
    assert(await p.isVisible('#mnav'), 'menu não abriu');
    assert((await p.getAttribute('#menuBtn', 'aria-expanded')) === 'true', 'aria-expanded errado');
    await p.keyboard.press('Escape');
    assert(!(await p.isVisible('#mnav')), 'ESC não fechou');
    await p.click('#menuBtn');
    await p.click('#mnav a[href="#loja"]');
    await p.waitForTimeout(300);
    assert(!(await p.isVisible('#mnav')), 'link não fechou o menu');
    const top = await p.evaluate(() => document.getElementById('loja').getBoundingClientRect().top);
    assert(top >= 0 && top < 200, 'não rolou até a seção (top=' + top + ')');
    await close(p);
  });

  // 16. botão de conversa com pop-up bloqueado
  await test('chamar no direct com pop-up bloqueado oferece abrir de novo', async () => {
    const p = await page();
    await p.evaluate(() => { window.__popupOK = false; });
    await p.click('.about [data-chat]');
    await p.waitForSelector('#toast.is-on');
    assert((await p.textContent('#toastAct')).includes('Abrir'), 'sem ação de abrir');
    await close(p);
  });

  // 17. modo WhatsApp (número fictício só no teste)
  await test('com WhatsApp configurado, textos e link mudam', async () => {
    const p = await page({ patch: [["whatsapp: '',", "whatsapp: '5500000000000',"]] });
    assert((await p.textContent('.ann [data-channel]')) === 'WhatsApp', 'texto do canal não mudou');
    assert(await p.evaluate(() => document.getElementById('fab').classList.contains('is-wa')), 'botão flutuante não virou WhatsApp');
    await p.click('.card[data-id="conjunto-sh"] .size:nth-child(1)');
    await p.click('[data-open-bag].iconbtn');
    await p.waitForTimeout(350);
    await p.click('#bagSend');
    const url = await p.evaluate(() => window.__opened[0]);
    assert(url.startsWith('https://wa.me/5500000000000?text=') && decodeURIComponent(url).includes('Conjunto Second House'), 'URL do WhatsApp errada: ' + url);
    await close(p);
  });

  // 18. preços configurados
  await test('com preço configurado, mostra em reais e soma o total', async () => {
    const patch = [["id: 'conjunto-sh', img: 'conjunto-sh', group: 'kits', badge: 'Kit completo', name: 'Conjunto Second House preto', sizes: SIZES, pr: null,",
                    "id: 'conjunto-sh', img: 'conjunto-sh', group: 'kits', badge: 'Kit completo', name: 'Conjunto Second House preto', sizes: SIZES, pr: 99.9,"]];
    const p = await page({ patch });
    const price = (await p.textContent('.card[data-id="conjunto-sh"] .price')).replace(/\s/g, ' ');
    assert(price === 'R$ 99,90', 'preço mal formatado: ' + price);
    await p.click('.card[data-id="conjunto-sh"] .size:nth-child(1)');
    await p.click('.card[data-id="conjunto-sh"] .size:nth-child(1)');
    await p.click('[data-open-bag].iconbtn');
    await p.waitForTimeout(350);
    const total = (await p.textContent('#bagTotal')).replace(/\s/g, ' ');
    assert(total === 'R$ 199,80', 'total errado: ' + total);
    await close(p);
  });

  // 19. movimento reduzido
  await test('com movimento reduzido, sacola abre sem animação e sem erro', async () => {
    const p = await page({ reducedMotion: 'reduce' });
    await p.click('[data-open-bag].iconbtn');
    await p.waitForTimeout(50);
    const tx = await p.evaluate(() => getComputedStyle(document.getElementById('drawer')).transform);
    assert(tx === 'none' || tx === 'matrix(1, 0, 0, 1, 0, 0)', 'gaveta ainda animando: ' + tx);
    assert(p.__errors.length === 0, 'erros: ' + p.__errors.join(' | '));
    await close(p);
  });

  // 20. botão flutuante e destaque do menu
  await test('botão flutuante aparece depois do banner e menu marca a seção', async () => {
    const p = await page({ viewport: { width: 1280, height: 900 } });
    assert(await p.evaluate(() => document.getElementById('fab').classList.contains('is-hidden')), 'deveria começar escondido');
    await p.evaluate(() => document.getElementById('loja').scrollIntoView());
    await p.waitForTimeout(400);
    assert(!(await p.evaluate(() => document.getElementById('fab').classList.contains('is-hidden'))), 'não apareceu após o banner');
    assert((await p.getAttribute('.nav a[href="#loja"]', 'aria-current')) === 'true', 'menu não marcou "A loja"');
    await close(p);
  });

  // 22. ambiente que bloqueia blob: cai para data: e as fotos aparecem
  await test('se blob: for bloqueado, as fotos aparecem pelo plano B', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    await p.addInitScript(() => { URL.createObjectURL = () => 'blob:' + location.origin + '/00000000-0000-4000-8000-000000000000'; });
    await p.goto(URL, { waitUntil: 'load' });
    await p.waitForTimeout(800);
    const H = await p.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < H; y += 600) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(50); }
    await p.waitForTimeout(400);
    const bad = await p.$$eval('img', (imgs) => imgs.filter((i) => i.offsetParent && !(i.complete && i.naturalWidth > 0)).length);
    assert(bad === 0, bad + ' imagens sem carregar');
    assert(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--stroke').includes('data:')), 'traço vermelho sem plano B');
    await ctx.close();
  });

  // 23. filtros e busca da arara
  await test('filtros e busca mostram só o que combina e sugerem perguntar quando não acha', async () => {
    const p = await page();
    const visible = () => p.$$eval('#grid .card:not([hidden])', (a) => a.map((c) => c.dataset.id));
    await p.click('#bar [data-filter="camisetas"]');
    let v = await visible();
    assert(v.length === 2 && v.every((id) => ['stranger', 'camiseta-str'].includes(id)), 'filtro camisetas errado: ' + v);
    assert(await p.$$eval('#grid .tile:not([hidden])', (a) => a.length) === 0, 'blocos de chamada deveriam sumir no filtro');
    assert((await p.textContent('#result')) === '2 peças em Camisetas', 'texto do resultado: ' + await p.textContent('#result'));
    assert((await p.getAttribute('#bar [data-filter="camisetas"]', 'aria-pressed')) === 'true', 'chip não ficou marcado');
    await p.click('#bar [data-filter="all"]');
    await p.fill('#q', 'preto BONE');
    v = await visible();
    assert(v.length === 1 && v[0] === 'bone', 'busca sem acento/maiúscula falhou: ' + v);
    await p.fill('#q', 'xyzabc');
    assert(await p.isVisible('#noresult'), 'estado sem resultado não apareceu');
    assert(!(await p.isVisible('#grid')), 'grade deveria sumir sem resultado');
    await p.click('#noresult [data-ask-q]');
    await p.waitForTimeout(100);
    const st = await p.evaluate(() => ({ o: window.__opened, c: window.__copied }));
    assert(st.o[0] === 'https://ig.me/m/segundacasaskate' && st.c[0].includes('xyzabc'), 'pergunta da busca errada: ' + JSON.stringify(st));
    await p.click('#noresult [data-clear-q]');
    assert((await visible()).length === 6, 'limpar busca não voltou tudo');
    assert((await p.inputValue('#q')) === '', 'campo não foi limpo');
    await close(p);
  });

  // 24. menu com filtro
  await test('link "Camisetas" do menu filtra e rola até a arara', async () => {
    const p = await page();
    await p.fill('#q', 'kit');
    await p.click('.nav a[data-filter="camisetas"]');
    await p.waitForTimeout(300);
    assert((await p.getAttribute('#bar [data-filter="camisetas"]', 'aria-pressed')) === 'true', 'filtro não aplicado');
    assert((await p.inputValue('#q')) === '', 'busca deveria limpar ao vir do menu');
    const top = await p.evaluate(() => document.getElementById('pecas').getBoundingClientRect().top);
    assert(top >= 0 && top < 200, 'não rolou até a arara (top=' + top + ')');
    await close(p);
  });

  // 25. favoritos
  await test('favoritar mostra no filtro, persiste e sai com desfazer', async () => {
    const p = await page();
    await p.click('.card[data-id="kit-cinza"] .fav');
    assert((await p.getAttribute('.card[data-id="kit-cinza"] .fav', 'aria-pressed')) === 'true', 'coração não marcou');
    assert((await p.textContent('#bar [data-fav-count]')) === '1', 'contador de favoritos errado');
    assert((await p.textContent('#toastAct')) === 'Ver favoritos', 'aviso sem atalho');
    await p.click('#toastAct');
    await p.waitForTimeout(200);
    let v = await p.$$eval('#grid .card:not([hidden])', (a) => a.map((c) => c.dataset.id));
    assert(v.length === 1 && v[0] === 'kit-cinza', 'filtro favoritos errado: ' + v);
    await p.reload({ waitUntil: 'load' });
    assert((await p.getAttribute('.card[data-id="kit-cinza"] .fav', 'aria-pressed')) === 'true', 'favorito não persistiu');
    await p.click('#bar [data-filter="fav"]');
    await p.click('.card[data-id="kit-cinza"] .fav');
    assert(await p.isVisible('#noresult'), 'sem favoritos deveria mostrar o aviso');
    assert((await p.textContent('#noresult')).includes('ainda não salvou'), 'texto do vazio errado');
    await p.click('#toastAct');
    v = await p.$$eval('#grid .card:not([hidden])', (a) => a.map((c) => c.dataset.id));
    assert(v.length === 1, 'desfazer não voltou o favorito');
    await close(p);
    const p2 = await page({ storage: { 'segundacasa:favoritos:v1': JSON.stringify(['bone', 'nao-existe', 3, 'bone', null]) } });
    assert((await p2.evaluate(() => window.__sc.Favs.list())).join() === 'bone', 'favoritos não foram saneados');
    await close(p2);
  });

  // 26. pedir agora
  await test('"Pedir agora" exige tamanho e manda a peça direto, sem mexer na sacola', async () => {
    const p = await page();
    await p.click('.card[data-id="kit-anjos"] .card-name button');
    await p.click('#pdBuy');
    assert((await p.textContent('#pdErr')).includes('Escolha um tamanho'), 'sem aviso de tamanho');
    assert(await p.evaluate(() => window.__opened.length === 0), 'abriu o direct sem tamanho');
    await p.click('#pdSizes .size[data-size="G"]');
    await p.click('#pdBuy');
    await p.waitForSelector('#pdStatus:not([hidden])');
    const st = await p.evaluate(() => ({ o: window.__opened, c: window.__copied }));
    assert(st.o[0] === 'https://ig.me/m/segundacasaskate', 'não abriu o direct');
    assert(st.c[0].includes('Quero pedir') && st.c[0].includes('1x Kit Anjos SH azul-marinho (tam. G)'), 'mensagem errada: ' + st.c[0]);
    assert((await p.textContent('#pdStatus')).includes('Mensagem copiada'), 'status ausente');
    assert(await count(p) === 0, 'não deveria mexer na sacola');
    await close(p);
  });

  // 27. ajuda de tamanho
  await test('"Qual meu tamanho?" valida a altura e manda altura e caimento', async () => {
    const p = await page();
    await p.click('.card[data-id="conjunto-sh"] .card-name button');
    await p.click('#pdFitBtn');
    assert(await p.isVisible('#pdFit'), 'formulário não abriu');
    assert(await p.evaluate(() => document.activeElement.id === 'fitH'), 'foco não foi para a altura');
    await p.click('#pdFit [type="submit"]');
    assert((await p.textContent('#fitErr')).includes('altura'), 'sem erro de altura vazia');
    await p.fill('#fitH', '300');
    await p.click('#pdFit [type="submit"]');
    assert((await p.textContent('#fitErr')).includes('120 e 220'), 'aceitou altura absurda');
    await p.fill('#fitH', '1.75');
    await p.click('#pdFit .opt:nth-of-type(3) span');
    await p.click('#pdFit [type="submit"]');
    await p.waitForSelector('#pdStatus:not([hidden])');
    const msg = await p.evaluate(() => window.__copied[0]);
    assert(msg.includes('Conjunto Second House preto') && msg.includes('175 cm') && msg.includes('mais largo'), 'mensagem errada: ' + msg);
    await p.click('#pdClose');
    await p.click('.card[data-id="bone"] .card-name button');
    assert(!(await p.isVisible('#pdFitBtn')), 'boné de tamanho único não precisa da ajuda');
    await close(p);
  });

  // 28. link direto para a peça
  await test('link #peca/<id> abre a peça certa e endereço inválido é ignorado', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(URL + '#peca/bone', { waitUntil: 'load' });
    await p.waitForTimeout(200);
    assert(await p.isVisible('#pd[open]'), 'peça não abriu pelo link');
    assert((await p.textContent('#pdName')) === 'Five Panel Second House preto', 'abriu a peça errada');
    await p.click('#pdClose');
    assert((await p.evaluate(() => location.hash)) === '', 'endereço não foi limpo');
    await p.goto(URL + '#peca/<script>', { waitUntil: 'load' });
    await p.reload({ waitUntil: 'load' });
    assert(!(await p.isVisible('#pd[open]')), 'abriu peça com link inválido');
    assert(errs.length === 0, 'erros: ' + errs.join(' | '));
    await ctx.close();
  });

  // 29. compartilhar
  await test('compartilhar usa o menu do aparelho ou copia o link da peça', async () => {
    const p = await page();
    await p.evaluate(() => { window.__shared = []; navigator.share = (d) => { window.__shared.push(d); return Promise.resolve(); }; });
    await p.click('.card[data-id="kit-cinza"] .card-name button');
    await p.click('#pdShare');
    const sh = await p.evaluate(() => window.__shared[0]);
    assert(sh && sh.url.endsWith('#peca/kit-cinza') && sh.title === 'Kit Recorte Cinza', 'share errado: ' + JSON.stringify(sh));
    await p.evaluate(() => { navigator.share = undefined; });
    await p.click('#pdShare');
    await p.waitForTimeout(100);
    assert((await p.evaluate(() => window.__copied.pop())).includes('#peca/kit-cinza'), 'não copiou o link');
    assert((await p.textContent('#pdShare')) === 'Link copiado', 'sem confirmação de cópia');
    await close(p);
  });

  // 30. zoom, veja também e comprar o look
  await test('zoom na foto, "Veja também" troca a peça e etiquetas do banner abrem a peça', async () => {
    const p = await page();
    await p.click('.look-tag[data-open="conjunto-sh"]');
    assert((await p.textContent('#pdName')) === 'Conjunto Second House preto', 'etiqueta do banner abriu peça errada');
    await p.click('#pdZoom');
    assert((await p.getAttribute('#pdZoom', 'aria-pressed')) === 'true', 'zoom não ligou');
    await p.click('#pdZoom');
    assert((await p.getAttribute('#pdZoom', 'aria-pressed')) === 'false', 'zoom não desligou');
    const first = await p.getAttribute('#pdAlsoList button', 'data-open');
    await p.click('#pdAlsoList button');
    assert(await p.isVisible('#pd[open]'), 'modal fechou ao trocar de peça');
    assert((await p.textContent('#pdName')) === (await p.evaluate((id) => window.__sc.CATALOG.find((x) => x.id === id).name, first)), 'não trocou a peça');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(100);
    assert(!(await p.evaluate(() => document.documentElement.classList.contains('is-locked'))), 'rolagem ficou travada depois de trocar de peça');
    assert(p.__errors.length === 0, 'erros: ' + p.__errors.join(' | '));
    await close(p);
    const m = await page({ viewport: { width: 390, height: 844 }, mobile: true });
    const tags = await m.$$eval('.look-tag', (a) => a.filter((t) => t.offsetParent).length);
    assert(tags === 1, 'no celular deveria ter 1 etiqueta, tem ' + tags);
    await close(m);
  });

  // 31. atalho de busca
  await test('tecla "/" leva para a busca', async () => {
    const p = await page();
    await p.keyboard.press('/');
    assert(await p.evaluate(() => document.activeElement.id === 'q'), 'foco não foi para a busca');
    assert((await p.inputValue('#q')) === '', 'a barra entrou no campo');
    await close(p);
  });

  // 32. no celular os botões da peça ficam fixos embaixo
  await test('no celular "Pedir agora" fica visível sem rolar', async () => {
    const p = await page({ viewport: { width: 360, height: 740 }, mobile: true });
    await p.click('.card[data-id="kit-anjos"] .card-name button');
    await p.waitForTimeout(200);
    const r = await p.evaluate(() => { const b = document.getElementById('pdBuy').getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: innerHeight }; });
    assert(r.bottom <= r.h && r.top > 0, 'botão fora da tela: ' + JSON.stringify(r));
    await close(p);
  });

  // 21. todos os botões e links têm nome acessível e destino
  await test('botões e links têm nome acessível e destino válido', async () => {
    const p = await page();
    const bad = await p.evaluate(() => {
      const out = [];
      document.querySelectorAll('button, a').forEach((el) => {
        if (el.closest('[aria-hidden="true"]') || el.closest('[hidden]')) return;
        const name = (el.getAttribute('aria-label') || el.textContent || '').trim();
        if (!name) out.push('sem nome: ' + el.outerHTML.slice(0, 60));
        if (el.tagName === 'A' && !el.closest('[hidden]') && !(el.getAttribute('href') || '').trim()) out.push('sem href: ' + name);
        if (el.tagName === 'A' && el.target === '_blank' && !/noopener/.test(el.rel)) out.push('sem noopener: ' + name);
      });
      return out;
    });
    assert(bad.length === 0, bad.join(' | '));
    await close(p);
  });

  await browser.close();
  let fail = 0;
  for (const [st, name, why] of results) { if (st === 'FAIL') fail++; console.log(st + '  ' + name + (why ? '  -> ' + why : '')); }
  console.log('\n' + (results.length - fail) + '/' + results.length + ' passaram');
  process.exit(fail ? 1 : 0);
})();
