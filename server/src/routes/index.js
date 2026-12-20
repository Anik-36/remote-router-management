import express from 'express';
import prisma from '../config/db.js';
import { emitDebugAware } from '../config/socket.js';

const router = express.Router();

router.get('/health', (req, res) => {
    res.json({
        success: true,
        env: process.env.NODE_ENV || 'development',
        debugMode:
            process.env.DEBUG_MODE === 'true' || process.env.NODE_ENV !== 'production',
        requestId: req.requestId,
        uptimeSec: Math.floor(process.uptime()),
    });
});

router.get('/users', async (req, res, next) => {
    try {
        const users = await prisma.user.findMany({
            orderBy: { createdAt: 'desc' },
        });
        res.json({ success: true, count: users.length, data: users });
    } catch (error) {
        next(error);
    }
});

router.post('/users', async (req, res, next) => {
    try {
        const { name, email } = req.body || {};
        const newUser = await prisma.user.create({
            data: { name, email },
        });

        emitDebugAware('user_created', newUser);
        res.status(201).json({ success: true, data: newUser });
    } catch (error) {
        next(error);
    }
});

export default router;