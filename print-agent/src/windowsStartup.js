import { execSync } from "child_process";
import path from "path";

const REG_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const VALUE_NAME = "PrintSaaSAgent";

export const getExecutablePath = () => {
    // If packaged into an executable, process.execPath is the actual .exe
    if (process.pkg || process.execPath.endsWith("PrintSaaSAgent.exe") || process.execPath.endsWith("agent.exe")) {
        return `"${process.execPath}"`;
    }

    // In development mode, launch node with agent.js
    const nodeExe = `"${process.execPath}"`;
    const agentScript = `"${path.resolve(process.cwd(), "agent.js")}"`;
    return `${nodeExe} ${agentScript}`;
};

export const enableStartup = (customCommand = null) => {
    try {
        const cmd = customCommand || getExecutablePath();
        const fullRegCommand = `reg.exe add "${REG_KEY}" /v "${VALUE_NAME}" /t REG_SZ /d "${cmd}" /f`;
        execSync(fullRegCommand, { stdio: "ignore" });
        console.log("✅ Configured Windows automatic startup (Run on login)");
        return true;
    } catch (err) {
        console.warn("⚠️ Failed to write Windows Run registry key:", err.message);
        return false;
    }
};

export const disableStartup = () => {
    try {
        const fullRegCommand = `reg.exe delete "${REG_KEY}" /v "${VALUE_NAME}" /f`;
        execSync(fullRegCommand, { stdio: "ignore" });
        console.log("ℹ️  Disabled Windows automatic startup");
        return true;
    } catch (err) {
        return false;
    }
};

export const isStartupEnabled = () => {
    try {
        const queryCommand = `reg.exe query "${REG_KEY}" /v "${VALUE_NAME}"`;
        const stdout = execSync(queryCommand, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        return Boolean(stdout && stdout.includes(VALUE_NAME));
    } catch (err) {
        return false;
    }
};

