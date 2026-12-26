import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { APP_CONFIG } from '../config/env.js';
import { SOCKET_EVENTS } from '../config/events.js';

const SessionContext = createContext(null);

export function SessionProvider({ children }) {
    const socketRef = useRef(null);
    const [connected, setConnected] = useState(false);
    const [session, setSession] = useState(null);
    const [statusMessage, setStatusMessage] = useState('Disconnected');
    const [routerLoginState, setRouterLoginState] = useState(null);
    const [routerSnapshot, setRouterSnapshot] = useState(null);
    const [results, setResults] = useState({});
    const [auditFeed, setAuditFeed] = useState([]);

    const pushLog = (title, detail = null) => {
        setAuditFeed((prev) => [
            {
                id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
                time: new Date().toLocaleTimeString(),
                title,
                detail,
            },
            ...prev,
        ]);
    };

    const resetSessionView = (message = 'Session closed') => {
        setSession(null);
        setRouterLoginState(null);
        setRouterSnapshot(null);
        setResults({});
        setAuditFeed([]);
        setStatusMessage(message);
    };

    useEffect(() => {
        const socket = io(APP_CONFIG.socketUrl, {
            withCredentials: true,
            transports: ['polling', 'websocket'],
            timeout: 8000,
        });
        socketRef.current = socket;

        socket.on('connect', () => {
            setConnected(true);
            setStatusMessage('Server connected');
            pushLog('SOCKET_CONNECTED', { socketId: socket.id });
        });

        socket.on('connect_error', (err) => {
            setConnected(false);
            setStatusMessage(`Connection error: ${err.message}`);
            pushLog('SOCKET_CONNECT_ERROR', { message: err.message });
        });

        socket.on('disconnect', (reason) => {
            setConnected(false);
            resetSessionView('Disconnected from server');
            console.warn('[SOCKET:DISCONNECTED]', reason);
        });

        socket.on(SOCKET_EVENTS.SESSION_PAIRED, (data) => {
            setSession((prev) => ({ ...(prev || {}), ...data }));
            setStatusMessage(`Paired with ${data.sessionCode}`);
            pushLog('SESSION_PAIRED', data);
        });

        socket.on(SOCKET_EVENTS.ROUTER_LOGIN_RESULT, (data) => {
            setRouterLoginState({
                ...data,
                checkedAt: new Date().toLocaleTimeString(),
            });
            pushLog('ROUTER_LOGIN_RESULT', data);
        });

        socket.on(SOCKET_EVENTS.COMMAND_RESULT, ({ type, payload }) => {
            if (type === 'ROUTER_SNAPSHOT') {
                setRouterSnapshot({
                    ...payload,
                    receivedAt: new Date().toLocaleTimeString(),
                });
            }
            setResults((prev) => ({
                ...prev,
                [type]: { ...payload, receivedAt: new Date().toLocaleTimeString() },
            }));
            pushLog(`COMMAND_RESULT:${type}`, payload);
        });

        socket.on(SOCKET_EVENTS.SESSION_ENDED, () => {
            resetSessionView('Session closed');
        });

        return () => {
            socket.disconnect();
        };
    }, []);

    const joinSession = (sessionCode) => {
        return new Promise((resolve) => {
            if (!socketRef.current?.connected) {
                return resolve({ ok: false, error: 'Socket not connected to server' });
            }
            socketRef.current.emit(
                SOCKET_EVENTS.AGENT_JOIN_SESSION,
                { sessionCode: sessionCode.trim(), agentId: null },
                (response) => {
                    if (response?.ok) {
                        setAuditFeed([]);
                        setResults({});
                        setRouterLoginState(null);
                        setRouterSnapshot(null);
                        setSession(response.session);
                        setStatusMessage(`Active session: ${response.session.sessionCode}`);
                        pushLog('AGENT_JOINED', { sessionCode: response.session.sessionCode });
                    } else {
                        pushLog('JOIN_FAILED', { error: response?.error || 'Unknown error' });
                    }
                    resolve(response);
                }
            );
        });
    };

    const runCommand = (command, params = {}) => {
        if (!session?.sessionCode) return;
        socketRef.current?.emit(SOCKET_EVENTS.COMMAND_RUN, {
            sessionCode: session.sessionCode,
            command,
            params,
        });
        pushLog(`COMMAND_SENT:${command}`, params);
    };

    const requestRouterLogin = ({ gatewayIp, requireUsername, username, password }) => {
        if (!session?.sessionCode) return;
        const cleanUsername = requireUsername ? (username || '').trim() : '';
        setRouterLoginState({
            ok: null,
            pending: true,
            gatewayIp,
            message: 'Submitting and verifying router login state...',
            checkedAt: new Date().toLocaleTimeString(),
        });
        socketRef.current?.emit(SOCKET_EVENTS.ROUTER_LOGIN_REQUEST, {
            sessionCode: session.sessionCode,
            gatewayIp,
            authMode: requireUsername ? 'USERNAME_PASSWORD' : 'PASSWORD_ONLY',
            username: cleanUsername,
            password,
        });
        pushLog('ROUTER_LOGIN_REQUESTED', {
            gatewayIp,
            requireUsername: Boolean(requireUsername),
            usernameProvided: Boolean(cleanUsername),
        });
    };

    const pushRouterConfig = (configData) => {
        if (!session?.sessionCode) return;
        socketRef.current?.emit(SOCKET_EVENTS.ROUTER_PUSH_CONFIG, {
            sessionCode: session.sessionCode,
            configData,
        });
        pushLog('ROUTER_CONFIG_PUSHED', {
            pppoeUsername: configData.pppoeUsername || null,
            wifiSsid: configData.wifiSsid || null,
        });
    };

    const endSession = () => {
        if (!session?.sessionCode) return;
        socketRef.current?.emit(SOCKET_EVENTS.SESSION_END, {
            sessionCode: session.sessionCode,
        });
        resetSessionView('Session closed');
    };

    return (
        <SessionContext.Provider
            value={{
                connected,
                session,
                statusMessage,
                routerLoginState,
                routerSnapshot,
                results,
                auditFeed,
                joinSession,
                runCommand,
                requestRouterLogin,
                pushRouterConfig,
                endSession,
            }}
        >
            {children}
        </SessionContext.Provider>
    );
}

export function useSession() {
    const ctx = useContext(SessionContext);
    if (!ctx) throw new Error('useSession must be used inside SessionProvider');
    return ctx;
}