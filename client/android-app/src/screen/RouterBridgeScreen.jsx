import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useAppTheme } from '../theme/ThemeContext';
import {
    buildAuthWatcherScript,
    buildLogoutScript,
    buildPanelActionScript,
    resolveRouterAdapter,
} from '../routers/routerRegistry';

export function RouterBridgeScreen({
    routerUrl,
    lastConfig,
    pendingLogin,
    panelAction,
    resetSignal,
    onConsumePendingLogin,
    onConsumePanelAction,
    onAuthEvent,
    onSnapshot,
    onBack,
}) {
    const { colors, radii } = useAppTheme();
    const webViewRef = useRef(null);
    const loginPhaseRef = useRef('IDLE'); // IDLE | SUBMITTED | VERIFIED | FAILED
    const submittedAtRef = useRef(0);
    const sawPasswordFieldRef = useRef(false);
    const lastSnapshotAtRef = useRef(0);

    const [webViewKey, setWebViewKey] = useState(1);
    const [pageLoaded, setPageLoaded] = useState(false);
    const [statusText, setStatusText] = useState('Idle');
    const [statusColor, setStatusColor] = useState(colors.textSecondary);

    // নতুন লগইন চেষ্টা এলে আগের রেফ ও স্টেট পরিষ্কার করে স্ক্রিপ্ট ইনজেক্ট করা
    useEffect(() => {
        if (!pendingLogin) return;
        loginPhaseRef.current = 'IDLE';
        sawPasswordFieldRef.current = false;
        submittedAtRef.current = 0;
        lastSnapshotAtRef.current = 0;
        setStatusText('Preparing login...');
        setStatusColor(colors.accent);
    }, [pendingLogin?.attemptId]);

    useEffect(() => {
        if (pendingLogin && pageLoaded && webViewRef.current) {
            const adapter = resolveRouterAdapter({ url: routerUrl });
            const script = adapter.buildLoginInjectionScript({
                attemptId: pendingLogin.attemptId,
                requireUsername: pendingLogin.authMode === 'USERNAME_PASSWORD',
                username: pendingLogin.username || '',
                password: pendingLogin.password || '',
            });
            loginPhaseRef.current = 'SUBMITTED';
            submittedAtRef.current = Date.now();
            setStatusText('Submitting credentials automatically...');
            setStatusColor(colors.accent);
            webViewRef.current.injectJavaScript(script);
            onConsumePendingLogin?.();
        }
    }, [pendingLogin, pageLoaded, routerUrl]);

    // Web Dashboard থেকে আসা panel action (Refresh / Clients / Wireless / WAN / Logout)
    useEffect(() => {
        if (!panelAction || !webViewRef.current) return;
        if (panelAction.action === 'router_refresh_snapshot') {
            lastSnapshotAtRef.current = 0;
            webViewRef.current.injectJavaScript(buildAuthWatcherScript());
        } else {
            webViewRef.current.injectJavaScript(buildPanelActionScript(panelAction.action));
            if (panelAction.action === 'router_logout') {
                loginPhaseRef.current = 'IDLE';
                sawPasswordFieldRef.current = false;
                setStatusText('Logged out');
                setStatusColor(colors.textSecondary);
                setTimeout(() => {
                    webViewRef.current?.clearCache?.(true);
                    setWebViewKey((k) => k + 1);
                }, 700);
            }
        }
        onConsumePanelAction?.();
    }, [panelAction?.id]);

    useEffect(() => {
        if (!resetSignal) return;
        if (webViewRef.current) {
            webViewRef.current.injectJavaScript(buildLogoutScript());
            webViewRef.current.clearCache?.(true);
        }
        loginPhaseRef.current = 'IDLE';
        sawPasswordFieldRef.current = false;
        setWebViewKey((k) => k + 1);
    }, [resetSignal]);

    const handleLogoutReset = () => {
        if (webViewRef.current) {
            webViewRef.current.injectJavaScript(buildLogoutScript());
            webViewRef.current.clearCache?.(true);
        }
        loginPhaseRef.current = 'IDLE';
        sawPasswordFieldRef.current = false;
        setStatusText('Session reset & cleared');
        setStatusColor(colors.textSecondary);
        setTimeout(() => setWebViewKey((k) => k + 1), 600);
    };

    const handleMessage = (event) => {
        let data;
        try {
            data = JSON.parse(event.nativeEvent.data);
        } catch {
            return;
        }

        if (data.type === 'ALREADY_LOGGED_IN') {
            loginPhaseRef.current = 'VERIFIED';
            setStatusText('Already logged in (inside router panel)');
            setStatusColor(colors.success);
            onAuthEvent?.({
                ok: true,
                message: `ALREADY_LOGGED_IN: ${data.title || data.url}`,
            });
            return;
        }

        if (data.type === 'LOGIN_FORM_NOT_FOUND') {
            loginPhaseRef.current = 'FAILED';
            setStatusText('Login input not found (page may be custom or already loading)');
            setStatusColor(colors.danger);
            onAuthEvent?.({
                ok: false,
                message: `LOGIN_FORM_NOT_FOUND at ${data.url || routerUrl}`,
            });
            return;
        }

        if (data.type === 'LOGIN_SUBMITTED') {
            setStatusText(data.hasSubmitBtn ? 'Login clicked, verifying...' : 'Submitted via Enter, verifying...');
            setStatusColor(colors.accent);
            return;
        }

        if (data.type === 'AUTH_STATE') {
            if (data.hasPasswordInput && !data.hasDashboardNav) {
                sawPasswordFieldRef.current = true;
            }

            if (data.snapshot) {
                const now = Date.now();
                if (now - lastSnapshotAtRef.current > 2500) {
                    lastSnapshotAtRef.current = now;
                    onSnapshot?.(data.snapshot);
                }
            }

            if (loginPhaseRef.current === 'SUBMITTED') {
                const elapsed = Date.now() - submittedAtRef.current;

                if (data.singleSessionError) {
                    loginPhaseRef.current = 'FAILED';
                    setStatusText('Router says another session is active — tap Reset');
                    setStatusColor(colors.danger);
                    onAuthEvent?.({
                        ok: false,
                        message: 'SINGLE_SESSION_CONFLICT: logout previous router session first',
                    });
                    return;
                }

                if (data.errorDetected) {
                    loginPhaseRef.current = 'FAILED';
                    setStatusText('Login Failed (incorrect password or rejected)');
                    setStatusColor(colors.danger);
                    onAuthEvent?.({
                        ok: false,
                        message: `LOGIN_FAILED: router rejected credentials (${data.url})`,
                    });
                    return;
                }

                if (data.hasDashboardNav || (!data.hasPasswordInput && sawPasswordFieldRef.current && elapsed > 1200 && data.textLength > 40)) {
                    loginPhaseRef.current = 'VERIFIED';
                    setStatusText('Login Verified (streaming router data)');
                    setStatusColor(colors.success);
                    onAuthEvent?.({
                        ok: true,
                        message: `LOGIN_VERIFIED: ${data.title || data.url}`,
                    });
                    return;
                }

                if (data.hasPasswordInput && elapsed > 9000) {
                    loginPhaseRef.current = 'FAILED';
                    setStatusText('Still on login screen (check password or button)');
                    setStatusColor(colors.danger);
                    onAuthEvent?.({
                        ok: false,
                        message: 'LOGIN_FAILED: still on password screen after submit',
                    });
                }
            }
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.bgApp }]}>
            <View style={[styles.header, { backgroundColor: colors.bgSurface, borderColor: colors.border }]}>
                <Pressable style={[styles.smallBtn, { backgroundColor: colors.bgSubtle, borderRadius: radii.sm }]} onPress={onBack}>
                    <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>← Home</Text>
                </Pressable>
                <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.textPrimary, fontWeight: '700' }} numberOfLines={1}>
                        {routerUrl || 'Waiting for login request...'}
                    </Text>
                    <Text style={{ color: statusColor, fontSize: 12 }} numberOfLines={1}>
                        {statusText}
                    </Text>
                </View>
                <Pressable style={[styles.smallBtn, { backgroundColor: colors.bgSubtle, borderRadius: radii.sm }]} onPress={handleLogoutReset}>
                    <Text style={{ color: colors.danger, fontWeight: '600' }}>Reset</Text>
                </Pressable>
            </View>

            {lastConfig && (
                <View style={[styles.banner, { backgroundColor: colors.bgSurface, borderColor: colors.border }]}>
                    <Text style={{ color: colors.success, fontWeight: '700' }}>Setup Config Received</Text>
                    <Text style={{ color: colors.textSecondary }}>
                        PPPoE: {lastConfig.pppoeUsername || '-'} | Wi-Fi: {lastConfig.wifiSsid || '-'}
                    </Text>
                </View>
            )}

            {routerUrl ? (
                <WebView
                    key={`${routerUrl}-${webViewKey}`}
                    ref={webViewRef}
                    source={{ uri: routerUrl }}
                    style={{ flex: 1 }}
                    javaScriptEnabled
                    domStorageEnabled
                    cacheEnabled={false}
                    mixedContentMode="always"
                    injectedJavaScript={buildAuthWatcherScript()}
                    onLoadStart={() => {
                        setPageLoaded(false);
                        setStatusText('Loading router panel...');
                        setStatusColor(colors.textSecondary);
                    }}
                    onLoadEnd={() => {
                        setPageLoaded(true);
                        webViewRef.current?.injectJavaScript(buildAuthWatcherScript());
                    }}
                    onError={(e) => {
                        setStatusText(`Load Error: ${e.nativeEvent.description}`);
                        setStatusColor(colors.danger);
                        onAuthEvent?.({
                            ok: false,
                            message: `WEBVIEW_ERROR: ${e.nativeEvent.description}`,
                        });
                    }}
                    onMessage={handleMessage}
                />
            ) : (
                <View style={styles.empty}>
                    <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>
                        অফিসের Web Dashboard থেকে Open Panel & Send Login পাঠালে এখানে অটো-লগইন হয়ে রাউটারের ডেটা ড্যাশবোর্ডে পাঠানো হবে।
                    </Text>
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderBottomWidth: 1 },
    smallBtn: { paddingHorizontal: 10, paddingVertical: 8 },
    banner: { padding: 12, borderBottomWidth: 1 },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
});                                          