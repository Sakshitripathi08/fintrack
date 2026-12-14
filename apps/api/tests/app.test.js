const request = require('supertest');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');

const SECRET = 'test-secret-with-enough-entropy';

function setup({ role = 'user' } = {}) {
  const pool = {
    query: jest.fn(async (sql) => {
      if (sql.includes('FROM users WHERE email')) {
        return { rows: [{ id: 1, name: 'Test User', email: 'test@example.com', role, password_hash: bcrypt.hashSync('password123', 4) }] };
      }
      return { rows: [{ id: 1, name: 'Test User', email: 'test@example.com', role }], rowCount: 1 };
    })
  };
  const cache = { get: jest.fn().mockResolvedValue(null), set: jest.fn(), del: jest.fn() };
  const app = createApp({ pool, cache, jwtSecret: SECRET });
  const token = jwt.sign({ id: 1, role }, SECRET);
  return { app, pool, cache, token };
}

describe('FinTrack API', () => {
  test('health endpoint is public', async () => {
    await request(createApp({ pool: {}, cache: {}, jwtSecret: SECRET }))
      .get('/api/health').expect(200, { status: 'ok' });
  });

  test('registration creates only a regular user and hashes the password', async () => {
    const { app, pool } = setup();
    const response = await request(app).post('/api/auth/register').send({
      name: ' Test User ', email: 'TEST@example.com', password: 'password123', role: 'admin'
    }).expect(201);
    expect(response.body.user.role).toBe('user');
    expect(pool.query.mock.calls[0][1][2]).not.toBe('password123');
    expect(pool.query.mock.calls[0][1][3]).toBe('user');
  });

  test('rejects invalid registration details', async () => {
    const { app, pool } = setup();
    await request(app).post('/api/auth/register')
      .send({ name: 'A', email: 'bad', password: '123' }).expect(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('login returns a signed token for valid credentials', async () => {
    const { app } = setup();
    const response = await request(app).post('/api/auth/login')
      .send({ email: 'test@example.com', password: 'password123' }).expect(200);
    expect(jwt.verify(response.body.token, SECRET).id).toBe(1);
    expect(response.body.user).not.toHaveProperty('password_hash');
  });

  test('protects transactions from unauthenticated requests', async () => {
    const { app, pool } = setup();
    await request(app).get('/api/transactions').expect(401);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('rejects invalid transaction data', async () => {
    const { app, pool, token } = setup();
    await request(app).post('/api/transactions').set('Authorization', `Bearer ${token}`)
      .send({ amount: -1, type: 'expense', category: 'Food' }).expect(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('clears cached analytics after a transaction is created', async () => {
    const { app, cache, token } = setup();
    await request(app).post('/api/transactions').set('Authorization', `Bearer ${token}`)
      .send({ amount: 12.5, type: 'expense', category: 'Food' }).expect(201);
    expect(cache.del).toHaveBeenCalledWith(expect.stringMatching(/^analytics:1:\d{4}-\d{2}$/));
  });

  test('denies role changes to non-admin users', async () => {
    const { app, pool, token } = setup({ role: 'user' });
    await request(app).patch('/api/users/2/role').set('Authorization', `Bearer ${token}`)
      .send({ role: 'manager' }).expect(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('allows admins to change a role', async () => {
    const { app, pool, token } = setup({ role: 'admin' });
    const response = await request(app).patch('/api/users/2/role')
      .set('Authorization', `Bearer ${token}`).send({ role: 'manager' }).expect(200);
    expect(response.body.user.role).toBe('admin');
    expect(pool.query.mock.calls[0][1]).toEqual(['manager', '2']);
  });
});
