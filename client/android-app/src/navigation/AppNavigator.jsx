import React, { useEffect, useState } from 'react';
import { SafeAreaView, StyleSheet } from 'react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { supportSocketClient } from '../api/socketClient';
import { dualNetworkBridge } from '../network/dualNetworkBridge';
import { HomeScreen } from '../screen/HomeScreen';
import { RouterBridgeScreen } from '../screen/RouterBridgeScreen';
import { DiagnosticsScreen } from '../screen/DiagnosticsScreen';

export function AppNavigator() {
    const { colors } = useAppTheme();
    const [route, setRoute] = useState('Home');
    const [connected, setConnected] = useState(false);
    const [sessionCode, setSessionCode] = useState('');
    const [sessionType, setSessionType] = useState('');
    const [paired, setPaired] = useState(false);
    const [gatewayIp, setGatewayIp] = useState('192.168.0.1');
    const [routerUrl, setRouterUrl] = useState('');
    const [lastConfig, setLastConfig] = useState(null);
    const [logs, setLogs] = useState([]);

    const addLog = (title, detail = {}) => {
        setLogs((prev) => [
            { id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, time: new Date().toLocaleTimeString(), title, detail },
            ...prev,
        ]);
    };

    useEffect(() => {
        dualNetworkBridge.getNetworkStatus().then((st) => {
            if (st.gatewayIp) setGatewayIp(st.gatewayIp);
            addLog('NETWORK_STATUS', st);
        });

        supportSocketClient.connect({
            onConnect: (isOnline) => {
                setConnected(isOnline);
                addLog(isOnline ? 'SOCKET_CONNECTED' : 'SOCKET_DISCONNECTED');
            },
            onPaired: (data) => {
                setPaired(true);
                addLog('SESSION_PAIRED', data);
            },
            onRouterLogin: async (req) => {
                const gw = req.gatewayIp || gatewayIp || '192.168.0.1';
                setGatewayIp(gw);
                setRouterUrl(`http://${gw}/`);
                const probe = await dualNetworkBridge.probeRouterAdmin(gw);
                supportSocketClient.sendRouterLoginResult({
                    ok: Boolean(probe.ok),
                    message: probe.ok ? 'Gateway reachable' : probe.error || 'Unreachable',
                    routerModel: gw,
                });
                addLog('ROUTER_LOGIN_REQUEST', { gatewayIp: gw, probe });
            },
            onApplyConfig: (cfg) => {
                setLastConfig(cfg);
                supportSocketClient.sendCommandResult('ROUTER_CONFIG_RECEIVED', {
                    ok: true,
                    routerBrand: cfg.routerBrand || '',
                    wifiSsid: cfg.wifiSsid || '',
                });
                addLog('ROUTER_APPLY_CONFIG', { routerBrand: cfg.routerBrand, wifiSsid: cfg.wifiSsid });
            },
            onCommandRun: async ({ command }) => {
                const gw = gatewayIp || '192.168.0.1';
                let result = { ok: true, gatewayIp: gw };
                if (command === 'run_ping_gateway') {
                    result = await dualNetworkBridge.pingHostViaWifi(gw);
                } else if (command === 'run_ping_internet') {
                    result = await dualNetworkBridge.pingHostViaWifi('8.8.8.8');
                } else if (command === 'get_network_info') {
                    result = await dualNetworkBridge.getNetworkStatus();
                }
                supportSocketClient.sendCommandResult(command.toUpperCase(), result);
                addLog(`COMMAND_${command.toUpperCase()}`, result);
            },
            onSessionEnded: () => {
                setSessionCode('');
                setSessionType('');
                setPaired(false);
                setRouterUrl('');
                setLastConfig(null);
                addLog('SESSION_ENDED');
            },
        });

        return () => supportSocketClient.disconnect();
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
            addLog('SESSION_CREATED', res);
        } else {
            addLog('SESSION_CREATE_FAILED', res || {});
        }
    };

    const handleEndSession = () => {
        supportSocketClient.endSession();
        setSessionCode('');
        setSessionType('');
        setPaired(false);
    };

    return (
        <SafeAreaView style={[styles.safe, { backgroundColor: colors.bgApp }]}>
            {route === 'Home' && (
                <HomeScreen
                    connected={connected}
                    sessionCode={sessionCode}
                    sessionType={sessionType}
                    paired={paired}
                    gatewayIp={gatewayIp}
                    onGatewayIpChange={setGatewayIp}
                    onStartSession={handleStartSession}
                    onEndSession={handleEndSession}
                    onNavigate={setRoute}
                />
            )}
            {route === 'RouterBridge' && (
                <RouterBridgeScreen routerUrl={routerUrl} lastConfig={lastConfig} onBack={() => setRoute('Home')} />
            )}
            {route === 'Diagnostics' && <DiagnosticsScreen logs={logs} onBack={() => setRoute('Home')} />}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: { flex: 1 },
});