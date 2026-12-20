import { Router } from 'express';
import prisma from '../config/db.js';

const router = Router();

router.get('/', async (req, res, next) => {
    try {
        const sessions = await prisma.session.findMany({
            orderBy: { createdAt: 'desc' },
            take: 50,
            include: {
                setupConfig: {
                    select: {
                        routerBrand: true,
                        pppoeUsername: true,
                        wifiSsid: true,
                        setupStatus: true,
                        updatedAt: true,
                    },
                },
                _count: {
                    select: { logs: true },
                },
            },
        });

        res.json({ ok: true, count: sessions.length, sessions });
    } catch (error) {
        next(error);
    }
});

router.get('/:sessionCode/audit', async (req, res, next) => {
    try {
        const { sessionCode } = req.params;

        const session = await prisma.session.findUnique({
            where: { sessionCode },
            include: {
                setupConfig: true,
                logs: {
                    orderBy: { createdAt: 'asc' },
                },
            },
        });

        if (!session) {
            return res.status(404).json({ ok: false, message: 'Session not found' });
        }

        res.json({ ok: true, session });
    } catch (error) {
        next(error);
    }
});

export default router;