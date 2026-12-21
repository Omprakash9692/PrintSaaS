import crypto from "crypto";

const getEncryptionKey = () => {
    const rawSecret = process.env.ENCRYPTION_SECRET || process.env.JWT_SECRET || "printsaas_production_vault_secret_2026_secure";
    return crypto.createHash("sha256").update(rawSecret).digest();
};

/**
 * Encrypt a plaintext string using AES-256-GCM
 * Returns string in format: iv:tag:ciphertext (hex)
 */
export const encryptSecret = (plaintext) => {
    if (!plaintext || typeof plaintext !== "string") return null;

    const key = getEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

    const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();

    return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
};

/**
 * Decrypt an AES-256-GCM encrypted string
 */
export const decryptSecret = (encryptedString) => {
    if (!encryptedString || typeof encryptedString !== "string") return null;

    try {
        const parts = encryptedString.split(":");
        if (parts.length !== 3) return null;

        const [ivHex, tagHex, payloadHex] = parts;
        const key = getEncryptionKey();
        const iv = Buffer.from(ivHex, "hex");
        const tag = Buffer.from(tagHex, "hex");
        const payload = Buffer.from(payloadHex, "hex");

        const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAuthTag(tag);

        const decrypted = Buffer.concat([decipher.update(payload), decipher.final()]);
        return decrypted.toString("utf8");
    } catch (err) {
        return null;
    }
};

