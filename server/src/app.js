import express from 'express';
import cors from 'cors';
import routes from './routes/index.js';
import debugMiddleware from './middlewares/debug.middleware.js';
import errorHandler from './middlewares/error.middleware.js';

const app = express();

if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
    app.disable('x-powered-by');
}

app.use(cors({ origin: process.env.CLIENT_URL || '*' }));
app.use(express.json({ limit: '1mb' }));
app.use(debugMiddleware);

app.use('/api', routes);

app.get('/', (req, res) => {
    res.send('API is running...');
});

app.use((req, res) => {
    res.status(404).json({
        success: false,
        requestId: req.requestId,
        message: `Route not found: ${req.method} ${req.originalUrl}`,
    });
});

app.use(errorHandler);

export default app;