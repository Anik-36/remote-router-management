import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const isProduction = process.env.NODE_ENV === 'production';
const isDebug = process.env.DEBUG_MODE === 'true' || !isProduction;
const logQueries = process.env.PRISMA_LOG_QUERIES === 'true';

const prisma = new PrismaClient({
    log: logQueries
        ? [
            { emit: 'event', level: 'query' },
            { emit: 'stdout', level: 'warn' },
            { emit: 'stdout', level: 'error' },
        ]
        : isDebug
            ? [
                { emit: 'stdout', level: 'warn' },
                { emit: 'stdout', level: 'error' },
            ]
            : [{ emit: 'stdout', level: 'error' }],
});

if (logQueries) {
    prisma.$on('query', (event) => {
        if (isProduction) {
            console.log(
                JSON.stringify({
                    level: 'prisma_query',
                    durationMs: event.duration,
                    query: event.query,
                    params: event.params,
                })
            );
        } else {
            console.log(`[PRISMA:${event.duration}ms] ${event.query} | params=${event.params}`);
        }
    });
}

export default prisma;