import { Server } from 'socket.io';
import prisma from './db.js';
import { SOCKET_EVENTS } from './events.js';
import { writeAuditLog } from '../utils/auditLogger.js';

let ioInstance = null;

const isProduction = process.env.NODE_ENV === 'production';
const isDebug = process.env.DEBUG_MODE === 'true' || !isProduction;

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

        socket.on(SOCKET_EVENTS.CUSTOMER_CREATE_SESSION, async (payload = {}, callback) => {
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

                await writeAuditLog({
                    sessionId: session.id,
                    sessionCode,
                    actor: 'CUSTOMER_APP',
                    type: 'SESSION_CREATED',
                    payload: {
                        type,
                        gatewayIp: payload.gatewayIp || null,
                        socketId: socket.id,
                    },
                });

                callback?.({ ok: true, sessionCode: session.sessionCode, type: session.type });
            } catch (error) {
                console.error('[SOCKET:CREATE_SESSION_ERROR]', isProduction ? error.message : error);
                callback?.({ ok: false, error: error.message });
            }
        });

        socket.on(SOCKET_EVENTS.AGENT_JOIN_SESSION, async ({ sessionCode, agentId } = {}, callback) => {
            try {
                const session = await prisma.session.findUnique({
                    where: { sessionCode },
                });

                if (!session || session.status === 'CLOSED') {
                    await writeAuditLog({
                        sessionCode,
                        actor: 'AGENT_WEB',
                        type: 'SESSION_JOIN_REJECTED',
                        payload: { agentId: agentId || null, reason: 'INVALID_OR_CLOSED' },
                    });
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

                await writeAuditLog({
                    sessionId: updated.id,
                    sessionCode,
                    actor: 'AGENT_WEB',
                    type: 'SESSION_PAIRED',
                    payload: { agentId: agentId || null, socketId: socket.id },
                });

                ioInstance.to(sessionCode).emit(SOCKET_EVENTS.SESSION_PAIRED, {
                    sessionCode,
                    type: updated.type,
                    gatewayIp: updated.gatewayIp,
                    status: updated.status,
                });

                callback?.({ ok: true, session: updated });
            } catch (error) {
                console.error('[SOCKET:JOIN_SESSION_ERROR]', isProduction ? error.message : error);
                callback?.({ ok: false, error: error.message });
            }
        });

        // TP-Link-এর মতো রাউটারে username না থাকলেও যেন অনুরোধ আটকে না যায়
        socket.on(SOCKET_EVENTS.ROUTER_LOGIN_REQUEST, async ({ sessionCode, gatewayIp, authMode, username, password } = {}) => {
            if (!sessionCode || !gatewayIp) {
                debugLog('Ignored invalid router:login_request', { sessionCode, gatewayIp });
                return;
            }

            const normalizedUsername = authMode === 'PASSWORD_ONLY' ? '' : (username || '').trim();

            await writeAuditLog({
                sessionCode,
                actor: 'AGENT_WEB',
                type: 'ROUTER_LOGIN_REQUESTED',
                payload: {
                    gatewayIp,
                    authMode: authMode || (normalizedUsername ? 'USERNAME_PASSWORD' : 'PASSWORD_ONLY'),
                    username: normalizedUsername || null,
                    passwordProvided: Boolean(password),
                },
            });

            socket.to(sessionCode).emit(SOCKET_EVENTS.ROUTER_LOGIN_REQUEST, {
                gatewayIp,
                authMode: authMode || (normalizedUsername ? 'USERNAME_PASSWORD' : 'PASSWORD_ONLY'),
                username: normalizedUsername,
                password: password || '',
            });
        });

        socket.on(SOCKET_EVENTS.ROUTER_LOGIN_RESULT, async ({ sessionCode, ok, message, routerModel } = {}) => {
            if (!sessionCode) return;

            await writeAuditLog({
                sessionCode,
                actor: 'CUSTOMER_APP',
                type: 'ROUTER_LOGIN_RESULT',
                payload: { ok: Boolean(ok), message: message || '', routerModel: routerModel || null },
            });

            socket.to(sessionCode).emit(SOCKET_EVENTS.ROUTER_LOGIN_RESULT, {
                ok: Boolean(ok),
                message,
                routerModel,
            });
        });

        socket.on(SOCKET_EVENTS.COMMAND_RUN, async ({ sessionCode, command, params } = {}) => {
            if (!sessionCode || !command) return;

            await writeAuditLog({
                sessionCode,
                actor: 'AGENT_WEB',
                type: 'COMMAND_DISPATCHED',
                payload: { command, params: params || {} },
            });

            socket.to(sessionCode).emit(SOCKET_EVENTS.COMMAND_RUN, { command, params });
        });

        socket.on(SOCKET_EVENTS.COMMAND_RESULT, async ({ sessionCode, type, payload } = {}) => {
            if (!sessionCode || !type) return;

            await writeAuditLog({
                sessionCode,
                actor: 'CUSTOMER_APP',
                type: `DIAGNOSTIC_${type}`,
                payload: payload ?? {},
            });

            socket.to(sessionCode).emit(SOCKET_EVENTS.COMMAND_RESULT, { type, payload });
        });

        socket.on(SOCKET_EVENTS.ROUTER_PUSH_CONFIG, async ({ sessionCode, configData } = {}) => {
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

                    await writeAuditLog({
                        sessionId: session.id,
                        sessionCode,
                        actor: 'AGENT_WEB',
                        type: 'ROUTER_CONFIG_PUSHED',
                        payload: {
                            routerBrand: configData.routerBrand || null,
                            pppoeUsername: configData.pppoeUsername || null,
                            wifiSsid: configData.wifiSsid || null,
                        },
                    });
                }
            } catch (error) {
                console.error('[SOCKET:SETUP_CONFIG_ERROR]', isProduction ? error.message : error);
            }

            socket.to(sessionCode).emit(SOCKET_EVENTS.ROUTER_APPLY_CONFIG, configData);
        });

        socket.on(SOCKET_EVENTS.SESSION_END, async ({ sessionCode } = {}) => {
            if (!sessionCode) return;

            try {
                const session = await prisma.session.update({
                    where: { sessionCode },
                    data: { status: 'CLOSED', endedAt: new Date() },
                });

                await writeAuditLog({
                    sessionId: session.id,
                    sessionCode,
                    actor: socket.data.role || 'UNKNOWN',
                    type: 'SESSION_CLOSED',
                    payload: { socketId: socket.id },
                });
            } catch (error) {
                console.error('[SOCKET:END_SESSION_ERROR]', isProduction ? error.message : error);
            }

            ioInstance.to(sessionCode).emit(SOCKET_EVENTS.SESSION_ENDED, { sessionCode });
        });

        socket.on('disconnect', async (reason) => {
            debugLog('Client disconnected', {
                socketId: socket.id,
                role: socket.data.role || null,
                sessionCode: socket.data.sessionCode || null,
                reason,
            });

            if (socket.data.sessionCode) {
                await writeAuditLog({
                    sessionCode: socket.data.sessionCode,
                    actor: socket.data.role || 'SOCKET',
                    type: 'SOCKET_DISCONNECTED',
                    payload: { socketId: socket.id, reason },
                });
            }
        });
    });

    return ioInstance;
};

export const getIO = () => ioInstance;