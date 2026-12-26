import crypto from 'crypto';
import { Router } from 'express';

const router = Router();

const CHUNK_SIZE = 64 * 1024;
const MIN_BYTES = 1 * 1024 * 1024;
const MAX_BYTES = 50 * 1024 * 1024;
const RANDOM_CHUNK = crypto.randomBytes(CHUNK_SIZE);

router.get('/ping', (req, res) => {
    res.set({
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        Pragma: 'no-cache',
    });
    res.status(204).end();
});

router.get('/download', (req, res) => {
    const requested = Number(req.query.bytes) || 25 * 1024 * 1024;
    const totalBytes = Math.min(Math.max(requested, MIN_BYTES), MAX_BYTES);

    res.set({
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(totalBytes),
        'Content-Encoding': 'identity',
        'Cache-Control': 'no-store, no-transform',
        'X-Content-Type-Options': 'nosniff',
    });

    let sent = 0;
    let aborted = false;

    // Node 18+/24-এ GET রিকোয়েস্টে req.on('close') আগেই ফায়ার হয়; তাই res.on('close') চেক করতে হবে
    res.on('close', () => {
        if (!res.writableEnded) {
            aborted = true;
        }
    });

    const writeMore = () => {
        while (!aborted && sent < totalBytes) {
            const remaining = totalBytes - sent;
            const slice = remaining >= CHUNK_SIZE ? RANDOM_CHUNK : RANDOM_CHUNK.subarray(0, remaining);
            sent += slice.length;
            const ok = res.write(slice);
            if (!ok) {
                res.once('drain', writeMore);
                return;
            }
        }
        if (!aborted && !res.writableEnded) {
            res.end();
        }
    };

    writeMore();
});

router.post('/upload', (req, res) => {
    const startedAt = process.hrtime.bigint();
    let bytesReceived = 0;

    req.on('data', (chunk) => {
        bytesReceived += chunk.length;
    });

    req.on('end', () => {
        const elapsedSec = Math.max(Number(process.hrtime.bigint() - startedAt) / 1e9, 0.001);
        const mbps = Number(((bytesReceived * 8) / (elapsedSec * 1_000_000)).toFixed(2));
        res.status(200).json({
            ok: true,
            bytesReceived,
            durationSec: Number(elapsedSec.toFixed(2)),
            uploadMbps: mbps,
        });
    });

    req.on('error', (err) => {
        if (!res.headersSent) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });
});

export default router;