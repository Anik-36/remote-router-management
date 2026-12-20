const isProduction = process.env.NODE_ENV === 'production';
const isDebug = process.env.DEBUG_MODE === 'true' || !isProduction;

const mapPrismaError = (err) => {
    if (err?.code === 'P2002') {
        return { statusCode: 409, message: 'Duplicate record violates unique constraint' };
    }
    if (err?.code === 'P2025') {
        return { statusCode: 404, message: 'Requested record not found' };
    }
    return null;
};

const errorHandler = (err, req, res, next) => {
    const mapped = mapPrismaError(err);
    const statusCode = mapped?.statusCode || err.statusCode || 500;
    const message =
        mapped?.message ||
        (isProduction && statusCode === 500
            ? 'Internal Server Error'
            : err.message || 'Internal Server Error');

    if (isProduction) {
        console.error(
            JSON.stringify({
                level: 'error',
                source: 'express',
                requestId: req.requestId,
                statusCode,
                message: err.message,
            })
        );
    } else {
        console.error('[HTTP:DEBUG:ERROR]', {
            requestId: req.requestId,
            statusCode,
            code: err.code,
            message: err.message,
            stack: err.stack,
        });
    }

    res.status(statusCode).json({
        success: false,
        requestId: req.requestId,
        message,
        ...(isDebug && {
            debug: {
                code: err.code || null,
                name: err.name || 'Error',
                stack: err.stack,
            },
        }),
    });
};

export default errorHandler;