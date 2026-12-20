import crypto from 'crypto';

const isDebug =
    process.env.DEBUG_MODE === 'true' || process.env.NODE_ENV !== 'production';

const debugMiddleware = (req, res, next) => {
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    const startTime = process.hrtime.bigint();

    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    if (isDebug) {
        console.log('[HTTP:DEBUG:REQ]', {
            requestId,
            method: req.method,
            url: req.originalUrl,
            ip: req.ip,
            query: req.query,
            body: req.body,
        });
    }

    res.on('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - startTime) / 1e6;

        if (isDebug) {
            console.log('[HTTP:DEBUG:RES]', {
                requestId,
                method: req.method,
                url: req.originalUrl,
                statusCode: res.statusCode,
                durationMs: Number(durationMs.toFixed(2)),
            });
        } else if (res.statusCode >= 400) {
            console.warn(
                JSON.stringify({
                    level: 'warn',
                    source: 'http',
                    requestId,
                    method: req.method,
                    url: req.originalUrl,
                    statusCode: res.statusCode,
                    durationMs: Number(durationMs.toFixed(2)),
                })
            );
        }
    });

    next();
};

export default debugMiddleware;