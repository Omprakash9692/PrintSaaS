import fs from "fs";
import path from "path";
import os from "os";

class Logger {
    constructor() {
        this.logDir = path.join(
            process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(),
            "PrintSaaS",
            "logs"
        );
        this.maxFileSizeBytes = 5 * 1024 * 1024; // 5 MB
        this.maxRetentionDays = 7;

        this._ensureLogDirectory();
        this._pruneOldLogs();
    }

    _ensureLogDirectory() {
        try {
            if (!fs.existsSync(this.logDir)) {
                fs.mkdirSync(this.logDir, { recursive: true });
            }
        } catch (e) {
            // Fallback to local logs directory if system directory fails
            this.logDir = path.join(process.cwd(), "logs");
            if (!fs.existsSync(this.logDir)) {
                fs.mkdirSync(this.logDir, { recursive: true });
            }
        }
    }

    _getLogFilename() {
        const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
        return path.join(this.logDir, `agent-${today}.log`);
    }

    _rotateIfNeeded(logFilePath) {
        try {
            if (fs.existsSync(logFilePath)) {
                const stats = fs.statSync(logFilePath);
                if (stats.size >= this.maxFileSizeBytes) {
                    const timestamp = Date.now();
                    const rotatedPath = logFilePath.replace(".log", `.${timestamp}.log`);
                    fs.renameSync(logFilePath, rotatedPath);
                }
            }
        } catch (e) {
            // ignore non-critical rotation error
        }
    }

    _pruneOldLogs() {
        try {
            if (!fs.existsSync(this.logDir)) return;
            const files = fs.readdirSync(this.logDir);
            const now = Date.now();
            const retentionMs = this.maxRetentionDays * 24 * 60 * 60 * 1000;

            for (const file of files) {
                if (file.startsWith("agent-") && file.endsWith(".log")) {
                    const filePath = path.join(this.logDir, file);
                    const stats = fs.statSync(filePath);
                    if (now - stats.mtimeMs > retentionMs) {
                        fs.unlinkSync(filePath);
                    }
                }
            }
        } catch (e) {
            // ignore prune error
        }
    }

    _redact(message) {
        if (!message) return "";
        let str = String(message);
        // Redact 64-char hex tokens (e.g. agent secret tokens)
        str = str.replace(/[a-fA-F0-9]{64}/g, "[REDACTED_TOKEN]");
        // Redact Bearer token strings
        str = str.replace(/Bearer\s+([A-Za-z0-9_.-]+)/gi, "Bearer [REDACTED_AUTH]");
        return str;
    }

    _write(level, message, ...args) {
        const timestamp = new Date().toISOString();
        let formatted = this._redact(message);
        if (args.length > 0) {
            const extra = args.map(a => (typeof a === "object" ? JSON.stringify(a) : a)).join(" ");
            formatted += ` ${this._redact(extra)}`;
        }

        const logLine = `[${timestamp}] [${level}] ${formatted}\n`;

        // 1. Output to console
        if (level === "ERROR") {
            console.error(`❌ ${formatted}`);
        } else if (level === "WARN") {
            console.warn(`⚠️  ${formatted}`);
        } else if (level === "PRINT") {
            console.log(`🖨️  ${formatted}`);
        } else {
            console.log(formatted);
        }

        // 2. Persist to rotating disk file
        try {
            const logFile = this._getLogFilename();
            this._rotateIfNeeded(logFile);
            fs.appendFileSync(logFile, logLine, "utf8");
        } catch (err) {
            // Ignore file append errors to avoid crashing daemon
        }
    }

    info(msg, ...args) {
        this._write("INFO", msg, ...args);
    }

    warn(msg, ...args) {
        this._write("WARN", msg, ...args);
    }

    error(msg, ...args) {
        this._write("ERROR", msg, ...args);
    }

    print(msg, ...args) {
        this._write("PRINT", msg, ...args);
    }

    getLogDirectory() {
        return this.logDir;
    }
}

const logger = new Logger();

export default logger;

