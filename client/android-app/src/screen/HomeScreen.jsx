import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeContext';
import { SESSION_TYPES } from '../config/events';

export function HomeScreen({
    connected,
    sessionCode,
    sessionType,
    paired,
    gatewayIp,
    onGatewayIpChange,
    onStartSession,
    onEndSession,
    onNavigate,
}) {
    const { colors, spacing, radii, toggleMode, mode } = useAppTheme();
    const [customerName, setCustomerName] = useState('');
    const [customerPhone, setCustomerPhone] = useState('');

    const requestConsentAndCreate = (type) => {
        Alert.alert(
            'ISP সাপোর্ট অনুমতি',
            'আপনি কি এই সেশনের জন্য ISP সাপোর্ট টিমকে আপনার লোকাল রাউটার চেক ও কনফিগার করার অনুমতি দিচ্ছেন?',
            [
                { text: 'বাতিল', style: 'cancel' },
                {
                    text: 'অনুমতি দিন',
                    onPress: () => onStartSession({ type, customerName, customerPhone, gatewayIp }),
                },
            ]
        );
    };

    return (
        <ScrollView contentContainerStyle={[styles.container, { backgroundColor: colors.bgApp, padding: spacing.md }]}>
            <View style={[styles.card, { backgroundColor: colors.bgSurface, borderColor: colors.border, borderRadius: radii.md }]}>
                <Text style={[styles.title, { color: colors.textPrimary }]}>ISP Router Support</Text>
                <Text style={{ color: connected ? colors.success : colors.danger }}>
                    {connected ? 'Server Online' : 'Server Offline'} | Gateway: {gatewayIp || '-'}
                </Text>
                <Pressable
                    style={[styles.btn, { backgroundColor: colors.bgSubtle, borderColor: colors.border, borderWidth: 1, marginTop: 10 }]}
                    onPress={toggleMode}
                >
                    <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>
                        Theme: {mode === 'dark' ? 'Dark → Light' : 'Light → Dark'}
                    </Text>
                </Pressable>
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
                            style={[styles.btn, { backgroundColor: colors.accent }]}
                            onPress={() => requestConsentAndCreate(SESSION_TYPES.TROUBLESHOOT)}
                        >
                            <Text style={styles.btnText}>Start Troubleshoot Session</Text>
                        </Pressable>
                        <Pressable
                            style={[styles.btn, { backgroundColor: colors.success, marginTop: 8 }]}
                            onPress={() => requestConsentAndCreate(SESSION_TYPES.NEW_ROUTER_SETUP)}
                        >
                            <Text style={styles.btnText}>Start New Router Setup</Text>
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
    container: { gap: 14 },
    card: { padding: 16, borderWidth: 1, gap: 10 },
    title: { fontSize: 20, fontWeight: '700' },
    sectionTitle: { fontSize: 16, fontWeight: '700' },
    code: { fontSize: 32, fontWeight: '800', letterSpacing: 4 },
    input: { borderWidth: 1, borderRadius: 8, padding: 10 },
    btn: { padding: 12, borderRadius: 8, alignItems: 'center' },
    btnText: { color: '#FFFFFF', fontWeight: '700' },
    row: { flexDirection: 'row', gap: 10 },
});