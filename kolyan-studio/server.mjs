import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const publicRoot = resolve(root, 'public');
export const services = ['Сайт', 'Telegram-бот', 'Mini App', 'Автоматизация'];
export const deadlines = ['Пока обсуждаю идею', 'В течение месяца', 'За 1–3 месяца', 'Есть конкретная дата'];
export const statusLabels = { new: 'Новая', in_progress: 'В работе', done: 'Завершена', archived: 'В архиве' };
const hash = text => createHash('sha256').update(text).digest('hex');
const equal = (a, b) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

export function validateBrief(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Не удалось прочитать бриф.');
  function field(key, max, min = 0) {
    const raw = input[key] ?? '';
    if (typeof raw !== 'string') throw new HttpError(400, 'Проверьте поля формы.');
    const text = raw.trim();
    if (text.length < min || text.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) throw new HttpError(400, 'Проверьте длину полей. Описание — от 10 до 4000 символов.');
    return text;
  }
  const chosen = input.services ?? [];
  if (!Array.isArray(chosen) || chosen.length > 4 || chosen.some(s => !services.includes(s))) throw new HttpError(400, 'Выберите тип проекта из списка.');
  const deadline = field('deadline', 80) || deadlines[0];
  if (!deadlines.includes(deadline)) throw new HttpError(400, 'Выберите срок из списка.');
  return { name: field('name', 80), contact: field('contact', 200), services: [...new Set(chosen)], idea: field('idea', 4000, 10), deadline };
}

function briefText(brief) {
  return '\ufeff' + [
    'БРИФ НА ПРОЕКТ', `Дата: ${new Date().toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })}`, '',
    `Имя / псевдоним: ${brief.name || 'Не указано'}`, `Контакт: ${brief.contact || 'Не указан'}`,
    `Тип проекта: ${brief.services.join(', ') || 'Обсудить'}`, `Срок: ${brief.deadline}`, '',
    'ЗАДАЧА', brief.idea, '',
    'Бриф сформирован сервером. Скачивание файла не создаёт заявку.',
    'Чтобы сохранить заявку в панели студии, нажмите «Отправить заявку» на сайте.'
  ].join('\n');
}

export async function createApplication({ env = process.env, store: suppliedStore } = {}) {
  if (env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length < 16) throw new Error('ADMIN_PASSWORD must contain at least 16 characters.');
  if ((env.RENDER || env.NODE_ENV === 'production') && (!env.ADMIN_PASSWORD || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32)) {
    throw new Error('Production requires ADMIN_PASSWORD and SESSION_SECRET.');
  }
  const store = suppliedStore || await createStore(env);
  const secret = env.SESSION_SECRET || randomBytes(32).toString('hex');
  const secure = Boolean(env.RENDER || env.NODE_ENV === 'production');
  const cookieName = secure ? '__Host-studio_admin' : 'studio_admin';
  const limits = new Map();
  const failedLogins = new Map();
  function limit(map, key, max, windowMs) {
    const now = Date.now();
    for (const [k, item] of map) if (now > item.until) map.delete(k);
    const item = map.get(key) || { count: 0, until: now + windowMs };
    if (item.count >= max || map.size > 20000) throw new HttpError(429, 'Слишком много попыток. Попробуйте позже.');
    item.count++; map.set(key, item);
  }
  function session() {
    const value = Buffer.from(JSON.stringify({ expires: Date.now() + 8 * 60 * 60 * 1000, nonce: randomBytes(16).toString('hex') })).toString('base64url');
    return value + '.' + createHmac('sha256', secret).update(value).digest('base64url');
  }
  function authorized(req) {
    const value = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    if (!value || value.length > 1024) return false;
    const [payload, signature, extra] = value.split('.');
    if (!payload || !signature || extra) return false;
    if (!equal(signature, createHmac('sha256', secret).update(payload).digest('base64url'))) return false;
    try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).expires > Date.now(); } catch { return false; }
  }
  const requireAdmin = req => { if (!authorized(req)) throw new HttpError(401, 'Войдите в панель управления.'); };
  const cookie = (value, maxAge) => `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  const json = (res, status, data, extra = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
    res.end(JSON.stringify(data));
  };
  async function body(req) {
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') throw new HttpError(415, 'Ожидается JSON.');
    if (Number(req.headers['content-length'] || 0) > 16000) throw new HttpError(413, 'Слишком большой запрос.');
    let size = 0; const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16000) throw new HttpError(413, 'Слишком большой запрос.');
      chunks.push(chunk);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Не удалось прочитать JSON.'); }
  }
  function sameOrigin(req) {
    if (!req.headers.origin) return;
    const expected = env.PUBLIC_BASE_URL || `${secure ? 'https' : 'http'}://${req.headers.host}`;
    if (req.headers.origin !== new URL(expected).origin) throw new HttpError(403, 'Запрос с другого сайта отклонён.');
  }
  async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const method = req.method;
      const ip = secure ? String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').at(-1).trim() : req.socket.remoteAddress;
      if (!['GET', 'HEAD', 'POST', 'PATCH'].includes(method)) throw new HttpError(405, 'Метод не поддерживается.');
      if (['POST', 'PATCH'].includes(method)) sameOrigin(req);

      if (path === '/healthz' && method === 'GET') {
        await store.query('SELECT 1');
        return json(res, 200, { ok: true });
      }
      if (path === '/api/config' && method === 'GET') return json(res, 200, { services, deadlines, acceptingBriefs: Boolean(env.ADMIN_PASSWORD) });
      if (path === '/api/brief/download' && method === 'POST') {
        limit(limits, `download:${ip}`, 40, 10 * 60000);
        const brief = validateBrief(await body(req));
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': 'attachment; filename="project-brief.txt"', 'Cache-Control': 'no-store' });
        return res.end(briefText(brief));
      }
      if (path === '/api/briefs' && method === 'POST') {
        if (!env.ADMIN_PASSWORD) throw new HttpError(503, 'Приём заявок пока не подключён. Можно скачать бриф.');
        limit(limits, `brief:${ip}`, 20, 10 * 60000);
        const input = await body(req);
        const brief = validateBrief(input);
        if (input.website) throw new HttpError(400, 'Не удалось отправить форму.');
        const key = req.headers['idempotency-key'];
        if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(key)) throw new HttpError(400, 'Обновите страницу и попробуйте ещё раз.');
        const fingerprint = hash(JSON.stringify(brief));
        // A deterministic secret lets retries recover the same private receipt.
        const token = createHmac('sha256', secret).update(`receipt:${key}`).digest('base64url');
        const id = randomUUID(), now = new Date().toISOString();
        await store.query(`INSERT INTO briefs (id, receipt_hash, request_key, payload_hash, name, contact, services, idea, deadline, status, created_at, updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'new',$10,$10) ON CONFLICT (request_key) DO NOTHING`,
          [id, hash(token), key, fingerprint, brief.name, brief.contact, JSON.stringify(brief.services), brief.idea, brief.deadline, now]);
        const { rows } = await store.query('SELECT id, payload_hash, receipt_hash, status, created_at FROM briefs WHERE request_key=$1', [key]);
        const row = rows[0];
        if (!row || row.payload_hash !== fingerprint) throw new HttpError(409, 'Форма изменилась. Отправьте её заново.');
        if (!equal(row.receipt_hash, hash(token))) throw new HttpError(409, 'Обновите страницу перед повторной отправкой.');
        return json(res, row.id === id ? 201 : 200, { id: row.id, token, status: row.status, statusLabel: statusLabels[row.status], createdAt: row.created_at });
      }
      const receiptMatch = path.match(/^\/api\/briefs\/([a-f\d-]{36})\/status$/);
      if (receiptMatch && method === 'GET') {
        limit(limits, `status:${ip}`, 90, 10 * 60000);
        const token = req.headers.authorization?.replace(/^Bearer /, '');
        if (!token || token.length > 100) throw new HttpError(404, 'Заявка не найдена.');
        const { rows } = await store.query('SELECT id, receipt_hash, status, created_at, updated_at FROM briefs WHERE id=$1', [receiptMatch[1]]);
        const row = rows[0];
        if (!row || !equal(row.receipt_hash, hash(token))) throw new HttpError(404, 'Заявка не найдена.');
        return json(res, 200, { id: row.id, status: row.status, statusLabel: statusLabels[row.status], updatedAt: row.updated_at });
      }
      if (path === '/api/admin/login' && method === 'POST') {
        limit(failedLogins, `login:${ip}`, 8, 15 * 60000);
        const input = await body(req);
        if (!env.ADMIN_PASSWORD || typeof input.password !== 'string' || input.password.length > 512 || !equal(input.password, env.ADMIN_PASSWORD)) throw new HttpError(401, 'Неверный пароль.');
        failedLogins.delete(`login:${ip}`);
        return json(res, 200, { ok: true }, { 'Set-Cookie': cookie(session(), 8 * 3600) });
      }
      if (path === '/api/admin/logout' && method === 'POST') return json(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
      if (path === '/api/admin/briefs' && method === 'GET') {
        requireAdmin(req);
        const status = url.searchParams.get('status') || 'all';
        if (status !== 'all' && !Object.hasOwn(statusLabels, status)) throw new HttpError(400, 'Неизвестный статус.');
        const clauses = status === 'all' ? '' : ' WHERE status=$1';
        const { rows } = await store.query(`SELECT id, name, contact, services, idea, deadline, status, created_at, updated_at FROM briefs${clauses} ORDER BY created_at DESC LIMIT 200`, status === 'all' ? [] : [status]);
        const { rows: totals } = await store.query('SELECT status, COUNT(*) AS count FROM briefs GROUP BY status');
        return json(res, 200, { briefs: rows.map(row => ({ ...row, services: JSON.parse(row.services) })), totals: Object.fromEntries(totals.map(row => [row.status, Number(row.count)])), statusLabels, limit: 200 });
      }
      const adminMatch = path.match(/^\/api\/admin\/briefs\/([a-f\d-]{36})$/);
      if (adminMatch && method === 'PATCH') {
        requireAdmin(req);
        const input = await body(req);
        if (!Object.hasOwn(statusLabels, input.status)) throw new HttpError(400, 'Неизвестный статус.');
        const result = await store.query('UPDATE briefs SET status=$1, updated_at=$2 WHERE id=$3', [input.status, new Date().toISOString(), adminMatch[1]]);
        if (!result.rowCount) throw new HttpError(404, 'Заявка не найдена.');
        return json(res, 200, { ok: true, status: input.status });
      }
      if (path.startsWith('/api/')) throw new HttpError(404, 'Адрес не найден.');
      if (!['GET', 'HEAD'].includes(method)) throw new HttpError(405, 'Метод не поддерживается.');

      const relative = path === '/' ? 'index.html' : path === '/admin' || path === '/admin/' ? 'admin.html' : decodeURIComponent(path.slice(1));
      if (relative.split('/').some(part => part.startsWith('.'))) throw new HttpError(404, 'Адрес не найден.');
      const file = resolve(publicRoot, relative);
      if (!file.startsWith(publicRoot + sep)) throw new HttpError(404, 'Адрес не найден.');
      const info = await stat(file).catch(() => null);
      if (!info?.isFile()) throw new HttpError(404, 'Адрес не найден.');
      const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8' };
      const type = mime[extname(file)];
      if (!type) throw new HttpError(404, 'Адрес не найден.');
      if (relative === 'admin.html') res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      let bytes = await readFile(file);
      if (relative === 'index.html') bytes = Buffer.from(bytes.toString().replace('id="year">2026', `id="year">${new Date().getFullYear()}`));
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length, 'Cache-Control': extname(file) === '.html' ? 'no-store' : 'public, max-age=3600' });
      return res.end(method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      if (!error.status) console.error('Request failed:', error.code || error.name || 'Error');
      json(res, error.status || 503, { error: error.status ? error.message : 'Сервис временно недоступен. Попробуйте ещё раз.' });
    }
  }
  const server = createServer(handle);
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  return { server, store, async close() { await new Promise((resolve, reject) => server.listening ? server.close(error => error ? reject(error) : resolve()) : resolve()); if (!suppliedStore) await store.close(); } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const app = await createApplication();
    const port = Number(process.env.PORT || 3000);
    app.server.listen(port, '0.0.0.0', () => console.log(`Studio server listening on port ${port}.`));
    let stopping = false;
    const shutdown = async () => {
      if (stopping) return; stopping = true;
      const timer = setTimeout(() => process.exit(1), 10000); timer.unref();
      await app.close(); clearTimeout(timer);
    };
    process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
  } catch (error) {
    console.error('Startup failed:', error.code || (error.message.startsWith('Production requires') ? error.message : 'Check configuration and database availability.'));
    process.exitCode = 1;
  }
}
