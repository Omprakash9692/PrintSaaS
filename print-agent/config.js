import dotenv from "dotenv";
import credentialStore from "./src/credentialStore.js";
import { runSetupWizard } from "./src/setupWizard.js";

dotenv.config();

let stored = credentialStore.loadConfig();

// If --setup or --reconfigure is passed, or if credentials are completely missing in interactive mode:
const isExplicitSetup = process.argv.includes("--setup") || process.argv.includes("--reconfigure");

if ((isExplicitSetup || !stored || !stored.agentToken) && process.stdout?.isTTY) {
    stored = await runSetupWizard(isExplicitSetup);
}

// Fallback to environment variables if still present (backward compatibility)
const config = {
    agentVersion: "2.1.0",
    apiUrl: process.env.API_URL || stored?.apiUrl || "http://localhost:5000/api",
    agentToken: (process.env.AGENT_TOKEN || stored?.agentToken || "").trim().replace(/^["']|["']$/g, ""),
    pollInterval: Number(process.env.POLL_INTERVAL || stored?.pollInterval || 5000),
    printerMode: (process.env.PRINTER_MODE || stored?.printerMode || "mock").toLowerCase(),
    printerName: process.env.PRINTER_NAME || stored?.printerName || null,
    agentId: stored?.agentId || null,
    shopCode: stored?.shopCode || null,
    agentName: stored?.agentName || null,
};

if (!config.agentToken && process.env.NODE_ENV !== "test") {
    console.warn("⚠️ Agent is not paired yet. Run `node agent.js --setup` to configure your connection.");
}

export default config;
