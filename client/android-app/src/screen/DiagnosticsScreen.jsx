import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeContext';

export function DiagnosticsScreen({ logs, onBack }) {
    const { colors, radii } = useAppTheme();

    return (
        <View style={[styles.container, { backgroundColor: colors.bgApp }]}>
            <View style={[styles.header, { backgroundColor: colors.bgSurface, borderColor: colors.border }]}>
                <Pressable style={[styles.backBtn, { backgroundColor: colors.bgSubtle, borderRadius: radii.sm }]} onPress={onBack}>
                    <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>← Home</Text>
                </Pressable>
                <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>Live Diagnostics & Logs</Text>
            </View>

            <ScrollView contentContainerStyle={styles.list}>
                {logs.length === 0 ? (
                    <Text style={{ color: colors.textSecondary }}>No diagnostic logs yet.</Text>
                ) : (
                    logs.map((item) => (
                        <View
                            key={item.id}
                            style={[styles.item, { backgroundColor: colors.bgSurface, borderColor: colors.border, borderRadius: radii.sm }]}
                        >
                            <Text style={{ color: colors.accent, fontWeight: '700' }}>
                                [{item.time}] {item.title}
                            </Text>
                            <Text style={{ color: colors.textSecondary, marginTop: 4 }}>
                                {JSON.stringify(item.detail)}
                            </Text>
                        </View>
                    ))
                )}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: 1 },
    backBtn: { paddingHorizontal: 12, paddingVertical: 8 },
    list: { padding: 16, gap: 10 },
    item: { padding: 12, borderWidth: 1 },
});