import { io } from 'socket.io-client';
import { APP_ENV } from '../config/env';
import { SOCKET_EVENTS } from '../config/events';
import { dualNetworkBridge } from '../network/dualNetworkBridge';

function isPrivateLanUrl(urlStr) {
    try {
        const match = String(urlStr || '').match(/^https?:\/\/([^/:?#]+)/i);
        const host = match ? match[1].toLowerCase() : '';
        return (
            host === 'localhost' ||
            host.startsWith('127.') ||
            host.startsWith('192.168.') ||
            host.startsWith('10.') ||
            /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
        );
    } catch {
        return false;
    }
}

class SupportSocketClient {
    constructor() {
        this.socket = null;
        this.sessionCode = null;
        this.connected = false;
        this.transportMode = 'STANDARD'; // STANDARD | CELLULAR
        this.handlers = {};
        this.cellSub = null;
        this.ackCounter = 1;
        this.pendingAcks = new Map();
        this.fallingBack = false;
    }

    _safeParse(str) {
        try {
            return JSON.parse(str);
        } catch {
            return null;
        }
    }

    _dispatchEvent(eventName, payload) {
        if (eventName === SOCKET_EVENTS.SESSION_PAIRED) {
            this.handlers.onPaired?.(payload);
        } else if (eventName === SOCKET_EVENTS.ROUTER_LOGIN_REQUEST) {
            this.handlers.onRouterLogin?.(payload);
        } else if (eventName === SOCKET_EVENTS.ROUTER_APPLY_CONFIG) {
            this.handlers.onApplyConfig?.(payload);
        } else if (eventName === SOCKET_EVENTS.COMMAND_RUN) {
            this.handlers.onCommandRun?.(payload);
        } else if (eventName === SOCKET_EVENTS.SESSION_ENDED) {
            this.sessionCode = null;
            this.handlers.onSessionEnded?.(payload);
        }
    }

    async _tryCellularFallback() {
        if (this.fallingBack || this.connected) return;
        if (!dualNetworkBridge.isNativeAvailable()) return;

        this.fallingBack = true;
        try {
            await dualNetworkBridge.requestCellularNetwork();
            const st = await dualNetworkBridge.getNetworkStatus();
            if (!st.wifiHasInternet && st.cellularReady) {
                if (isPrivateLanUrl(APP_ENV.socketUrl)) {
                    this.handlers.onError?.(
                        `Wi-Fi offline & ${APP_ENV.socketUrl} is a local LAN IP. Use a public HTTPS/Tunnel URL for SIM Data.`
                    );
                    return;
                }

                this._teardownStandard();
                this._ensureCellularListener();

                const res = await dualNetworkBridge.startCellularSocket(APP_ENV.socketUrl);
                if (res?.ok) {
                    this.transportMode = 'CELLULAR';
                    this.connected = true;
                    this.handlers.onConnect?.(true, 'CELLULAR');
                } else {
                    this.handlers.onError?.(`SIM relay failed: ${res?.error || 'unknown'}`);
                }
            }
        } finally {
            this.fallingBack = false;
        }
    }

    _ensureCellularListener() {
        if (this.cellSub) return;
        this.cellSub = dualNetworkBridge.subscribeCellularSocket((msg) => {
            if (!msg) return;
            if (msg.type === 'open') {
                this.transportMode = 'CELLULAR';
                this.connected = true;
                this.handlers.onConnect?.(true, 'CELLULAR');
            } else if (msg.type === 'event') {
                const payload = this._safeParse(msg.payload);
                this._dispatchEvent(msg.event, payload || {});
            } else if (msg.type === 'ack') {
                const resolver = this.pendingAcks.get(msg.ackId);
                if (resolver) {
                    this.pendingAcks.delete(msg.ackId);
                    resolver(this._safeParse(msg.payload));
                }
            } else if (msg.type === 'error') {
                this.handlers.onError?.(msg.message || 'Cellular socket error');
            } else if (msg.type === 'close') {
                this.connected = false;
                this.handlers.onConnect?.(false, 'CELLULAR');
            }
        });
    }

    _teardownStandard() {
        if (this.socket) {
            this.socket.removeAllListeners();
            this.socket.disconnect();
            this.socket = null;
        }
    }

    connect(handlers = {}) {
        this.handlers = handlers;
        this._teardownStandard();
        dualNetworkBridge.stopCellularSocket();
        this.transportMode = 'STANDARD';
        this.connected = false;

        this.socket = io(APP_ENV.socketUrl, {
            forceNew: true,
            transports: ['polling', 'websocket'],
            reconnection: true,
            reconnectionAttempts: 10,
            reconnectionDelay: 1200,
            timeout: 7000,
        });

        this.socket.on('connect', () => {
            this.transportMode = 'STANDARD';
            this.connected = true;
            this.handlers.onConnect?.(true, 'WIFI_DEFAULT');
        });
        this.socket.on('connect_error', (err) => {
            this.connected = false;
            this.handlers.onError?.(err?.message || 'Socket connect error');
            this.handlers.onConnect?.(false, 'WIFI_DEFAULT');
            this._tryCellularFallback();
        });
        this.socket.on('disconnect', () => {
            this.connected = false;
            this.handlers.onConnect?.(false, 'WIFI_DEFAULT');
        });
        this.socket.on(SOCKET_EVENTS.SESSION_PAIRED, (data) => this._dispatchEvent(SOCKET_EVENTS.SESSION_PAIRED, data));
        this.socket.on(SOCKET_EVENTS.ROUTER_LOGIN_REQUEST, (data) => this._dispatchEvent(SOCKET_EVENTS.ROUTER_LOGIN_REQUEST, data));
        this.socket.on(SOCKET_EVENTS.ROUTER_APPLY_CONFIG, (data) => this._dispatchEvent(SOCKET_EVENTS.ROUTER_APPLY_CONFIG, data));
        this.socket.on(SOCKET_EVENTS.COMMAND_RUN, (data) => this._dispatchEvent(SOCKET_EVENTS.COMMAND_RUN, data));
        this.socket.on(SOCKET_EVENTS.SESSION_ENDED, (data) => this._dispatchEvent(SOCKET_EVENTS.SESSION_ENDED, data));

        return this.socket;
    }

    reconnectNow() {
        return this.connect(this.handlers);
    }

    _emit(eventName, payload) {
        if (this.transportMode === 'CELLULAR') {
            dualNetworkBridge.sendCellularPacket(`42${JSON.stringify([eventName, payload])}`);
            return;
        }
        this.socket?.emit(eventName, payload);
    }

    createSession({ type, gatewayIp, customerName, customerPhone }) {
        return new Promise((resolve) => {
            if (!this.connected) {
                this.reconnectNow();
                return resolve({ ok: false, error: `Not connected to ${APP_ENV.socketUrl}. Reconnecting...` });
            }

            const payload = { type, gatewayIp, customerName, customerPhone };
            let settled = false;

            if (this.transportMode === 'CELLULAR') {
                const ackId = this.ackCounter++;
                const timer = setTimeout(() => {
                    if (!settled) {
                        settled = true;
                        this.pendingAcks.delete(ackId);
                        resolve({ ok: false, error: 'Server ACK timeout via SIM (10s)' });
                    }
                }, 10000);

                this.pendingAcks.set(ackId, (res) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    if (res?.ok) this.sessionCode = res.sessionCode;
                    resolve(res || { ok: false, error: 'Empty ACK' });
                });

                dualNetworkBridge.sendCellularPacket(`42${ackId}${JSON.stringify([SOCKET_EVENTS.CUSTOMER_CREATE_SESSION, payload])}`);
                return;
            }

            const timer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    resolve({ ok: false, error: 'Server ACK timeout (8s)' });
                }
            }, 8000);

            this.socket?.emit(SOCKET_EVENTS.CUSTOMER_CREATE_SESSION, payload, (res) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (res?.ok) this.sessionCode = res.sessionCode;
                resolve(res || { ok: false, error: 'Empty ACK from server' });
            });
        });
    }

    sendRouterLoginResult({ ok, message, routerModel = null }) {
        if (!this.sessionCode || !this.connected) return;
        this._emit(SOCKET_EVENTS.ROUTER_LOGIN_RESULT, {
            sessionCode: this.sessionCode,
            ok,
            message,
            routerModel,
        });
    }

    sendCommandResult(type, payload) {
        if (!this.sessionCode || !this.connected) return;
        this._emit(SOCKET_EVENTS.COMMAND_RESULT, {
            sessionCode: this.sessionCode,
            type,
            payload,
        });
    }

    endSession() {
        if (!this.sessionCode || !this.connected) return;
        this._emit(SOCKET_EVENTS.SESSION_END, { sessionCode: this.sessionCode });
        this.sessionCode = null;
    }

    disconnect() {
        this._teardownStandard();
        dualNetworkBridge.stopCellularSocket();
        this.cellSub?.remove();
        this.cellSub = null;
        this.pendingAcks.clear();
        this.sessionCode = null;
        this.connected = false;
    }
}

export const supportSocketClient = new SupportSocketClient();