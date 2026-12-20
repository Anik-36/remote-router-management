export const SOCKET_EVENTS = Object.freeze({
    CUSTOMER_CREATE_SESSION: 'customer:create_session',
    AGENT_JOIN_SESSION: 'agent:join_session',
    SESSION_PAIRED: 'session:paired',
    SESSION_END: 'session:end',
    SESSION_ENDED: 'session:ended',

    ROUTER_LOGIN_REQUEST: 'router:login_request',
    ROUTER_LOGIN_RESULT: 'router:login_result',
    ROUTER_PUSH_CONFIG: 'router:push_config',
    ROUTER_APPLY_CONFIG: 'router:apply_config',

    COMMAND_RUN: 'command:run',
    COMMAND_RESULT: 'command:result',
});

export const DIAGNOSTIC_COMMANDS = Object.freeze([
    { id: 'get_network_info', label: 'Network Info' },
    { id: 'run_ping_gateway', label: 'Ping Router' },
    { id: 'run_ping_internet', label: 'Ping Internet' },
    { id: 'run_speed_test', label: 'Speed Test' },
    { id: 'scan_devices', label: 'Connected Devices' },
]);