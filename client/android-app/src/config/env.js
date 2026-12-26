export const APP_ENV = Object.freeze({
    apiUrl: process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:4000',
    socketUrl: process.env.EXPO_PUBLIC_SOCKET_URL || 'http://10.0.2.2:4000',
    speedtestUrl: process.env.EXPO_PUBLIC_SPEEDTEST_URL || '',
    debugMode: process.env.EXPO_PUBLIC_DEBUG_MODE !== 'false',
});