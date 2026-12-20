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

    useEffect(() => {
        const socket = io(APP_CONFIG.socketUrl, {
            withCredentials: true,
        });
        socketRef.current = socket;

        socket.on('connect', () => {
            setConnected(true);
            setStatusMessage('Server connected');
            pushLog('SOCKET_CONNECTED', { socketId: socket.id });
        });

        socket.on('disconnect', (reason) => {
            setConnected(false);
            setStatusMessage('Disconnected from server');
            pushLog('SOCKET_DISCONNECTED', { reason });
        });

        socket.on(SOCKET_EVENTS.SESSION_PAIRED, (data) => {
            setSession((prev) => ({ ...(prev || {}), ...data }));
            setStatusMessage(`Paired with ${data.sessionCode}`);
            pushLog('SESSION_PAIRED', data);
        });

        socket.on(SOCKET_EVENTS.ROUTER_LOGIN_RESULT, (data) => {
            pushLog('ROUTER_LOGIN_RESULT', data);
        });

        socket.on(SOCKET_EVENTS.COMMAND_RESULT, ({ type, payload }) => {
            setResults((prev) => ({ ...prev, [type]: payload }));
            pushLog(`COMMAND_RESULT:${type}`, payload);
        });

        socket.on(SOCKET_EVENTS.SESSION_ENDED, ({ sessionCode }) => {
            pushLog('SESSION_ENDED', { sessionCode });
            setSession(null);
            setResults({});
            setStatusMessage('Session closed');
        });

        return () => {
            socket.disconnect();
        };
    }, []);

    const joinSession = (sessionCode) => {
        return new Promise((resolve) => {
            socketRef.current?.emit(
                SOCKET_EVENTS.AGENT_JOIN_SESSION,
                { sessionCode: sessionCode.trim() },
                (response) => {
                    if (response?.ok) {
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

    const requestRouterLogin = ({ gatewayIp, username, password }) => {
        if (!session?.sessionCode) return;
        socketRef.current?.emit(SOCKET_EVENTS.ROUTER_LOGIN_REQUEST, {
            sessionCode: session.sessionCode,
            gatewayIp,
            username,
            password,
        });
        pushLog('ROUTER_LOGIN_REQUESTED', { gatewayIp, username });
    };

    const pushRouterConfig = (configData) => {
        if (!session?.sessionCode) return;
        socketRef.current?.emit(SOCKET_EVENTS.ROUTER_PUSH_CONFIG, {
            sessionCode: session.sessionCode,
            configData,
        });
        pushLog('ROUTER_CONFIG_PUSHED', {
            routerBrand: configData.routerBrand,
            pppoeUsername: configData.pppoeUsername,
            wifiSsid: configData.wifiSsid,
        });
    };

    const endSession = () => {
        if (!session?.sessionCode) return;
        socketRef.current?.emit(SOCKET_EVENTS.SESSION_END, {
            sessionCode: session.sessionCode,
        });
    };

    return (
        <SessionContext.Provider
            value={{
                connected,
                session,
                statusMessage,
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