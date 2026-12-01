import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config();

import express from 'express';
import cors from 'cors';
import { pool, query } from './src/db.js';
import { transporter, sendMail } from './services/emailService.js';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import storeRoutes from './routes/store.js';
import paymentRoutes from './routes/payments.js';
import uploadRoutes, { productUploadDirectory } from './routes/uploads.js';
import aiRoutes from './routes/ai.js';

// Global error handlers to prevent silent crashes
process.on('uncaughtException', (err) => {
  console.error('CRITICAL Uncaught Exception:', err);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('CRITICAL Unhandled Rejection at:', promise, 'reason:', reason);
});

const app = express();
app.use(cors({
  origin: (origin, callback) => {
    // Allow all local dev origins and configured CLIENT_ORIGIN
    callback(null, true);
  },
  credentials: true
}));
app.use(express.json({ limit: '2mb', verify: (req, _res, buffer) => { req.rawBody = Buffer.from(buffer); } }));
app.use('/uploads/products', express.static(productUploadDirectory, { fallthrough: false, maxAge: '7d' }));

app.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    message: 'Torado eCommerce API is live and running on Render',
    endpoints: {
      health: '/api/health',
      products: '/api/store/products',
      categories: '/api/store/categories',
      banners: '/api/store/banners'
    }
  });
});

app.get('/api/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'unavailable', error: err.message });
  }
});

app.get('/api/test-email', async (req, res) => {
  try {
    const targetEmail = req.query.to || 'akshkumbhani2@gmail.com';
    const usingBrevo = Boolean(process.env.BREVO_API_KEY);
    const sent = await sendMail({
      to: targetEmail,
      onlyRecipient: true,
      subject: 'Torado Email Diagnostics Test',
      html: '<p>This email confirms your Torado email service is connected and sending correctly.</p>',
      text: 'This email confirms your Torado email service is connected and sending correctly.'
    });
    let smtpVerify = null;
    if (!usingBrevo && !sent) {
      smtpVerify = await new Promise((resolve) => {
        transporter.verify((err) => resolve(err ? { success: false, error: err.message } : { success: true }));
      });
    }
    res.json({
      transport: usingBrevo ? 'brevo-https' : 'smtp',
      sent,
      sentTo: targetEmail,
      smtpVerify
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api', storeRoutes);
app.use('/api/uploads', uploadRoutes);

app.use((err, _req, res, _next) => {
  console.error('Server error:', err.message);
  res.status(err.status || 500).json({ message: err.expose ? err.message : 'Something went wrong. Please try again.' });
});

const port = Number(process.env.PORT || 3000);
const host = '0.0.0.0';
const server = app.listen(port, host, () => console.log(`Torado API listening on ${host}:${port}`));

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use by another process. Please close it first.`);
  } else {
    console.error('Server failed to start:', err);
  }
  process.exit(1);
});

process.on('SIGINT', async () => {
  await pool.end();
  process.exit(0);
});
