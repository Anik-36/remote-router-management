import { Server } from 'socket.io';
import prisma from './db.js';

let ioInstance = null;

const isDebug = process.env.DEBUG_MODE === 'true' || process.env.NODE_ENV !== 'production';

const debugLog = (message, meta = null) => {
    if (isDebug) {
        console.log(`[SOCKET:DEBUG] ${message}`, meta || '');
    }
};

const generateSessionCode = () => String(Math.floor(100000 + Math.random() * 900000));

export const initSocket = (httpServer) => {
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:3000';
    const allowedOrigins = clientUrl
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

    ioInstance = new Server(httpServer, {
        cors: {
            origin: allowedOrigins,
            methods: ['GET', 'POST'],
            credentials: true,
        },
    });

    ioInstance.on('connection', (socket) => {
        debugLog('Client connected', { socketId: socket.id });

        // কাস্টমার অ্যাপ সেশন তৈরি করবে (TROUBLESHOOT বা NEW_ROUTER_SETUP)
        socket.on('customer:create_session', async (payload = {}, callback) => {
            try {
                const sessionCode = generateSessionCode();
                const type = payload.type === 'NEW_ROUTER_SETUP' ? 'NEW_ROUTER_SETUP' : 'TROUBLESHOOT';

                const session = await prisma.session.create({
                    data: {
                        sessionCode,
                        type,
                        status: 'WAITING',
                        customerName: payload.customerName || null,
                        customerPhone: payload.customerPhone || null,
                        gatewayIp: payload.gatewayIp || null,
                    },
                });

                socket.join(sessionCode);
                socket.data.sessionCode = sessionCode;
                socket.data.role = 'CUSTOMER';

                debugLog('Session created', { sessionCode, type });
                callback?.({ ok: true, sessionCode: session.sessionCode, type: session.type });
            } catch (error) {
                console.error('[SOCKET:CREATE_SESSION_ERROR]', error.message);
                callback?.({ ok: false, error: error.message });
            }
        });

        // অফিসের এজেন্ট সেশন কোড দিয়ে যুক্ত হবে
        socket.on('agent:join_session', async ({ sessionCode, agentId } = {}, callback) => {
            try {
                const session = await prisma.session.findUnique({
                    where: { sessionCode },
                });

                if (!session || session.status === 'CLOSED') {
                    return callback?.({ ok: false, error: 'Invalid or closed session code.' });
                }

                const updated = await prisma.session.update({
                    where: { id: session.id },
                    data: {
                        status: 'ACTIVE',
                        agentId: agentId || null,
                    },
                });

                socket.join(sessionCode);
                socket.data.sessionCode = sessionCode;
                socket.data.role = 'AGENT';

                ioInstance.to(sessionCode).emit('session:paired', {
                    sessionCode,
                    type: updated.type,
                    gatewayIp: updated.gatewayIp,
                    status: updated.status,
                });

                debugLog('Agent joined session', { sessionCode, agentId: agentId || null });
                callback?.({ ok: true, session: updated });
            } catch (error) {
                console.error('[SOCKET:JOIN_SESSION_ERROR]', error.message);
                callback?.({ ok: false, error: error.message });
            }
        });

        // ওয়েব থেকে অ্যাপকে দিয়ে রাউটারে লগইন করানোর রিকোয়েস্ট (credential DB-তে সেভ হবে না)
        socket.on('router:login_request', ({ sessionCode, gatewayIp, username, password } = {}) => {
            if (!sessionCode || !gatewayIp || !username) return;
            debugLog('Router login requested', { sessionCode, gatewayIp, username });
            socket.to(sessionCode).emit('router:login_request', {
                gatewayIp,
                username,
                password: password || '',
            });
        });

        // অ্যাপ থেকে রাউটার লগইনের ফলাফল ওয়েব ড্যাশবোর্ডে পাঠানো
        socket.on('router:login_result', async ({ sessionCode, ok, message, routerModel } = {}) => {
            if (!sessionCode) return;
            debugLog('Router login result', { sessionCode, ok, routerModel });

            try {
                const session = await prisma.session.findUnique({
                    where: { sessionCode },
                });

                if (session) {
                    await prisma.diagnosticLog.create({
                        data: {
                            sessionId: session.id,
                            type: 'ROUTER_LOGIN',
                            payload: { ok: Boolean(ok), message: message || '', routerModel: routerModel || null },
                        },
                    });
                }
            } catch (error) {
                console.error('[SOCKET:ROUTER_LOGIN_LOG_ERROR]', error.message);
            }

            socket.to(sessionCode).emit('router:login_result', { ok: Boolean(ok), message, routerModel });
        });

        // ডায়াগনস্টিক কমান্ড (Web -> App)
        socket.on('command:run', ({ sessionCode, command, params } = {}) => {
            if (!sessionCode || !command) return;
            debugLog('Command dispatched', { sessionCode, command });
            socket.to(sessionCode).emit('command:run', { command, params });
        });

        // ডায়াগনস্টিক রেজাল্ট (App -> Web + DB Log)
        socket.on('command:result', async ({ sessionCode, type, payload } = {}) => {
            if (!sessionCode || !type) return;

            try {
                const session = await prisma.session.findUnique({
                    where: { sessionCode },
                });

                if (session) {
                    await prisma.diagnosticLog.create({
                        data: {
                            sessionId: session.id,
                            type,
                            payload: payload ?? {},
                        },
                    });
                }
            } catch (error) {
                console.error('[SOCKET:LOG_RESULT_ERROR]', error.message);
            }

            socket.to(sessionCode).emit('command:result', { type, payload });
        });

        // নতুন রাউটার সেটআপের কনফিগারেশন (Web -> App; পাসওয়ার্ড DB-তে সেভ হবে না)
        socket.on('router:push_config', async ({ sessionCode, configData } = {}) => {
            if (!sessionCode || !configData) return;

            try {
                const session = await prisma.session.findUnique({
                    where: { sessionCode },
                });

                if (session) {
                    await prisma.routerSetupConfig.upsert({
                        where: { sessionId: session.id },
                        update: {
                            routerBrand: configData.routerBrand || null,
                            pppoeUsername: configData.pppoeUsername || null,
                            wifiSsid: configData.wifiSsid || null,
                            setupStatus: 'IN_PROGRESS',
                        },
                        create: {
                            sessionId: session.id,
                            routerBrand: configData.routerBrand || null,
                            pppoeUsername: configData.pppoeUsername || null,
                            wifiSsid: configData.wifiSsid || null,
                            setupStatus: 'IN_PROGRESS',
                        },
                    });
                }
            } catch (error) {
                console.error('[SOCKET:SETUP_CONFIG_ERROR]', error.message);
            }

            socket.to(sessionCode).emit('router:apply_config', configData);
        });

        // সেশন বন্ধ করা
        socket.on('session:end', async ({ sessionCode } = {}) => {
            if (!sessionCode) return;

            try {
                await prisma.session.update({
                    where: { sessionCode },
                    data: { status: 'CLOSED', endedAt: new Date() },
                });
            } catch (error) {
                console.error('[SOCKET:END_SESSION_ERROR]', error.message);
            }

            ioInstance.to(sessionCode).emit('session:ended', { sessionCode });
        });

        socket.on('disconnect', (reason) => {
            debugLog('Client disconnected', { socketId: socket.id, reason });
        });
    });

    return ioInstance;
};

export const getIO = () => ioInstance;