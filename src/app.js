import express from 'express';
import analyticsRoutes from './routes/analytics.routes.js';
import authRoutes from './routes/auth.routes.js';
import budgetsRoutes from './routes/budgets.routes.js';
import categoriesRoutes from './routes/categories.routes.js';
import healthRoutes from './routes/health.routes.js';
import incomesRoutes from './routes/incomes.routes.js';
import investmentsRoutes from './routes/investments.routes.js';
import reportsRoutes from './routes/reports.routes.js';
import stocksRoutes from './routes/stocks.routes.js';
import transactionsRoutes from './routes/transactions.routes.js';
import usersRoutes from './routes/users.routes.js';
import { attachRequestContext, corsMiddleware } from './middleware/security.js';
import { sendError } from './utils/errors.js';

const app = express();

app.disable('x-powered-by');
app.use(attachRequestContext);
app.use(corsMiddleware);
app.use(express.json({ limit: '256kb' }));

app.get('/', (req, res) => {
  return res.status(200).type('text/plain').send('Finora Backend API');
});

// Versioned API v1
app.use('/api/v1/health', healthRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', usersRoutes);
app.use('/api/v1/analytics', analyticsRoutes);
app.use('/api/v1/categories', categoriesRoutes);
app.use('/api/v1/incomes', incomesRoutes);
app.use('/api/v1/transactions', transactionsRoutes);
app.use('/api/v1/budgets', budgetsRoutes);
app.use('/api/v1/stocks', stocksRoutes);
app.use('/api/v1/investments', investmentsRoutes);
app.use('/api/v1/reports', reportsRoutes);

// Legacy health route alias
app.use('/api/health', healthRoutes);

// 404 fallback
app.use((req, res) => {
  return sendError(res, 404, 'NOT_FOUND', `Route not found: ${req.method} ${req.path}`);
});

// Safe global error handler (never leaks stack traces or DB internals)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = Number(err?.status) || 500;
  const code = err?.code || (status === 400 ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR');
  const message =
    status >= 500 ? 'An unexpected server error occurred.' : err.message || 'Request failed.';
  return sendError(res, status, code, message);
});

export default app;
