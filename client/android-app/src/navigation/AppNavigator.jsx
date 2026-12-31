import React, { useEffect, useRef, useState } from 'react';
import { AppState, SafeAreaView, StyleSheet } from 'react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { APP_ENV } from '../config/env';
import { supportSocketClient } from '../api/socketClient';
import { dualNetworkBridge } from '../network/dualNetworkBridge';
import { HomeScreen } from '../screen/HomeScreen';
import { RouterBridgeScreen } from '../screen/RouterBridgeScreen';
import { DiagnosticsScreen } from '../screen/DiagnosticsScreen';

export function AppNavigator() {
    const { colors } = useAppTheme();
    const [route, setRoute] = useState('Home');
    const [connected, setConnected] = useState(false);
    const [lastError, setLastError] = useState('');
    const [netStatus, setNetStatus] = useState(null);
    const [sessionCode, setSessionCode] = useState('');
    const [sessionType, setSessionType] = useState('');
    const [paired, setPaired] = useState(false);
    const [gatewayIp, setGatewayIp] = useState('192.168.0.1');
    const gatewayIpRef = useRef('192.168.0.1');
    const [routerUrl, setRouterUrl] = useState('');
    const [pendingLogin, setPendingLogin] = useState(null);
    const [panelAction, setPanelAction] = useState(null);
    const [resetSignal, setResetSignal] = useState(0);
    const [lastConfig, setLastConfig] = useState(null);
    const [logs, setLogs] = useState([]);

    const updateGatewayIp = (ip) => {
        const clean = (ip || '192.168.0.1').trim();
        gatewayIpRef.current = clean;
        setGatewayIp(clean);
    };

    const addLog = (title, detail = {}) => {
        setLogs((prev) => [
            {
                id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
                time: new Date().toLocaleTimeString(),
                title,
                detail,
            },
            ...prev,
        ]);
    };

    const refreshNetwork = async () => {
        await dualNetworkBridge.requestCellularNetwork();
        const st = await dualNetworkBridge.getNetworkStatus();
        setNetStatus(st);
        if (st.gatewayIp) updateGatewayIp(st.gatewayIp);
        addLog('NETWORK_STATUS', st);
        return st;
    };

    useEffect(() => {
        refreshNetwork();

        supportSocketClient.connect({
            onConnect: (isOnline, via = 'WIFI_DEFAULT') => {
                setConnected(isOnline);
                if (isOnline) setLastError('');
                addLog(isOnline ? `SOCKET_CONNECTED_${via}` : `SOCKET_DISCONNECTED_${via}`);
            },
            onError: (msg) => {
                setLastError(msg);
                addLog('SOCKET_ERROR', { msg });
            },
            onPaired: (data) => {
                setPaired(true);
                addLog('SESSION_PAIRED', data);
            },
            onRouterLogin: async (req) => {
                const gw = (req.gatewayIp || gatewayIpRef.current || '192.168.0.1').trim();
                updateGatewayIp(gw);
                setRouterUrl(`http://${gw}/`);
                setPendingLogin({
                    attemptId: Date.now(),
                    authMode: req.authMode || (req.username ? 'USERNAME_PASSWORD' : 'PASSWORD_ONLY'),
                    username: req.username || '',
                    password: req.password || '',
                });
                setRoute('RouterBridge');

                addLog('ROUTER_LOGIN_REQUEST', {
                    gatewayIp: gw,
                    authMode: req.authMode || (req.username ? 'USERNAME_PASSWORD' : 'PASSWORD_ONLY'),
                });
            },
            onApplyConfig: (cfg) => {
                setLastConfig(cfg);
                supportSocketClient.sendCommandResult('ROUTER_CONFIG_RECEIVED', {
                    ok: true,
                    pppoeUsername: cfg.pppoeUsername || '',
                    wifiSsid: cfg.wifiSsid || '',
                });
                addLog('ROUTER_APPLY_CONFIG', {
                    pppoeUsername: cfg.pppoeUsername || '',
                    wifiSsid: cfg.wifiSsid || '',
                });
            },
            onCommandRun: async ({ command, params }) => {
                if (command === 'router_open_login') {
                    const gw = (params?.gatewayIp || gatewayIpRef.current || '192.168.0.1').trim();
                    updateGatewayIp(gw);
                    setPendingLogin(null);
                    setRouterUrl(`http://${gw}/`);
                    setRoute('RouterBridge');
                    supportSocketClient.sendCommandResult('ROUTER_PAGE_OPENED', { ok: true, gatewayIp: gw });
                    addLog('ROUTER_PAGE_OPENED', { gatewayIp: gw });
                    return;
                }

                if (
                    command === 'router_refresh_snapshot' ||
                    command === 'router_nav_clients' ||
                    command === 'router_nav_wireless' ||
                    command === 'router_nav_wan' ||
                    command === 'router_logout'
                ) {
                    setRoute('RouterBridge');
                    setPanelAction({ id: `${Date.now()}-${Math.random()}`, action: command });
                    addLog(`PANEL_ACTION_${command.toUpperCase()}`);
                    return;
                }

                const gw = gatewayIpRef.current || '192.168.0.1';
                let result = { ok: false, error: `Unknown command: ${command}` };

                if (command === 'run_ping_gateway') {
                    result = await dualNetworkBridge.pingHostViaWifi(gw);
                } else if (command === 'run_ping_internet') {
                    result = await dualNetworkBridge.pingHostViaWifi('8.8.8.8');
                } else if (command === 'get_network_info') {
                    result = await refreshNetwork();
                } else if (command === 'run_speed_test') {
                    result = await dualNetworkBridge.runSpeedTest(APP_ENV.speedtestUrl || APP_ENV.apiUrl);
                } else if (command === 'scan_devices') {
                    result = await dualNetworkBridge.scanDevices(gw);
                }

                supportSocketClient.sendCommandResult(command.toUpperCase(), result);
                addLog(`COMMAND_${command.toUpperCase()}`, result);
            },
            onSessionEnded: () => {
                setResetSignal((n) => n + 1);
                setSessionCode('');
                setSessionType('');
                setPaired(false);
                setRouterUrl('');
                setPendingLogin(null);
                setPanelAction(null);
                setLastConfig(null);
                setLogs([]);
                setRoute('Home');
            },
        });

        const appStateSub = AppState.addEventListener('change', (state) => {
            if (state === 'active') {
                refreshNetwork();
                if (!supportSocketClient.connected) {
                    supportSocketClient.reconnectNow();
                }
            }
        });

        return () => {
            appStateSub.remove();
            dualNetworkBridge.releaseCellularNetwork();
            supportSocketClient.disconnect();
        };
    }, []);

    const handleStartSession = async ({ type, customerName, customerPhone, gatewayIp: gw }) => {
        const res = await supportSocketClient.createSession({
            type,
            customerName,
            customerPhone,
            gatewayIp: gw,
        });
        if (res?.ok) {
            setSessionCode(res.sessionCode);
            setSessionType(res.type);
            setPaired(false);
            setLastError('');
            addLog('SESSION_CREATED', res);
        } else {
            setLastError(res?.error || 'Session create failed');
            addLog('SESSION_CREATE_FAILED', res || {});
        }
        return res;
    };

    const handleEndSession = () => {
        supportSocketClient.endSession();
        setResetSignal((n) => n + 1);
        setSessionCode('');
        setSessionType('');
        setPaired(false);
        setRouterUrl('');
        setPendingLogin(null);
        setPanelAction(null);
        setLastConfig(null);
        setLogs([]);
        setRoute('Home');
    };

    const handleAuthEvent = ({ ok, message }) => {
        supportSocketClient.sendRouterLoginResult({
            ok: Boolean(ok),
            message,
            routerModel: gatewayIpRef.current,
        });
        addLog(ok ? 'ROUTER_LOGIN_VERIFIED' : 'ROUTER_LOGIN_FAILED', { message });
    };

    const handleSnapshot = (snapshot) => {
        supportSocketClient.sendCommandResult('ROUTER_SNAPSHOT', snapshot);
        addLog('ROUTER_SNAPSHOT', {
            title: snapshot.title,
            clients: snapshot.clients?.length || 0,
        });
    };

    return (
        <SafeAreaView style={[styles.safe, { backgroundColor: colors.bgApp }]}>
            {route === 'Home' && (
                <HomeScreen
                    connected={connected}
                    lastError={lastError}
                    netStatus={netStatus}
                    sessionCode={sessionCode}
                    sessionType={sessionType}
                    paired={paired}
                    gatewayIp={gatewayIp}
                    onGatewayIpChange={updateGatewayIp}
                    onReconnect={() => supportSocketClient.reconnectNow()}
                    onStartSession={handleStartSession}
                    onEndSession={handleEndSession}
                    onNavigate={setRoute}
                />
            )}
            {route === 'RouterBridge' && (
                <RouterBridgeScreen
                    routerUrl={routerUrl}
                    lastConfig={lastConfig}
                    pendingLogin={pendingLogin}
                    panelAction={panelAction}
                    resetSignal={resetSignal}
                    onConsumePendingLogin={() => setPendingLogin(null)}
                    onConsumePanelAction={() => setPanelAction(null)}
                    onAuthEvent={handleAuthEvent}
                    onSnapshot={handleSnapshot}
                    onBack={() => setRoute('Home')}
                />
            )}
            {route === 'Diagnostics' && (
                <DiagnosticsScreen logs={logs} onBack={() => setRoute('Home')} />
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: { flex: 1 },
});