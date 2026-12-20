import { io } from 'socket.io-client';
import { APP_ENV } from '../config/env';
import { SOCKET_EVENTS } from '../config/events';

class SupportSocketClient {
    constructor() {
        this.socket = null;
        this.sessionCode = null;
    }

    connect(handlers = {}) {
        if (this.socket) {
            this.socket.disconnect();
        }

        this.socket = io(APP_ENV.socketUrl, {
            transports: ['websocket', 'polling'],
            reconnection: true,
        });

        this.socket.on('connect', () => handlers.onConnect?.(true));
        this.socket.on('disconnect', () => handlers.onConnect?.(false));
        this.socket.on(SOCKET_EVENTS.SESSION_PAIRED, (data) => handlers.onPaired?.(data));
        this.socket.on(SOCKET_EVENTS.ROUTER_LOGIN_REQUEST, (data) => handlers.onRouterLogin?.(data));
        this.socket.on(SOCKET_EVENTS.ROUTER_APPLY_CONFIG, (data) => handlers.onApplyConfig?.(data));
        this.socket.on(SOCKET_EVENTS.COMMAND_RUN, (data) => handlers.onCommandRun?.(data));
        this.socket.on(SOCKET_EVENTS.SESSION_ENDED, (data) => {
            this.sessionCode = null;
            handlers.onSessionEnded?.(data);
        });

        return this.socket;
    }

    createSession({ type, gatewayIp, customerName, customerPhone }) {
        return new Promise((resolve) => {
            if (!this.socket) {
                return resolve({ ok: false, error: 'Socket not connected' });
            }
            this.socket.emit(
                SOCKET_EVENTS.CUSTOMER_CREATE_SESSION,
                { type, gatewayIp, customerName, customerPhone },
                (res) => {
                    if (res?.ok) {
                        this.sessionCode = res.sessionCode;
                    }
                    resolve(res || { ok: false, error: 'No ACK' });
                }
            );
        });
    }

    sendRouterLoginResult({ ok, message, routerModel = null }) {
        if (!this.sessionCode || !this.socket) return;
        this.socket.emit(SOCKET_EVENTS.ROUTER_LOGIN_RESULT, {
            sessionCode: this.sessionCode,
            ok,
            message,
            routerModel,
        });
    }

    sendCommandResult(type, payload) {
        if (!this.sessionCode || !this.socket) return;
        this.socket.emit(SOCKET_EVENTS.COMMAND_RESULT, {
            sessionCode: this.sessionCode,
            type,
            payload,
        });
    }

    endSession() {
        if (!this.sessionCode || !this.socket) return;
        this.socket.emit(SOCKET_EVENTS.SESSION_END, { sessionCode: this.sessionCode });
        this.sessionCode = null;
    }

    disconnect() {
        this.socket?.disconnect();
        this.socket = null;
        this.sessionCode = null;
    }
}

export const supportSocketClient = new SupportSocketClient();