import dotenv from "dotenv";

dotenv.config();

export const config = {
    port: Number(process.env.PORT) || 4000,
    nodeEnv: process.env.NODE_ENV || "development",
    allowedOrigin: process.env.ALLOWED_ORIGIN || "http://localhost:5173",
    sessionTtlMinutes: Number(process.env.SESSION_CODE_TTL_MINUTES) || 30,
};