import { io } from "socket.io-client";

const SERVER_URL = process.env.SOCKET_URL || "http://127.0.0.1:4000";
const socket = io(SERVER_URL, { transports: ["websocket", "polling"] });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

socket.on("connect", () => {
    console.log("[PASS] Connected to server:", SERVER_URL);

    socket.emit(
        "customer:create_session",
        { type: "TROUBLESHOOT", gatewayIp: "192.168.0.1", customerName: "Smoke Test" },
        async (created) => {
            if (!created?.ok || !created.sessionCode) {
                console.error("[FAIL] Session create failed:", created);
                socket.disconnect();
                process.exit(1);
            }

            const code = created.sessionCode;
            console.log("[PASS] Session created:", code);

            const agent = io(SERVER_URL, { transports: ["websocket", "polling"] });
            agent.on("connect", () => {
                agent.emit("agent:join_session", { sessionCode: code, agentId: null }, async (joined) => {
                    if (!joined?.ok) {
                        console.error("[FAIL] Agent join failed:", joined);
                        agent.disconnect();
                        socket.disconnect();
                        process.exit(1);
                    }
                    console.log("[PASS] Agent joined session:", code);

                    agent.emit("command:run", { sessionCode: code, command: "get_network_info", params: {} });
                    await wait(300);

                    socket.emit("command:result", {
                        sessionCode: code,
                        type: "GET_NETWORK_INFO",
                        payload: { gatewayIp: "192.168.0.1", ok: true },
                    });
                    await wait(300);

                    socket.emit("session:end", { sessionCode: code });
                    await wait(300);

                    console.log("[PASS] Smoke test finished. Audit endpoint: /api/sessions/" + code + "/audit");
                    agent.disconnect();
                    socket.disconnect();
                    process.exit(0);
                });
            });
        }
    );
});

socket.on("connect_error", (err) => {
    console.error("[FAIL] Socket connect error:", err.message);
    process.exit(1);
});