import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useAppTheme } from '../theme/ThemeContext';

export function RouterBridgeScreen({ routerUrl, lastConfig, onBack }) {
    const { colors, radii } = useAppTheme();

    return (
        <View style={[styles.container, { backgroundColor: colors.bgApp }]}>
            <View style={[styles.header, { backgroundColor: colors.bgSurface, borderColor: colors.border }]}>
                <Pressable style={[styles.backBtn, { backgroundColor: colors.bgSubtle, borderRadius: radii.sm }]} onPress={onBack}>
                    <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>← Home</Text>
                </Pressable>
                <Text style={{ color: colors.textPrimary, fontWeight: '700' }} numberOfLines={1}>
                    {routerUrl || 'Waiting for login request...'}
                </Text>
            </View>

            {lastConfig && (
                <View style={[styles.banner, { backgroundColor: colors.bgSurface, borderColor: colors.border }]}>
                    <Text style={{ color: colors.success, fontWeight: '700' }}>Setup Config Received</Text>
                    <Text style={{ color: colors.textSecondary }}>
                        Brand: {lastConfig.routerBrand || '-'} | PPPoE: {lastConfig.pppoeUsername || '-'} | Wi-Fi: {lastConfig.wifiSsid || '-'}
                    </Text>
                </View>
            )}

            {routerUrl ? (
                <WebView source={{ uri: routerUrl }} style={{ flex: 1 }} />
            ) : (
                <View style={styles.empty}>
                    <Text style={{ color: colors.textSecondary }}>
                        অফিসের Web Dashboard থেকে Login Request পাঠালে রাউটার প্যানেল এখানে খুলবে।
                    </Text>
                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1 },
    backBtn: { paddingHorizontal: 12, paddingVertical: 8 },
    banner: { padding: 12, borderBottomWidth: 1 },
    empty: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
});