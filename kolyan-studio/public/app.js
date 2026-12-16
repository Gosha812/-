(() => {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const formatMoney = n => new Intl.NumberFormat('ru-RU').format(n) + ' ₽';
  $('#year').textContent = new Date().getFullYear();

  const header = $('#header');
  const updateHeader = () => header.classList.toggle('scrolled', scrollY > 50);
  addEventListener('scroll', updateHeader, { passive: true });
  updateHeader();

  const menuToggle = $('.menu-toggle');
  const menu = $('#mobile-menu');
  function closeMenu() {
    menu.hidden = true;
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', 'Открыть меню');
  }
  menuToggle.addEventListener('click', () => {
    const expanded = menuToggle.getAttribute('aria-expanded') === 'true';
    menuToggle.setAttribute('aria-expanded', String(!expanded));
    menuToggle.setAttribute('aria-label', expanded ? 'Открыть меню' : 'Закрыть меню');
    menu.hidden = expanded;
  });
  $$('a', menu).forEach(a => a.addEventListener('click', closeMenu));
  addEventListener('resize', () => { if (innerWidth > 700) closeMenu(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });

  if ('IntersectionObserver' in window && !reducedMotion) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.06, rootMargin: '0px 0px 20px 0px' });
    document.body.classList.add('motion-ready');
    $$('.reveal').forEach(el => observer.observe(el));
  }

  // The hero dot field pauses whenever it is outside the viewport.
  const canvas = $('#dot-field');
  const ctx = canvas.getContext('2d');
  if (ctx) {
    let width = 0, height = 0, visible = true, frame = 0;
    const pointer = { x: -1000, y: -1000 };
    const ripples = [];
    function resizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      width = rect.width; height = rect.height;
      const ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = width * ratio; canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (reducedMotion) draw(0);
    }
    function draw(time) {
      ctx.clearRect(0, 0, width, height);
      const gap = innerWidth < 700 ? 29 : 36;
      while (ripples.length && time - ripples[0].t > 1300) ripples.shift();
      for (let x = gap / 2; x < width; x += gap) {
        for (let y = gap / 2; y < height; y += gap) {
          const dx = x - pointer.x, dy = y - pointer.y;
          const dist = Math.hypot(dx, dy);
          const influence = Math.max(0, 1 - dist / 170);
          let wave = 0;
          ripples.forEach(r => {
            const age = (time - r.t) / 1300;
            wave = Math.max(wave, Math.max(0, 1 - Math.abs(Math.hypot(x - r.x, y - r.y) - age * 800) / 50) * (1 - age));
          });
          const ambient = reducedMotion ? 0.1 : (Math.sin(x * 0.019 + y * 0.02 + time * 0.0004) + 1) * 0.035;
          const active = Math.max(influence, wave);
          ctx.fillStyle = active > 0.1 ? `rgba(198,249,121,${0.13 + active * 0.6})` : `rgba(172,187,154,${0.09 + ambient})`;
          ctx.beginPath();
          ctx.arc(x + dx / (dist || 1) * influence * 3, y + dy / (dist || 1) * influence * 3, 0.65 + active * 1.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    function loop(time) {
      frame = 0;
      if (!visible || document.hidden || reducedMotion) return;
      draw(time);
      frame = requestAnimationFrame(loop);
    }
    const startAnimation = () => { if (!frame && visible && !document.hidden && !reducedMotion) frame = requestAnimationFrame(loop); };
    const hero = $('.hero');
    hero.addEventListener('pointermove', e => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = e.clientX - rect.left; pointer.y = e.clientY - rect.top;
    });
    hero.addEventListener('pointerleave', () => { pointer.x = pointer.y = -1000; });
    hero.addEventListener('pointerdown', e => {
      if (reducedMotion) return;
      const rect = canvas.getBoundingClientRect();
      ripples.push({ x: e.clientX - rect.left, y: e.clientY - rect.top, t: performance.now() });
    });
    if ('IntersectionObserver' in window) new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting; startAnimation();
    }).observe(hero);
    document.addEventListener('visibilitychange', startAnimation);
    addEventListener('resize', resizeCanvas);
    resizeCanvas(); startAnimation();
  }

  const briefDialog = $('#brief-dialog');
  const demoDialog = $('#demo-dialog');
  function openDialog(dialog) {
    closeMenu();
    dialog.showModal();
    document.body.classList.add('modal-open');
  }
  $$('dialog').forEach(dialog => {
    $('[data-close]', dialog).addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      if (!$$('dialog[open]').length) document.body.classList.remove('modal-open');
    });
    dialog.addEventListener('click', event => {
      const rect = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
    });
  });
  function openBrief(service) {
    $('#brief-status').textContent = '';
    if (service) $$('input[name="service"]', briefDialog).forEach(input => { input.checked = input.value === service; });
    openDialog(briefDialog);
  }
  $$('[data-brief]').forEach(button => button.addEventListener('click', () => openBrief()));
  $$('[data-service]').forEach(button => button.addEventListener('click', () => openBrief(button.dataset.service)));
  let acceptingBriefs = false;
  let requestKey = crypto.randomUUID();
  let receipt = null;
  try { receipt = JSON.parse(sessionStorage.getItem('studio-receipt') || 'null'); } catch { /* Storage is optional. */ }
  $('#check-receipt').hidden = !receipt;
  fetch('/api/config').then(async response => {
    if (!response.ok) throw new Error('Сервер пока недоступен.');
    const config = await response.json();
    acceptingBriefs = config.acceptingBriefs;
    $('.send-brief').disabled = !acceptingBriefs;
    if (!acceptingBriefs) $('#brief-status').textContent = 'Приём заявок пока не подключён. Можно скачать бриф.';
  }).catch(() => { $('#brief-status').textContent = 'Не удалось подключиться к серверу. Попробуйте обновить страницу.'; });
  async function responseError(response) {
    const error = await response.json().catch(() => ({}));
    return new Error(error.error || 'Не удалось выполнить запрос. Попробуйте ещё раз.');
  }
  $('#brief-form').addEventListener('input', () => { requestKey = crypto.randomUUID(); });
  $('#brief-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const ideaInput = form.elements.idea;
    if (ideaInput.value.trim().length < 10) {
      ideaInput.setCustomValidity('Опишите идею хотя бы в нескольких словах — от 10 символов.');
      ideaInput.reportValidity(); return;
    }
    ideaInput.setCustomValidity('');
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const brief = { name: data.get('name'), contact: data.get('contact'), idea: data.get('idea'), services: data.getAll('service'), deadline: data.get('deadline'), website: data.get('website') };
    const download = event.submitter?.value === 'download';
    if (!download && !acceptingBriefs) return;
    const buttons = $$('button[type="submit"]', form);
    buttons.forEach(button => { button.disabled = true; });
    $('#brief-status').textContent = download ? 'Готовлю файл…' : 'Сохраняю заявку…';
    try {
      const response = await fetch(download ? '/api/brief/download' : '/api/briefs', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': requestKey },
        body: JSON.stringify(brief), signal: AbortSignal.timeout(20000)
      });
      if (!response.ok) throw await responseError(response);
      if (download) {
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement('a');
        link.href = url; link.download = 'project-brief.txt';
        document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        $('#brief-status').textContent = 'Бриф готов. Загрузка файла началась.';
      } else {
        receipt = await response.json();
        try { sessionStorage.setItem('studio-receipt', JSON.stringify(receipt)); } catch { /* Status still works until the page closes. */ }
        $('#check-receipt').hidden = false;
        $('#brief-status').textContent = `Заявка ${receipt.id.slice(0, 8)} сохранена. Статус: ${receipt.statusLabel.toLowerCase()}.`;
      }
    } catch (error) {
      $('#brief-status').textContent = error.name === 'TimeoutError' ? 'Ответ задерживается. Повторите отправку — повторная заявка не создастся.' : error.message;
    } finally {
      buttons.forEach(button => { button.disabled = button.value === 'send' && !acceptingBriefs; });
    }
  });
  $('#brief-form textarea').addEventListener('input', event => event.currentTarget.setCustomValidity(''));
  $('#check-receipt').addEventListener('click', async event => {
    if (!receipt) return;
    event.currentTarget.disabled = true;
    try {
      const response = await fetch(`/api/briefs/${receipt.id}/status`, { headers: { Authorization: `Bearer ${receipt.token}` }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw await responseError(response);
      const data = await response.json();
      $('#brief-status').textContent = `Заявка ${data.id.slice(0, 8)}. Статус: ${data.statusLabel.toLowerCase()}.`;
    } catch (error) { $('#brief-status').textContent = error.message; }
    finally { event.currentTarget.disabled = false; }
  });

  const content = $('#demo-content');
  const tee = $('.mini-product .product-image').innerHTML;
  const hoodie = $('.mini-product .product-image.violet').innerHTML;
  function openDemo(type) {
    $('#demo-label').textContent = 'Интерактивный концепт · ' + ({ orbit: 'сайт', shop: 'Mini App', dashboard: 'панель' }[type]);
    if (type === 'orbit') {
      content.innerHTML = `<h2 id="demo-title">ORBIT — почувствуйте ритм.</h2><p class="demo-intro">Концепт сайта музыкального бренда. Нажмите кнопку, чтобы оживить композицию.</p><div class="orbit-demo"><span>orbit® / DIGITAL SOUND EXPERIENCE</span><div class="orbit-art" aria-hidden="true"><div class="orbit-disc"><span>o.</span></div><div class="orbit-ring ring-one"></div><div class="orbit-ring ring-two"></div><div class="orbit-ring ring-three"></div></div><h3>FEEL THE<br>FREQUENCY.</h3><span>Твоя собственная орбита.</span></div><button class="button orbit-play" aria-pressed="false">Включить движение</button>`;
      $('.orbit-play', content).addEventListener('click', event => {
        const active = $('.orbit-demo', content).classList.toggle('playing');
        event.currentTarget.setAttribute('aria-pressed', String(active));
        event.currentTarget.textContent = active ? 'Остановить движение' : 'Включить движение';
      });
    } else if (type === 'shop') {
      content.innerHTML = `<h2 id="demo-title">Магазин в одном чате.</h2><p class="demo-intro">Попробуйте добавить вещи в корзину. Это демо: покупки и оплаты здесь нет.</p><div class="shop-demo-grid"><article class="shop-item"><div class="product-image">${tee}</div><h3>Everyday Tee</h3><p>2 400 ₽</p><button class="button add-product" data-product="0">В корзину</button></article><article class="shop-item"><div class="product-image violet">${hoodie}</div><h3>Cloud Hoodie</h3><p>5 900 ₽</p><button class="button add-product" data-product="1">В корзину</button></article></div><div class="demo-cart"><div><span id="cart-count">Корзина пуста</span><strong id="cart-total">0 ₽</strong></div><button class="button button-lime" id="checkout-demo" disabled>Оформить демо-заказ</button></div><button class="cart-reset" hidden>Очистить корзину</button><p class="cart-result" role="status" aria-live="polite"></p>`;
      const counts = [0, 0], prices = [2400, 5900];
      function updateCart() {
        const count = counts[0] + counts[1];
        $('#cart-count', content).textContent = count ? `Товаров в корзине: ${count}` : 'Корзина пуста';
        $('#cart-total', content).textContent = formatMoney(counts.reduce((sum, n, i) => sum + n * prices[i], 0));
        $('#checkout-demo', content).disabled = !count;
        $('.cart-reset', content).hidden = !count;
        $('.cart-result', content).textContent = '';
        $$('[data-product]', content).forEach((button, i) => { button.textContent = counts[i] ? `Добавить ещё · ${counts[i]} в корзине` : 'В корзину'; });
      }
      $$('[data-product]', content).forEach(button => button.addEventListener('click', () => { counts[Number(button.dataset.product)]++; updateCart(); }));
      $('.cart-reset', content).addEventListener('click', () => { counts.fill(0); updateCart(); });
      $('#checkout-demo', content).addEventListener('click', () => {
        $('.cart-result', content).textContent = '✓ Демо-заказ собран. В настоящем магазине здесь появятся доставка и оплата.';
      });
    } else if (type === 'dashboard') {
      content.innerHTML = `<h2 id="demo-title">Заказы в одном месте.</h2><p class="demo-intro">Демонстрационные данные. Переключайте статусы, чтобы посмотреть нужные заказы.</p><div class="demo-filters" role="group" aria-label="Фильтр заказов"><button class="active" data-filter="all" aria-pressed="true">Все</button><button data-filter="new" aria-pressed="false">Новые</button><button data-filter="done" aria-pressed="false">Выполнены</button></div><div class="orders-scroll"><table class="orders-table"><thead><tr><th>Заказ</th><th>Товар</th><th>Сумма</th><th>Статус</th></tr></thead><tbody></tbody></table></div><p class="dashboard-total" aria-live="polite"></p>`;
      const orders = [
        { id: 1042, product: 'Cloud Hoodie', sum: 5900, status: 'new' },
        { id: 1041, product: 'Everyday Tee × 2', sum: 4800, status: 'new' },
        { id: 1040, product: 'Cloud Hoodie + Tee', sum: 8300, status: 'done' },
        { id: 1039, product: 'Everyday Tee', sum: 2400, status: 'done' }
      ];
      function renderOrders(filter) {
        const visible = orders.filter(order => filter === 'all' || order.status === filter);
        $('tbody', content).innerHTML = visible.map(order => `<tr><td>#${order.id}</td><td>${order.product}</td><td>${formatMoney(order.sum)}</td><td><span class="order-status ${order.status}">${order.status === 'new' ? 'Новый' : 'Выполнен'}</span></td></tr>`).join('');
        $('.dashboard-total', content).innerHTML = `Заказов: ${visible.length} · Сумма <strong>${formatMoney(visible.reduce((sum, order) => sum + order.sum, 0))}</strong>`;
        $$('[data-filter]', content).forEach(button => {
          const active = button.dataset.filter === filter;
          button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
        });
      }
      $$('[data-filter]', content).forEach(button => button.addEventListener('click', () => renderOrders(button.dataset.filter)));
      renderOrders('all');
    }
    openDialog(demoDialog);
  }
  $$('[data-demo]').forEach(button => button.addEventListener('click', () => openDemo(button.dataset.demo)));
})();
