import { NativeModules, Platform } from 'react-native';

const NativeDualNetwork = NativeModules.DualNetworkModule || null;

export const dualNetworkBridge = {
    isNativeAvailable() {
        return Platform.OS === 'android' && Boolean(NativeDualNetwork);
    },

    async requestCellularNetwork() {
        if (this.isNativeAvailable() && NativeDualNetwork.requestCellularNetwork) {
            return NativeDualNetwork.requestCellularNetwork();
        }
        return { ok: false, cellularReady: false, mode: 'EXPO_GO_LIMITED' };
    },

    async releaseCellularNetwork() {
        if (this.isNativeAvailable() && NativeDualNetwork.releaseCellularNetwork) {
            return NativeDualNetwork.releaseCellularNetwork();
        }
        return { ok: true };
    },

    async getNetworkStatus() {
        if (this.isNativeAvailable() && NativeDualNetwork.getNetworkStatus) {
            return NativeDualNetwork.getNetworkStatus();
        }
        return {
            ok: false,
            simReady: false,
            mobileDataEnabled: false,
            cellularReady: false,
            wifiReady: false,
            gatewayIp: '192.168.0.1',
            wifiLocalIp: null,
            mode: 'EXPO_GO_LIMITED',
            note: 'Real Dual-Network requires USB Dev Build',
        };
    },

    async pingHostViaWifi(host, timeoutMs = 4000) {
        if (this.isNativeAvailable() && NativeDualNetwork.pingHostViaWifi) {
            return NativeDualNetwork.pingHostViaWifi(host, timeoutMs);
        }
        return {
            ok: false,
            host,
            mode: 'EXPO_GO_LIMITED',
            error: 'Real ICMP Ping requires USB Dev Build',
        };
    },

    async probeRouterAdmin(gatewayIp) {
        if (this.isNativeAvailable() && NativeDualNetwork.probeRouterAdmin) {
            return NativeDualNetwork.probeRouterAdmin(gatewayIp);
        }
        return {
            ok: false,
            gatewayIp,
            mode: 'EXPO_GO_LIMITED',
            error: 'Wi-Fi bound router check requires USB Dev Build',
        };
    },

    async runSpeedTest(serverBaseUrl) {
        if (this.isNativeAvailable() && NativeDualNetwork.runLocalSpeedTest) {
            return NativeDualNetwork.runLocalSpeedTest(serverBaseUrl);
        }
        return {
            ok: false,
            mode: 'EXPO_GO_LIMITED',
            error: 'Wire-speed multi-stream test requires USB Dev Build',
        };
    },

    async scanDevices(gatewayIp) {
        if (this.isNativeAvailable() && NativeDualNetwork.scanLanDevices) {
            return NativeDualNetwork.scanLanDevices(gatewayIp || '');
        }
        return {
            ok: false,
            gatewayIp,
            devices: [],
            mode: 'EXPO_GO_LIMITED',
            error: 'Real LAN device sweep requires USB Dev Build',
        };
    },
};