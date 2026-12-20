import { PrismaClient } from '@prisma/client';

const isDebug =
    process.env.DEBUG_MODE === 'true' ||
    process.env.PRISMA_LOG_QUERIES === 'true' ||
    process.env.NODE_ENV !== 'production';

const prisma = new PrismaClient({
    log: isDebug
        ? [
            { emit: 'event', level: 'query' },
            { emit: 'event', level: 'warn' },
            { emit: 'event', level: 'error' },
        ]
        : [{ emit: 'event', level: 'error' }],
});

if (isDebug) {
    prisma.$on('query', (e) => {
        console.log('[PRISMA:DEBUG:QUERY]', {
            timestamp: new Date().toISOString(),
            durationMs: e.duration,
            query: e.query,
            params: e.params,
        });
    });

    prisma.$on('warn', (e) => {
        console.warn('[PRISMA:DEBUG:WARN]', e.message);
    });
}

prisma.$on('error', (e) => {
    if (process.env.NODE_ENV === 'production') {
        console.error(
            JSON.stringify({
                level: 'error',
                source: 'prisma',
                timestamp: new Date().toISOString(),
                message: e.message,
            })
        );
    } else {
        console.error('[PRISMA:ERROR]', e);
    }
});

export default prisma;