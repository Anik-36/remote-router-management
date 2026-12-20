import prisma from '../config/db.js';

const isProduction = process.env.NODE_ENV === 'production';
const isDebug = process.env.DEBUG_MODE === 'true' || !isProduction;

export const writeAuditLog = async ({
    sessionCode,
    sessionId = null,
    type,
    actor = 'SYSTEM',
    payload = {},
}) => {
    const entry = {
        ts: new Date().toISOString(),
        sessionCode: sessionCode || null,
        actor,
        type,
        payload,
    };

    if (isDebug) {
        if (isProduction) {
            console.log(JSON.stringify({ level: 'audit', ...entry }));
        } else {
            console.log(`[AUDIT] ${entry.ts} | ${actor} | ${sessionCode || '-'} | ${type}`, payload);
        }
    }

    try {
        let resolvedSessionId = sessionId;

        if (!resolvedSessionId && sessionCode) {
            const session = await prisma.session.findUnique({
                where: { sessionCode },
                select: { id: true },
            });
            resolvedSessionId = session?.id || null;
        }

        if (!resolvedSessionId) {
            return null;
        }

        return await prisma.diagnosticLog.create({
            data: {
                sessionId: resolvedSessionId,
                type: `AUDIT_${type}`,
                payload: {
                    actor,
                    ...(payload ?? {}),
                },
            },
        });
    } catch (error) {
        console.error('[AUDIT:WRITE_ERROR]', isProduction ? error.message : error);
        return null;
    }
};