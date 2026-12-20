import { Server } from 'socket.io';

let io;

const isDebug =
    process.env.DEBUG_MODE === 'true' || process.env.NODE_ENV !== 'production';

export const initSocket = (httpServer) => {
    io = new Server(httpServer, {
        cors: {
            origin: process.env.CLIENT_URL || '*',
            methods: ['GET', 'POST'],
        },
    });

    io.on('connection', (socket) => {
        const clientCount = io.engine.clientsCount;

        if (isDebug) {
            console.log('[SOCKET:DEBUG:CONNECT]', {
                id: socket.id,
                ip: socket.handshake.address,
                transport: socket.conn.transport.name,
                activeClients: clientCount,
                query: socket.handshake.query,
            });

            socket.onAny((event, ...args) => {
                console.log('[SOCKET:DEBUG:EVENT_IN]', {
                    socketId: socket.id,
                    event,
                    payload: args,
                });
            });
        }

        socket.on('disconnect', (reason) => {
            if (isDebug) {
                console.log('[SOCKET:DEBUG:DISCONNECT]', {
                    socketId: socket.id,
                    reason,
                    remainingClients: io.engine.clientsCount,
                });
            }
        });

        socket.on('error', (err) => {
            console.error('[SOCKET:ERROR]', {
                socketId: socket.id,
                message: err.message,
                ...(isDebug && { stack: err.stack }),
            });
        });
    });

    return io;
};

export const getIO = () => {
    if (!io) {
        throw new Error('Socket.io not initialized!');
    }
    return io;
};

export const emitDebugAware = (event, payload) => {
    const instance = getIO();
    if (isDebug) {
        console.log('[SOCKET:DEBUG:EMIT]', {
            event,
            rooms: instance.sockets.adapter.rooms.size,
            payload,
        });
    }
    instance.emit(event, payload);
};