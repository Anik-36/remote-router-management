import express from 'express';
import cors from 'cors';
import sessionRoutes from './routes/sessionRoutes.js';
import speedtestRoutes from './routes/speedtestRoutes.js';

const app = express();

const clientUrl = process.env.CLIENT_URL || 'http://localhost:3000';
const allowedOrigins = clientUrl
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const isDebug = process.env.DEBUG_MODE === 'true' || process.env.NODE_ENV !== 'production';

app.set('trust proxy', 1);

app.use(
    cors({
        origin(origin, callback) {
            if (!origin || allowedOrigins.includes(origin)) {
                return callback(null, true);
            }
            return callback(new Error(`CORS blocked for origin: ${origin}`));
        },
        credentials: true,
    })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

if (isDebug) {
    app.use((req, res, next) => {
        const startedAt = Date.now();
        res.on('finish', () => {
            console.log(`[HTTP] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - startedAt}ms)`);
        });
        next();
    });
}

app.get('/api/health', (req, res) => {
    res.status(200).json({
        ok: true,
        service: 'remote-router-management-server',
        env: process.env.NODE_ENV || 'development',
        debugMode: isDebug,
        prismaLogQueries: process.env.PRISMA_LOG_QUERIES === 'true',
        timestamp: new Date().toISOString(),
    });
});

app.use('/api/sessions', sessionRoutes);
app.use('/api/speedtest', speedtestRoutes);

app.use((err, req, res, next) => {
    const statusCode = err.statusCode || 500;
    const isProduction = process.env.NODE_ENV === 'production';

    if (isDebug) {
        console.error('[EXPRESS:ERROR]', err);
    }

    res.status(statusCode).json({
        ok: false,
        message: isProduction ? 'Internal server error' : err.message,
    });
});

export default app;