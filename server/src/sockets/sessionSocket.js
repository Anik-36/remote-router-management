import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function generateSessionCode() {
    return String(Math.floor(100000 + Math.random() * 900000));
}

export function registerSessionSockets(io) {
    io.on("connection", (socket) => {
        console.log(`Socket connected: ${socket.id}`);

        // ১. কাস্টমার অ্যাপ নতুন সেশন তৈরি করবে (Troubleshooting বা New Router Setup)
        socket.on("customer:create_session", async (payload = {}, callback) => {
            try {
                const sessionCode = generateSessionCode();
                const type =
                    payload.type === "NEW_ROUTER_SETUP" ? "NEW_ROUTER_SETUP" : "TROUBLESHOOT";

                const session = await prisma.session.create({
                    data: {
                        sessionCode,
                        type,
                        status: "WAITING",
                        customerName: payload.customerName || null,
                        customerPhone: payload.customerPhone || null,
                        gatewayIp: payload.gatewayIp || null,
                    },
                });

                socket.join(sessionCode);
                socket.data.sessionCode = sessionCode;
                socket.data.role = "CUSTOMER";

                const response = { ok: true, sessionCode: session.sessionCode, type: session.type };
                callback?.(response);
            } catch (error) {
                callback?.({ ok: false, error: error.message });
            }
        });

        // ২. অফিসের এজেন্ট ৬-ডিজিট কোড দিয়ে সেশনে জয়েন করবে
        socket.on("agent:join_session", async ({ sessionCode, agentId }, callback) => {
            try {
                const session = await prisma.session.findUnique({
                    where: { sessionCode },
                });

                if (!session || session.status === "CLOSED") {
                    return callback?.({ ok: false, error: "Invalid or closed session code." });
                }

                const updated = await prisma.session.update({
                    where: { id: session.id },
                    data: {
                        status: "ACTIVE",
                        agentId: agentId || null,
                    },
                });

                socket.join(sessionCode);
                socket.data.sessionCode = sessionCode;
                socket.data.role = "AGENT";

                io.to(sessionCode).emit("session:paired", {
                    sessionCode,
                    type: updated.type,
                    gatewayIp: updated.gatewayIp,
                    status: updated.status,
                });

                callback?.({ ok: true, session: updated });
            } catch (error) {
                callback?.({ ok: false, error: error.message });
            }
        });

        // ৩. ডায়াগনস্টিক কমান্ড পাঠানো (Web -> App)
        socket.on("command:run", ({ sessionCode, command, params }) => {
            socket.to(sessionCode).emit("command:run", { command, params });
        });

        // ৪. ডায়াগনস্টিক রেজাল্ট পাঠানো (App -> Web + DB Log)
        socket.on("command:result", async ({ sessionCode, type, payload }) => {
            try {
                const session = await prisma.session.findUnique({
                    where: { sessionCode },
                });

                if (session) {
                    await prisma.diagnosticLog.create({
                        data: {
                            sessionId: session.id,
                            type,
                            payload,
                        },
                    });
                }
            } catch (error) {
                console.error("Failed to save diagnostic log:", error.message);
            }

            socket.to(sessionCode).emit("command:result", { type, payload });
        });

        // ৫. নতুন রাউটার সেটআপের কনফিগারেশন পাঠানো (Web -> App)
        socket.on("router:push_config", async ({ sessionCode, configData }) => {
            try {
                const session = await prisma.session.findUnique({
                    where: { sessionCode },
                });

                if (session) {
                    await prisma.routerSetupConfig.upsert({
                        where: { sessionId: session.id },
                        update: {
                            routerBrand: configData.routerBrand || null,
                            pppoeUsername: configData.pppoeUsername || null,
                            wifiSsid: configData.wifiSsid || null,
                            setupStatus: "IN_PROGRESS",
                        },
                        create: {
                            sessionId: session.id,
                            routerBrand: configData.routerBrand || null,
                            pppoeUsername: configData.pppoeUsername || null,
                            wifiSsid: configData.wifiSsid || null,
                            setupStatus: "IN_PROGRESS",
                        },
                    });
                }
            } catch (error) {
                console.error("Failed to save router setup config:", error.message);
            }

            // পাসওয়ার্ড শুধু লাইভ সকেটে পাঠানো হচ্ছে, ডাটাবেসে সংরক্ষণ করা হচ্ছে না (নিরাপত্তার জন্য)
            socket.to(sessionCode).emit("router:apply_config", configData);
        });

        // ৬. সেশন শেষ করা
        socket.on("session:end", async ({ sessionCode }) => {
            try {
                await prisma.session.update({
                    where: { sessionCode },
                    data: { status: "CLOSED", endedAt: new Date() },
                });
            } catch (error) {
                console.error("Failed to close session:", error.message);
            }

            io.to(sessionCode).emit("session:ended", { sessionCode });
        });

        socket.on("disconnect", () => {
            console.log(`Socket disconnected: ${socket.id}`);
        });
    });
}