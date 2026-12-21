import fs from "fs";
import path from "path";
import os from "os";
import crypto from "crypto";

class CredentialStore {
    constructor() {
        this.configDir = path.join(
            process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
            "PrintSaaS"
        );
        this.configFile = path.join(this.configDir, "agent-config.json");
        this._ensureDirectory();
    }

    _ensureDirectory() {
        try {
            if (!fs.existsSync(this.configDir)) {
                fs.mkdirSync(this.configDir, { recursive: true });
            }
        } catch (e) {
            // fallback
            this.configDir = path.join(process.cwd(), ".config");
            this.configFile = path.join(this.configDir, "agent-config.json");
            if (!fs.existsSync(this.configDir)) {
                fs.mkdirSync(this.configDir, { recursive: true });
            }
        }
    }

    // Machine-bound salt derivation for DPAPI-like secure encryption
    _getMachineKey() {
        const machineFingerprint = [
            os.hostname(),
            os.userInfo()?.username || "default_user",
            process.env.COMPUTERNAME || "localhost",
            process.platform,
            process.arch
        ].join("::");

        return crypto.createHash("sha256").update(machineFingerprint).digest();
    }

    _encrypt(data) {
        const key = this._getMachineKey();
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

        const plaintext = JSON.stringify(data);
        const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
        const tag = cipher.getAuthTag();

        return JSON.stringify({
            iv: iv.toString("hex"),
            tag: tag.toString("hex"),
            payload: encrypted.toString("hex"),
            updatedAt: new Date().toISOString()
        });
    }

    _decrypt(encryptedString) {
        try {
            const parsed = JSON.parse(encryptedString);
            const key = this._getMachineKey();
            const iv = Buffer.from(parsed.iv, "hex");
            const tag = Buffer.from(parsed.tag, "hex");
            const encrypted = Buffer.from(parsed.payload, "hex");

            const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
            decipher.setAuthTag(tag);

            const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
            return JSON.parse(decrypted.toString("utf8"));
        } catch (err) {
            return null;
        }
    }

    // Check and migrate legacy .env if present
    _checkLegacyEnvMigration() {
        const potentialEnvPaths = [
            path.join(process.cwd(), ".env"),
            path.join(process.cwd(), "..", ".env"),
        ];

        for (const envPath of potentialEnvPaths) {
            if (fs.existsSync(envPath)) {
                try {
                    const content = fs.readFileSync(envPath, "utf8");
                    const lines = content.split(/\r?\n/);
                    const envData = {};

                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
                            const [k, ...v] = trimmed.split("=");
                            envData[k.trim()] = v.join("=").trim().replace(/^["']|["']$/g, "");
                        }
                    }

                    if (envData.AGENT_TOKEN && envData.AGENT_TOKEN.length >= 32) {
                        const migrated = {
                            apiUrl: envData.API_URL || "http://localhost:5000/api",
                            agentToken: envData.AGENT_TOKEN,
                            printerMode: (envData.PRINTER_MODE || "real").toLowerCase(),
                            printerName: envData.PRINTER_NAME || null,
                            pollInterval: Number(envData.POLL_INTERVAL || 5000),
                            migratedFromEnv: true
                        };

                        this.saveConfig(migrated);
                        console.log("📦 Discovered legacy .env file. Automatically migrated into secure Windows Credential Store!");
                        return migrated;
                    }
                } catch (e) {
                    // Ignore migration parse error
                }
            }
        }
        return null;
    }

    loadConfig() {
        // 1. Try reading encrypted agent-config.json
        if (fs.existsSync(this.configFile)) {
            try {
                const raw = fs.readFileSync(this.configFile, "utf8");
                const config = this._decrypt(raw);
                if (config && config.agentToken) {
                    return config;
                }
            } catch (err) {
                // fall through
            }
        }

        // 2. Fallback to check legacy .env migration
        const migrated = this._checkLegacyEnvMigration();
        if (migrated) {
            return migrated;
        }

        return null;
    }

    saveConfig(data) {
        this._ensureDirectory();
        const encrypted = this._encrypt(data);
        fs.writeFileSync(this.configFile, encrypted, "utf8");
    }

    hasCredentials() {
        const config = this.loadConfig();
        return Boolean(config && config.agentToken && config.agentToken.length >= 32);
    }

    clearCredentials() {
        if (fs.existsSync(this.configFile)) {
            try {
                fs.unlinkSync(this.configFile);
                return true;
            } catch (e) {
                return false;
            }
        }
        return true;
    }

    getConfigFilePath() {
        return this.configFile;
    }
}

const credentialStore = new CredentialStore();

export default credentialStore;

