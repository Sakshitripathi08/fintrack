const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const roles = new Set(['user', 'manager', 'admin']);

function createApp({ pool, cache, jwtSecret }) {
  if (!pool || !cache || !jwtSecret) {
    throw new Error('pool, cache, and jwtSecret are required');
  }

  const app = express();
  app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
  app.use(express.json({ limit: '20kb' }));

  const authenticate = (req, res, next) => {
    const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    try {
      req.user = jwt.verify(token, jwtSecret);
      return next();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
  };

  const allowRoles = (...allowed) => (req, res, next) => {
    if (!allowed.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions' });
    return next();
  };

  const invalidateAnalytics = (userId, month) => cache.del(`analytics:${userId}:${month}`);

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  app.post('/api/auth/register', async (req, res, next) => {
    try {
      const { name, email, password } = req.body;
      if (typeof name !== 'string' || name.trim().length < 1 ||
          typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          typeof password !== 'string' || password.length < 8) {
        return res.status(400).json({ error: 'Name, valid email, and password (8+ characters) are required' });
      }
      const passwordHash = await bcrypt.hash(password, 12);
      const result = await pool.query(
        'INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, role',
        [name.trim(), email.toLowerCase(), passwordHash, 'user']
      );
      return res.status(201).json({ user: result.rows[0] });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'Email is already registered' });
      return next(error);
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const { email, password } = req.body;
      if (typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: 'Email and password are required' });
      }
      const result = await pool.query(
        'SELECT id, name, email, password_hash, role FROM users WHERE email = $1',
        [email.toLowerCase()]
      );
      const user = result.rows[0];
      if (!user || !(await bcrypt.compare(password, user.password_hash))) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }
      const token = jwt.sign(
        { id: user.id, name: user.name, email: user.email, role: user.role },
        jwtSecret,
        { expiresIn: '12h' }
      );
      return res.json({
        token,
        user: { id: user.id, name: user.name, email: user.email, role: user.role }
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/api/transactions', authenticate, async (req, res, next) => {
    try {
      const result = await pool.query(
        'SELECT id, amount, type, category, description, occurred_on FROM transactions WHERE user_id = $1 ORDER BY occurred_on DESC, id DESC LIMIT 200',
        [req.user.id]
      );
      return res.json({ transactions: result.rows });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/api/transactions', authenticate, async (req, res, next) => {
    try {
      const { amount, type, category, description = '', occurredOn } = req.body;
      const parsedAmount = Number(amount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 ||
          !['income', 'expense'].includes(type) ||
          typeof category !== 'string' || !category.trim() ||
          typeof description !== 'string' || description.length > 200 ||
          (occurredOn && !/^\d{4}-\d{2}-\d{2}$/.test(occurredOn))) {
        return res.status(400).json({ error: 'A positive amount, type, category, description, and valid date are required' });
      }
      const result = await pool.query(
        `INSERT INTO transactions (user_id, amount, type, category, description, occurred_on)
         VALUES ($1, $2, $3, $4, $5, COALESCE($6::date, CURRENT_DATE))
         RETURNING id, amount, type, category, description, occurred_on`,
        [req.user.id, parsedAmount, type, category.trim(), description.trim(), occurredOn || null]
      );
      await invalidateAnalytics(req.user.id, (occurredOn || new Date().toISOString().slice(0, 10)).slice(0, 7));
      return res.status(201).json({ transaction: result.rows[0] });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/api/budgets', authenticate, async (req, res, next) => {
    try {
      const month = req.query.month || new Date().toISOString().slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: 'Month must use YYYY-MM format' });
      const result = await pool.query(
        'SELECT id, category, amount, month FROM budgets WHERE user_id = $1 AND month = $2::date ORDER BY category',
        [req.user.id, `${month}-01`]
      );
      return res.json({ budgets: result.rows });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/api/budgets', authenticate, async (req, res, next) => {
    try {
      const { category, amount, month } = req.body;
      const parsedAmount = Number(amount);
      if (typeof category !== 'string' || !category.trim() || !Number.isFinite(parsedAmount) ||
          parsedAmount <= 0 || !/^\d{4}-\d{2}$/.test(month || '')) {
        return res.status(400).json({ error: 'Category, positive amount, and month (YYYY-MM) are required' });
      }
      const result = await pool.query(
        `INSERT INTO budgets (user_id, category, amount, month)
         VALUES ($1, $2, $3, $4::date)
         ON CONFLICT (user_id, category, month) DO UPDATE SET amount = EXCLUDED.amount
         RETURNING id, category, amount, month`,
        [req.user.id, category.trim(), parsedAmount, `${month}-01`]
      );
      await invalidateAnalytics(req.user.id, month);
      return res.status(201).json({ budget: result.rows[0] });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/api/analytics/monthly', authenticate, async (req, res, next) => {
    try {
      const month = req.query.month || new Date().toISOString().slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: 'Month must use YYYY-MM format' });
      const key = `analytics:${req.user.id}:${month}`;
      const cached = await cache.get(key);
      if (cached) return res.json(JSON.parse(cached));
      const result = await pool.query(
        `WITH period_transactions AS (
           SELECT type, category, amount
           FROM transactions
           WHERE user_id = $1 AND occurred_on >= $2::date
             AND occurred_on < ($2::date + INTERVAL '1 month')
         ), category_totals AS (
           SELECT category, SUM(amount)::numeric(12, 2) AS total
           FROM period_transactions
           WHERE type = 'expense'
           GROUP BY category
         ), daily_totals AS (
           SELECT occurred_on AS day,
             COALESCE(SUM(amount) FILTER (WHERE type = 'income'), 0)::numeric(12, 2) AS income,
             COALESCE(SUM(amount) FILTER (WHERE type = 'expense'), 0)::numeric(12, 2) AS expenses
           FROM transactions
           WHERE user_id = $1 AND occurred_on >= $2::date
             AND occurred_on < ($2::date + INTERVAL '1 month')
           GROUP BY occurred_on
         )
         SELECT
           COALESCE((SELECT SUM(amount) FROM period_transactions WHERE type = 'income'), 0) AS income,
           COALESCE((SELECT SUM(amount) FROM period_transactions WHERE type = 'expense'), 0) AS expenses,
           COALESCE((SELECT json_agg(json_build_object('category', category, 'total', total)
             ORDER BY total DESC) FROM category_totals), '[]'::json) AS categories,
           COALESCE((SELECT json_agg(json_build_object('day', to_char(day, 'DD'), 'income', income, 'expenses', expenses)
             ORDER BY day) FROM daily_totals), '[]'::json) AS daily`,
        [req.user.id, `${month}-01`]
      );
      const payload = { month, ...result.rows[0] };
      await cache.set(key, JSON.stringify(payload), { EX: 300 });
      return res.json(payload);
    } catch (error) {
      return next(error);
    }
  });

  app.patch('/api/users/:id/role', authenticate, allowRoles('admin'), async (req, res, next) => {
    try {
      const { role } = req.body;
      if (!roles.has(role)) return res.status(400).json({ error: 'Role must be user, manager, or admin' });
      const result = await pool.query(
        'UPDATE users SET role = $1 WHERE id = $2 RETURNING id, name, email, role',
        [role, req.params.id]
      );
      if (!result.rowCount) return res.status(404).json({ error: 'User not found' });
      return res.json({ user: result.rows[0] });
    } catch (error) {
      return next(error);
    }
  });

  app.use((error, req, res, next) => {
    console.error(error);
    if (res.headersSent) return next(error);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
