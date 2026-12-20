import 'dotenv/config';
import http from 'http';
import app from './app.js';
import prisma from './config/db.js';
import { initSocket } from './config/socket.js';

const PORT = Number(process.env.PORT) || 4000;
const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const isDebug = process.env.DEBUG_MODE === 'true' || !isProduction;
const isPrismaQueryLog = process.env.PRISMA_LOG_QUERIES === 'true';

const server = http.createServer(app);
const io = initSocket(server);

const logStartup = (message, meta = null) => {
    if (isProduction) {
        console.log(JSON.stringify({ level: 'info', message, ...(meta && { meta }) }));
    } else {
        console.log(message, meta || '');
    }
};

const startServer = async () => {
    try {
        await prisma.$connect();
        logStartup('PostgreSQL connected via Prisma', {
            nodeEnv,
            debugMode: isDebug,
            prismaLogQueries: isPrismaQueryLog,
            clientUrl: process.env.CLIENT_URL || 'http://localhost:3000',
        });

        server.listen(PORT, () => {
            logStartup(`Server listening on http://localhost:${PORT}`);
        });
    } catch (error) {
        console.error('[BOOT:ERROR]', isProduction ? error.message : error);
        await prisma.$disconnect();
        process.exit(1);
    }
};

const shutdown = async (signal) => {
    logStartup(`Received ${signal}, shutting down gracefully...`);

    if (io) {
        io.close();
    }

    server.close(async () => {
        try {
            await prisma.$disconnect();
            process.exit(0);
        } catch (err) {
            console.error('[SHUTDOWN:ERROR]', err.message);
            process.exit(1);
        }
    });

    setTimeout(() => {
        process.exit(1);
    }, 10000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
    console.error('[PROCESS:UNHANDLED_REJECTION]', isProduction ? String(reason) : reason);
});
process.on('uncaughtException', (error) => {
    console.error('[PROCESS:UNHANDLED_REJECTION_OR_EXCEPTION]', isProduction ? error.message : error);
    shutdown('uncaughtException');
});

startServer();