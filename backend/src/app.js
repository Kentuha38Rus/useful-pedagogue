const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');

dotenv.config();

const { sequelize } = require('./models');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const childRoutes = require('./routes/childRoutes');
const courseRoutes = require('./routes/courseRoutes');
const groupRoutes = require('./routes/groupRoutes');
const scheduleRoutes = require('./routes/scheduleRoutes');
const platformRoutes = require('./routes/platformRoutes');
const errorHandler = require('./utils/errorHandler');
const logger = require('./utils/logger');
const requestContext = require('./middleware/requestContext');
const auditMiddleware = require('./middleware/auditMiddleware');

const isProd = process.env.NODE_ENV === 'production';

// ---- CORS ----
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const corsOptions = {
  origin: (origin, cb) => {
    if (!origin) return cb(null, !isProd);
    if (allowedOrigins.length === 0) {
      return cb(null, !isProd);
    }
    if (allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
  credentials: true,
  // X-Tenant-Id нужен платформенному админу для имперсонации
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Tenant-Id'],
};

const app = express();
const server = http.createServer(app);

app.set('trust proxy', 1);

// Socket.IO
const io = socketIo(server, {
  cors: {
    origin: allowedOrigins.length ? allowedOrigins : false,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  path: '/socket.io',
});
app.set('io', io);

// ---- Безопасность ----
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

app.use(cors(corsOptions));
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Единый request id и журнал действий. Аудит не влияет на ответы.
app.use(requestContext);
app.use(auditMiddleware);

app.use(morgan(isProd ? 'combined' : 'dev', {
  stream: { write: (msg) => logger.info(msg.trim()) },
}));

app.use('/api', rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests' },
}));

// ---- Health ----
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', uptime: process.uptime() });
});

// ---- Routes ----
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/children', childRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/schedule', scheduleRoutes);
app.use('/api/messages', require('./routes/messageRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/admin/inventory', require('./routes/adminInventoryRoutes'));
app.use('/api/admin/finance', require('./routes/adminFinanceRoutes'));
app.use('/api/training', require('./routes/trainingRoutes'));
app.use('/api/inventory', require('./routes/inventoryRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/platform', platformRoutes);   // ← NEW

// ---- Socket.IO ----
require('./sockets/chatSocket')(io);

// ---- Jobs ----
require('./jobs/reminderJob')(io);
const { registerRecurringLessonsJob } = require('./jobs/recurringLessonsJob');
registerRecurringLessonsJob();
require('./jobs/auditRetentionJob').start();

// ---- Error handler ----
app.use(errorHandler);

// ---- Start ----
const PORT = Number(process.env.PORT) || 5000;

const start = async () => {
  try {
    await sequelize.authenticate();
    logger.info('Database connection established');

    server.listen(PORT, '0.0.0.0', () => {
      logger.info(`Server running on port ${PORT} (env=${process.env.NODE_ENV})`);

      // Автоматически пересчитываем текущий месяц после деплоя:
      // старые месячные начисления заменяются расчётом по занятиям.
      if (process.env.FINANCE_AUTO_REBUILD !== 'false') {
        setTimeout(async () => {
          try {
            const {
              rebuildCurrentMonthFinance,
            } = require('./services/financeAutomationService');
            const result = await rebuildCurrentMonthFinance();
            logger.info(
              `[finance] current month rebuilt: groups=${result.groupsProcessed}, teachers=${result.teachersProcessed}`
            );
          } catch (error) {
            logger.error(
              `[finance] auto rebuild failed: ${error.stack || error.message}`
            );
          }
        }, 5000);
      }
    });
  } catch (err) {
    logger.error('Unable to start server:', err);
    process.exit(1);
  }
};

const shutdown = async (signal) => {
  logger.info(`Received ${signal}, shutting down...`);
  server.close(async () => {
    try { await sequelize.close(); } catch (_) {}
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start();