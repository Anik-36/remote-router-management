import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { SESSION_TYPES } from '../config/events';
import { APP_ENV } from '../config/env';

export function HomeScreen({
    connected,
    lastError,
    netStatus,
    sessionCode,
    sessionType,
    paired,
    gatewayIp,
    onGatewayIpChange,
    onReconnect,
    onStartSession,
    onEndSession,
    onNavigate,
}) {
    const { colors, spacing, radii, toggleMode, mode } = useAppTheme();
    const [customerName, setCustomerName] = useState('');
    const [customerPhone, setCustomerPhone] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const requestConsentAndCreate = (type) => {
        if (!connected) {
            Alert.alert('সার্ভার অফলাইন', `আগে সার্ভার কানেক্ট হোক: ${APP_ENV.socketUrl}`);
            return;
        }
        Alert.alert(
            'ISP সাপোর্ট অনুমতি',
            'আপনি কি এই সেশনের জন্য ISP সাপোর্ট টিমকে আপনার লোকাল রাউটার চেক ও কনফিগার করার অনুমতি দিচ্ছেন?',
            [
                { text: 'বাতিল', style: 'cancel' },
                {
                    text: 'অনুমতি দিন',
                    onPress: async () => {
                        setSubmitting(true);
                        const res = await onStartSession({ type, customerName, customerPhone, gatewayIp });
                        setSubmitting(false);
                        if (!res?.ok) {
                            Alert.alert('সেশন তৈরি হয়নি', res?.error || 'Unknown error');
                        }
                    },
                },
            ]
        );
    };

    const isDark = mode === 'dark';

    return (
        <ScrollView contentContainerStyle={[styles.container, { backgroundColor: colors.bgApp, padding: spacing.md }]}>
            <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.border, borderRadius: radii.md }]}>
                <View style={styles.headerRow}>
                    <Text style={[styles.title, { color: colors.textPrimary }]}>ISP Router Support</Text>
                    <View style={styles.toggleRow}>
                        <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                            {isDark ? 'Dark' : 'Light'}
                        </Text>
                        <Switch
                            value={isDark}
                            onValueChange={toggleMode}
                            trackColor={{ false: '#CBD5E1', true: colors.accent }}
                            thumbColor="#FFFFFF"
                        />
                    </View>
                </View>

                <Text style={{ color: connected ? colors.success : colors.danger, fontWeight: '600' }}>
                    {connected ? 'Server Online' : 'Server Offline'} | Gateway: {gatewayIp || '-'}
                </Text>
                <Text style={{ color: colors.textSecondary, fontSize: 12 }}>URL: {APP_ENV.socketUrl}</Text>
                {netStatus ? (
                    <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
                        Wi-Fi: {netStatus.wifiReady ? netStatus.wifiLocalIp || 'ON' : 'OFF'} | Data Setting:{' '}
                        {netStatus.mobileDataEnabled ? 'ON' : 'OFF'} | Cellular Net:{' '}
                        {netStatus.cellularReady ? 'READY' : 'INACTIVE'}
                    </Text>
                ) : null}
                {lastError ? <Text style={{ color: colors.danger, fontSize: 12 }}>Error: {lastError}</Text> : null}

                {!connected ? (
                    <Pressable
                        style={[styles.btn, { backgroundColor: colors.bgSubtle, borderColor: colors.border, borderWidth: 1 }]}
                        onPress={onReconnect}
                    >
                        <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>Reconnect Now</Text>
                    </Pressable>
                ) : null}
            </View>

            <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.border, borderRadius: radii.md }]}>
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Session Code</Text>
                <Text style={[styles.code, { color: colors.accent }]}>{sessionCode || '------'}</Text>
                <Text style={{ color: colors.textSecondary }}>
                    Type: {sessionType || '-'} | Status: {paired ? 'Paired with Office' : 'Waiting'}
                </Text>

                <TextInput
                    placeholder="Customer Name (optional)"
                    placeholderTextColor={colors.textSecondary}
                    value={customerName}
                    onChangeText={setCustomerName}
                    style={[styles.input, { color: colors.textPrimary, backgroundColor: colors.bgSubtle, borderColor: colors.border }]}
                />
                <TextInput
                    placeholder="Customer Phone (optional)"
                    placeholderTextColor={colors.textSecondary}
                    value={customerPhone}
                    onChangeText={setCustomerPhone}
                    style={[styles.input, { color: colors.textPrimary, backgroundColor: colors.bgSubtle, borderColor: colors.border }]}
                />
                <TextInput
                    placeholder="Router Gateway IP (e.g. 192.168.0.1)"
                    placeholderTextColor={colors.textSecondary}
                    value={gatewayIp}
                    onChangeText={onGatewayIpChange}
                    style={[styles.input, { color: colors.textPrimary, backgroundColor: colors.bgSubtle, borderColor: colors.border }]}
                />

                {!sessionCode ? (
                    <>
                        <Pressable
                            style={[styles.btn, { backgroundColor: colors.accent, opacity: submitting ? 0.6 : 1 }]}
                            disabled={submitting}
                            onPress={() => requestConsentAndCreate(SESSION_TYPES.TROUBLESHOOT)}
                        >
                            <Text style={styles.btnText}>{submitting ? 'Creating...' : 'Start Troubleshoot Session'}</Text>
                        </Pressable>
                        <Pressable
                            style={[styles.btn, { backgroundColor: colors.success, marginTop: 8, opacity: submitting ? 0.6 : 1 }]}
                            disabled={submitting}
                            onPress={() => requestConsentAndCreate(SESSION_TYPES.NEW_ROUTER_SETUP)}
                        >
                            <Text style={styles.btnText}>{submitting ? 'Creating...' : 'Start New Router Setup'}</Text>
                        </Pressable>
                    </>
                ) : (
                    <Pressable style={[styles.btn, { backgroundColor: colors.danger }]} onPress={onEndSession}>
                        <Text style={styles.btnText}>End Session</Text>
                    </Pressable>
                )}
            </View>

            <View style={styles.row}>
                <Pressable
                    style={[styles.btn, { flex: 1, backgroundColor: colors.bgSurface, borderColor: colors.border, borderWidth: 1 }]}
                    onPress={() => onNavigate('RouterBridge')}
                >
                    <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>Router Bridge</Text>
                </Pressable>
                <Pressable
                    style={[styles.btn, { flex: 1, backgroundColor: colors.bgSurface, borderColor: colors.border, borderWidth: 1 }]}
                    onPress={() => onNavigate('Diagnostics')}
                >
                    <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>Diagnostics</Text>
                </Pressable>
            </View>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { gap: 14, flexGrow: 1 },
    card: { padding: 16, borderWidth: 1, gap: 10 },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    title: { fontSize: 20, fontWeight: '700' },
    sectionTitle: { fontSize: 16, fontWeight: '700' },
    code: { fontSize: 32, fontWeight: '800', letterSpacing: 4 },
    input: { borderWidth: 1, borderRadius: 8, padding: 10 },
    btn: { padding: 12, borderRadius: 8, alignItems: 'center' },
    btnText: { color: '#FFFFFF', fontWeight: '700' },
    row: { flexDirection: 'row', gap: 10 },
});