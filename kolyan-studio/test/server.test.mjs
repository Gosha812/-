import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from '../server.mjs';
import { createStore } from '../store.mjs';
const brief = { name: 'Проверка', contact: '', services: ['Сайт'], idea: 'Нужен сайт для вымышленного проекта.', deadline: 'Пока обсуждаю идею' };
async function start(env) {
  const app = await createApplication({ env });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  return { ...app, origin, async request(path, { method = 'GET', data, headers = {} } = {}) {
    return fetch(origin + path, { method, headers: { ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: data === undefined ? undefined : JSON.stringify(data) });
  } };
}
test('request workflow: persistence, access control, retries and status changes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kolyan-test-'));
  const env = { SQLITE_PATH: join(dir, 'test.sqlite'), ADMIN_PASSWORD: randomBytes(24).toString('hex'), SESSION_SECRET: randomBytes(32).toString('hex') };
  let app = await start(env);
  try {
    assert.equal((await app.request('/healthz')).status, 200);
    assert.equal((await app.request('/api/admin/briefs')).status, 401);
    assert.equal((await app.request('/.env')).status, 404);
    assert.equal((await app.request('/assets/../../server.mjs')).status, 404);
    assert.equal((await app.request('/admin')).headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal((await app.request('/api/briefs', { method: 'POST', data: { ...brief, idea: ' ' }, headers: { 'Idempotency-Key': randomUUID() } })).status, 400);
    assert.equal((await app.request('/api/briefs', { method: 'POST', data: brief, headers: { Origin: 'https://other.invalid', 'Idempotency-Key': randomUUID() } })).status, 403);
    assert.equal((await app.request('/api/briefs', { method: 'POST', data: { ...brief, services: ['Unknown'] }, headers: { 'Idempotency-Key': randomUUID() } })).status, 400);
    const download = await app.request('/api/brief/download', { method: 'POST', data: brief });
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition'), /attachment/);
    assert.match(await download.text(), /Нужен сайт для вымышленного проекта/);
    assert.equal((await app.store.query('SELECT COUNT(*) AS count FROM briefs')).rows[0].count, 0);
    const key = randomUUID();
    const maliciousName = "<img src=x onerror=alert(1)> '; DROP TABLE briefs;--";
    const input = { ...brief, name: maliciousName };
    const response = await app.request('/api/briefs', { method: 'POST', data: input, headers: { 'Idempotency-Key': key } });
    assert.equal(response.status, 201);
    const receipt = await response.json();
    assert.equal(receipt.status, 'new'); assert.ok(receipt.token); assert.equal('idea' in receipt, false);
    const repeats = await Promise.all(Array.from({ length: 3 }, () => app.request('/api/briefs', { method: 'POST', data: input, headers: { 'Idempotency-Key': key } })));
    for (const repeat of repeats) { assert.equal(repeat.status, 200); assert.deepEqual(await repeat.json(), receipt); }
    assert.equal((await app.request('/api/briefs', { method: 'POST', data: brief, headers: { 'Idempotency-Key': key } })).status, 409);
    assert.equal(Number((await app.store.query('SELECT COUNT(*) AS count FROM briefs')).rows[0].count), 1);
    assert.equal((await app.request(`/api/briefs/${receipt.id}/status`)).status, 404);
    assert.equal((await app.request(`/api/briefs/${receipt.id}/status`, { headers: { Authorization: 'Bearer wrong-token' } })).status, 404);
    const login = await app.request('/api/admin/login', { method: 'POST', data: { password: env.ADMIN_PASSWORD } });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    const list = await (await app.request('/api/admin/briefs', { headers: { Cookie: cookie } })).json();
    assert.equal(list.briefs.length, 1); assert.equal(list.briefs[0].name, maliciousName); assert.equal(list.totals.new, 1); assert.equal('receipt_hash' in list.briefs[0], false);
    assert.equal((await app.request('/api/admin/briefs/' + receipt.id, { method: 'PATCH', data: { status: 'in_progress' }, headers: { Cookie: cookie, Origin: app.origin } })).status, 200);
    const status = await (await app.request(`/api/briefs/${receipt.id}/status`, { headers: { Authorization: 'Bearer ' + receipt.token } })).json();
    assert.equal(status.status, 'in_progress'); assert.equal('name' in status, false); assert.equal('contact' in status, false);
    assert.equal((await app.request('/api/admin/briefs', { headers: { Cookie: cookie + 'corrupted' } })).status, 401);
    const filtered = await (await app.request('/api/admin/briefs?status=done', { headers: { Cookie: cookie } })).json();
    assert.equal(filtered.briefs.length, 0);
    await app.close(); app = await start(env);
    const restored = await (await app.request(`/api/briefs/${receipt.id}/status`, { headers: { Authorization: 'Bearer ' + receipt.token } })).json();
    assert.equal(restored.status, 'in_progress');
    assert.equal((await app.request('/api/admin/briefs', { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await app.request('/api/briefs', { method: 'POST', data: input, headers: { 'Idempotency-Key': key } })).status, 200);
  } finally { await app.close(); await rm(dir, { recursive: true, force: true }); }
});
test('production refuses ephemeral data, weak secrets and unavailable admin', async () => {
  await assert.rejects(() => createStore({ NODE_ENV: 'production' }), /requires DATABASE_URL/);
  await assert.rejects(() => createApplication({ env: { NODE_ENV: 'production' } }), /requires ADMIN_PASSWORD/);
  await assert.rejects(() => createApplication({ env: { ADMIN_PASSWORD: 'short' } }), /at least 16/);
  const app = await start({ SQLITE_PATH: ':memory:' });
  try {
    assert.equal((await (await app.request('/api/config')).json()).acceptingBriefs, false);
    assert.equal((await app.request('/api/briefs', { method: 'POST', data: brief })).status, 503);
    assert.equal((await app.request('/api/admin/login', { method: 'POST', data: { password: '' } })).status, 401);
  } finally { await app.close(); }
});
test('large bodies and repeated login attempts are rejected', async () => {
  const app = await start({ SQLITE_PATH: ':memory:', ADMIN_PASSWORD: randomBytes(24).toString('hex') });
  try {
    assert.equal((await app.request('/api/brief/download', { method: 'POST', data: { ...brief, idea: 'a'.repeat(20000) } })).status, 413);
    for (let i = 0; i < 8; i++) assert.equal((await app.request('/api/admin/login', { method: 'POST', data: { password: 'wrong' } })).status, 401);
    assert.equal((await app.request('/api/admin/login', { method: 'POST', data: { password: 'wrong' } })).status, 429);
  } finally { await app.close(); }
});
