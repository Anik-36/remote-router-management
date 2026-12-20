import { NativeModules, Platform } from 'react-native';

const NativeDualNetwork = NativeModules.DualNetworkModule || null;

export const dualNetworkBridge = {
    isNativeAvailable() {
        return Platform.OS === 'android' && Boolean(NativeDualNetwork);
    },

    async getNetworkStatus() {
        if (this.isNativeAvailable() && NativeDualNetwork.getNetworkStatus) {
            return NativeDualNetwork.getNetworkStatus();
        }
        return {
            cellularReady: false,
            wifiReady: true,
            gatewayIp: '192.168.0.1',
            mode: 'FALLBACK_JS',
        };
    },

    async pingHostViaWifi(host, timeoutMs = 2000) {
        const startedAt = Date.now();
        if (this.isNativeAvailable() && NativeDualNetwork.pingHostViaWifi) {
            return NativeDualNetwork.pingHostViaWifi(host, timeoutMs);
        }
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            await fetch(`http://${host}/`, { method: 'HEAD', signal: controller.signal });
            clearTimeout(timer);
            return { ok: true, host, rttMs: Date.now() - startedAt, mode: 'FALLBACK_FETCH' };
        } catch (error) {
            return { ok: false, host, rttMs: Date.now() - startedAt, error: error.message };
        }
    },

    async probeRouterAdmin(gatewayIp) {
        if (this.isNativeAvailable() && NativeDualNetwork.probeRouterAdmin) {
            return NativeDualNetwork.probeRouterAdmin(gatewayIp);
        }
        return this.pingHostViaWifi(gatewayIp, 3000);
    },
};