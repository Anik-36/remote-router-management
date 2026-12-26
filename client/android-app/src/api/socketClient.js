import { io } from 'socket.io-client';
import { APP_ENV } from '../config/env';
import { SOCKET_EVENTS } from '../config/events';

class SupportSocketClient {
    constructor() {
        this.socket = null;
        this.sessionCode = null;
        this.connected = false;
        this.handlers = {};
    }

    connect(handlers = {}) {
        this.handlers = handlers;
        if (this.socket) {
            this.socket.removeAllListeners();
            this.socket.disconnect();
            this.socket = null;
        }

        this.socket = io(APP_ENV.socketUrl, {
            forceNew: true,
            transports: ['polling', 'websocket'],
            reconnection: true,
            reconnectionAttempts: 15,
            reconnectionDelay: 1000,
            timeout: 8000,
        });

        this.socket.on('connect', () => {
            this.connected = true;
            this.handlers.onConnect?.(true);
        });
        this.socket.on('connect_error', (err) => {
            this.connected = false;
            this.handlers.onError?.(err?.message || 'Socket connect error');
            this.handlers.onConnect?.(false);
        });
        this.socket.on('disconnect', () => {
            this.connected = false;
            this.handlers.onConnect?.(false);
        });
        this.socket.on(SOCKET_EVENTS.SESSION_PAIRED, (data) => this.handlers.onPaired?.(data));
        this.socket.on(SOCKET_EVENTS.ROUTER_LOGIN_REQUEST, (data) => this.handlers.onRouterLogin?.(data));
        this.socket.on(SOCKET_EVENTS.ROUTER_APPLY_CONFIG, (data) => this.handlers.onApplyConfig?.(data));
        this.socket.on(SOCKET_EVENTS.COMMAND_RUN, (data) => this.handlers.onCommandRun?.(data));
        this.socket.on(SOCKET_EVENTS.SESSION_ENDED, (data) => {
            this.sessionCode = null;
            this.handlers.onSessionEnded?.(data);
        });

        return this.socket;
    }

    reconnectNow() {
        return this.connect(this.handlers);
    }

    createSession({ type, gatewayIp, customerName, customerPhone }) {
        return new Promise((resolve) => {
            if (!this.socket || !this.connected) {
                this.reconnectNow();
                return resolve({ ok: false, error: `Not connected to ${APP_ENV.socketUrl}. Reconnecting...` });
            }

            let settled = false;
            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    resolve({ ok: false, error: 'Server ACK timeout (8s)' });
                }
            }, 8000);

            this.socket.emit(
                SOCKET_EVENTS.CUSTOMER_CREATE_SESSION,
                { type, gatewayIp, customerName, customerPhone },
                (res) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    if (res?.ok) {
                        this.sessionCode = res.sessionCode;
                    }
                    resolve(res || { ok: false, error: 'Empty ACK from server' });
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
        this.socket?.removeAllListeners();
        this.socket?.disconnect();
        this.socket = null;
        this.sessionCode = null;
        this.connected = false;
    }
}

export const supportSocketClient = new SupportSocketClient();