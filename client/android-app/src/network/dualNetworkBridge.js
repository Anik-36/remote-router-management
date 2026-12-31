import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

const NativeDualNetwork = NativeModules.DualNetworkModule || null;
const eventEmitter = NativeDualNetwork ? new NativeEventEmitter(NativeDualNetwork) : null;

export const dualNetworkBridge = {
    isNativeAvailable() {
        return Platform.OS === 'android' && Boolean(NativeDualNetwork);
    },

    subscribeCellularSocket(listener) {
        if (!eventEmitter) return { remove: () => { } };
        return eventEmitter.addListener('DualNetSocketEvent', listener);
    },

    async startCellularSocket(serverUrl) {
        if (this.isNativeAvailable() && NativeDualNetwork.startCellularSocket) {
            return NativeDualNetwork.startCellularSocket(serverUrl);
        }
        return { ok: false, error: 'NATIVE_MODULE_UNAVAILABLE' };
    },

    async sendCellularPacket(packet) {
        if (this.isNativeAvailable() && NativeDualNetwork.sendCellularPacket) {
            return NativeDualNetwork.sendCellularPacket(packet);
        }
        return false;
    },

    async stopCellularSocket() {
        if (this.isNativeAvailable() && NativeDualNetwork.stopCellularSocket) {
            return NativeDualNetwork.stopCellularSocket();
        }
        return true;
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
            wifiHasInternet: false,
            wifiBand: 'Unknown',
            gatewayIp: '192.168.0.1',
            wifiLocalIp: null,
            mode: 'EXPO_GO_LIMITED',
            note: 'Real Dual-Network requires Native Android APK',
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
            error: 'Real ICMP Ping requires Native Android APK',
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
            error: 'Wi-Fi bound router check requires Native Android APK',
        };
    },

    async runSpeedTest(serverBaseUrl) {
        if (this.isNativeAvailable() && NativeDualNetwork.runLocalSpeedTest) {
            return NativeDualNetwork.runLocalSpeedTest(serverBaseUrl);
        }
        return {
            ok: false,
            mode: 'EXPO_GO_LIMITED',
            error: 'Wire-speed multi-stream test requires Native Android APK',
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
            error: 'Real LAN device sweep requires Native Android APK',
        };
    },
};