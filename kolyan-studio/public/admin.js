(() => {
  const $ = selector => document.querySelector(selector);
  const labels = { new: 'Новая', in_progress: 'В работе', done: 'Завершена', archived: 'В архиве' };
  let filter = 'all';
  let controller;
  let generation = 0;
  function showLogin() { $('#login-view').hidden = false; $('#inbox-view').hidden = true; $('#logout').hidden = true; $('#brief-list').replaceChildren(); }
  async function api(path, options = {}) {
    const response = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json', ...options.headers }, signal: options.signal || AbortSignal.timeout(20000) });
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 401) showLogin();
      throw new Error(data.error || 'Не удалось выполнить запрос.');
    }
    return data;
  }
  const element = (tag, text, className) => {
    const el = document.createElement(tag); el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  async function load() {
    const current = ++generation;
    controller?.abort(); controller = new AbortController();
    $('#admin-status').textContent = 'Загружаю заявки…';
    try {
      const data = await api('/api/admin/briefs?status=' + filter, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) });
      if (current !== generation) return;
      $('#login-view').hidden = true; $('#inbox-view').hidden = false; $('#logout').hidden = false;
      $('#inbox-totals').replaceChildren();
      for (const [status, label] of Object.entries(labels)) {
        const card = element('div', '', 'inbox-stat');
        card.append(element('strong', String(data.totals[status] || 0)), element('span', label));
        $('#inbox-totals').append(card);
      }
      $('#brief-list').replaceChildren();
      $('#empty-state').hidden = data.briefs.length > 0;
      for (const brief of data.briefs) {
        const card = element('article', '', 'brief-card');
        const top = element('div', '', 'brief-card-top');
        const date = new Date(brief.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'medium', timeStyle: 'short' });
        top.append(element('span', '#' + brief.id.slice(0, 8)), element('time', date + ' МСК'));
        card.append(top, element('h2', brief.name || 'Без имени'), element('p', brief.contact || 'Контакт не указан', 'brief-contact'), element('p', brief.services.join(' · ') || 'Тип проекта обсудить', 'brief-services'), element('p', brief.idea, 'brief-idea'), element('p', 'Срок: ' + brief.deadline, 'field-note'));
        const controls = element('div', '', 'brief-controls');
        const label = element('label', 'Статус', 'field');
        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Статус заявки ' + brief.id.slice(0, 8));
        for (const [value, text] of Object.entries(labels)) {
          const option = element('option', text); option.value = value; option.selected = brief.status === value; select.append(option);
        }
        const button = element('button', 'Сохранить', 'button');
        button.type = 'button';
        button.addEventListener('click', async () => {
          button.disabled = true;
          try { await api('/api/admin/briefs/' + brief.id, { method: 'PATCH', body: JSON.stringify({ status: select.value }) }); await load(); $('#admin-status').textContent = 'Статус сохранён.'; }
          catch (error) { $('#admin-status').textContent = error.message; }
          finally { button.disabled = false; }
        });
        label.append(select); controls.append(label, button); card.append(controls); $('#brief-list').append(card);
      }
      $('#list-note').textContent = data.briefs.length >= data.limit ? 'Показаны 200 последних заявок. Выберите статус, чтобы сузить список.' : '';
      $('#admin-status').textContent = '';
    } catch (error) { if (current === generation && error.name !== 'AbortError') $('#admin-status').textContent = error.message; }
  }
  $('#login-form').addEventListener('submit', async event => {
    event.preventDefault(); const button = event.currentTarget.querySelector('button'); button.disabled = true;
    try {
      await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: new FormData(event.currentTarget).get('password') }) });
      event.currentTarget.reset(); await load();
    } catch (error) { $('#admin-status').textContent = error.message; }
    finally { button.disabled = false; }
  });
  $('#logout').addEventListener('click', async () => {
    try { await api('/api/admin/logout', { method: 'POST', body: '{}' }); controller?.abort(); generation++; showLogin(); $('#admin-status').textContent = 'Вы вышли из панели.'; }
    catch (error) { $('#admin-status').textContent = error.message; }
  });
  $('#refresh').addEventListener('click', load);
  document.querySelectorAll('[data-status]').forEach(button => button.addEventListener('click', () => {
    filter = button.dataset.status;
    document.querySelectorAll('[data-status]').forEach(item => { item.classList.toggle('active', item === button); item.setAttribute('aria-pressed', String(item === button)); });
    load();
  }));
  load();
})();
