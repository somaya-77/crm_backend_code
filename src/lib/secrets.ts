import { PREFIX } from "../utility/constance";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encrypts provider API keys (SMS / WhatsApp) before they are stored in tenant.settings.
 * Needs env var SETTINGS_ENCRYPTION_KEY = 64 hex chars (32 bytes). Generate one with:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 * Legacy plaintext values (saved before encryption existed) are still readable and get
 * encrypted the next time the admin re-saves them.
 */


function getKey(): Buffer | null {
    const hex = process.env.SETTINGS_ENCRYPTION_KEY;
    if (!hex) return null;
    const key = Buffer.from(hex, "hex");
    if (key.length !== 32) throw new Error("SETTINGS_ENCRYPTION_KEY must be 64 hex characters (32 bytes)");
    return key;
}

export function encryptSecret(plain: string): string {
    const key = getKey();
    if (!key) {
        if (process.env.NODE_ENV === "production") throw new Error("SETTINGS_ENCRYPTION_KEY is not set");
        console.warn("SETTINGS_ENCRYPTION_KEY is not set: storing the key in plaintext (development only)");
        return plain;
    }
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function decryptSecret(stored: string): string {
    if (!stored.startsWith(PREFIX)) return stored; // legacy plaintext
    const key = getKey();
    if (!key) throw new Error("SETTINGS_ENCRYPTION_KEY is not set");
    const buf = Buffer.from(stored.slice(PREFIX.length), "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}
