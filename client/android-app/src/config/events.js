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

export const SESSION_TYPES = Object.freeze({
    TROUBLESHOOT: 'TROUBLESHOOT',
    NEW_ROUTER_SETUP: 'NEW_ROUTER_SETUP',
});