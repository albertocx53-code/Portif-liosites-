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
    assert(await p.$$eval('.feed a', (a) => a.length) === 6, 'esperado 6 fotos no feed');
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
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed' || el.closest('.drawer,dialog,.toast,.hero-ph')) return;
          const b = el.getBoundingClientRect();
          if (b.width && (b.right > W + 1 || b.left < -1)) out.push(el.className || el.tagName);
        });
        const clipped = [...document.querySelectorAll('.ann ul,.btn,.tagline,.badge,.tile-btn,.link')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.className);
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
    await p.click('[data-grid=kits] .card:nth-child(1) .size:nth-child(2)');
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
    await p.click('[data-grid=pecas] .card:nth-child(3) .size');   // boné único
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
    await p.click('[data-grid=kits] .card:nth-child(2) .size:nth-child(3)');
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
    await p.click('[data-grid=kits] .card:nth-child(1) .card-name button');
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
    await p.focus('[data-grid=kits] .card:nth-child(2) .card-name button');
    await p.keyboard.press('Enter');
    assert(await p.isVisible('#pd[open]'), 'Enter não abriu o modal');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(100);
    assert(!(await p.isVisible('#pd[open]')), 'ESC não fechou o modal');
    assert(!(await p.evaluate(() => document.documentElement.classList.contains('is-locked'))), 'rolagem ficou travada');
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
    await p.click('[data-grid=kits] .card:nth-child(1) .size:nth-child(1)');
    await p.click('[data-grid=pecas] .card:nth-child(3) .size');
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
    await p.click('[data-grid=kits] .card:nth-child(1) .size:nth-child(1)');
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
    await p.click('[data-grid=kits] .card:nth-child(1) .size:nth-child(1)');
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
    await p.click('[data-grid=kits] .card:nth-child(1) .size:nth-child(1)');
    await p.click('[data-grid=kits] .card:nth-child(2) .size:nth-child(1)');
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
    await p.click('[data-grid=kits] .card:nth-child(1) .size:nth-child(1)');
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
    const price = (await p.textContent('[data-grid=kits] .card:nth-child(1) .price')).replace(/\s/g, ' ');
    assert(price === 'R$ 99,90', 'preço mal formatado: ' + price);
    await p.click('[data-grid=kits] .card:nth-child(1) .size:nth-child(1)');
    await p.click('[data-grid=kits] .card:nth-child(1) .size:nth-child(1)');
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
