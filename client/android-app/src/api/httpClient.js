import { APP_ENV } from '../config/env';

export async function fetchSessions() {
    const res = await fetch(`${APP_ENV.apiUrl}/api/sessions`);
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
}