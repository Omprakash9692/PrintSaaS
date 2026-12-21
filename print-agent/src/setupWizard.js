import readline from "readline";
import axios from "axios";
import credentialStore from "./credentialStore.js";
import logger from "./logger.js";
import { getSystemPrinters } from "../printService.js";
import { enableStartup, isStartupEnabled } from "./windowsStartup.js";

const askQuestion = (rl, query) => {
    return new Promise((resolve) => rl.question(query, resolve));
};

export const runSetupWizard = async (forced = false) => {
    console.clear();
    console.log("=========================================================");
    console.log("     🖨️   PrintSaaS Agent v2 – First-Run Setup Wizard    ");
    console.log("=========================================================");
    console.log(" This wizard securely pairs your counter PC to your PrintSaaS shop.\n");

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });

    try {
        const existing = credentialStore.loadConfig() || {};

        // 1. Backend URL
        const defaultApi = existing.apiUrl || "http://localhost:5000/api";
        const inputApi = await askQuestion(rl, `🌐 Enter Backend API URL [Default: ${defaultApi}]: `);
        const apiUrl = (inputApi || "").trim() || defaultApi;

        // 2. Agent Token
        console.log("\n📋 Please copy the Agent Token from your PrintSaaS Shop Dashboard");
        console.log("   (Dashboard -> Manage Print Agents -> Add Machine or Copy Token)");
        let agentToken = "";
        while (!agentToken || agentToken.length < 32) {
            const inputToken = await askQuestion(rl, "🔑 Paste Agent Token: ");
            agentToken = (inputToken || "").trim().replace(/^["']|["']$/g, "");
            if (agentToken.length < 32) {
                console.log("⚠️  Invalid token format. The token must be at least 32 characters.");
            }
        }

        // 3. Test Connection & Authenticate
        console.log("\n⏳ Verifying token with PrintSaaS Cloud Backend...");
        let agentIdentity = null;
        try {
            const testRes = await axios.get(`${apiUrl}/agents/test`, {
                headers: { Authorization: `Bearer ${agentToken}` },
                timeout: 8000
            });
            agentIdentity = testRes.data.agent;
            console.log(`✅ Authentication Successful!`);
            console.log(`   Connected to Shop: ${agentIdentity.shopCode}`);
            console.log(`   Agent Name      : ${agentIdentity.name}`);
            console.log(`   Agent ID        : ${agentIdentity.agentId || "N/A"}`);
        } catch (authErr) {
            console.error(`\n❌ Authentication Failed: ${authErr.response?.data?.message || authErr.message}`);
            console.log("Please make sure your Backend URL is correct and the Agent Token is active in your dashboard.");
            rl.close();
            process.exit(1);
        }

        // 4. Printer Selection
        console.log("\n🔍 Scanning installed system printers...");
        let printers = [];
        try {
            printers = await getSystemPrinters();
        } catch (e) {
            printers = [];
        }

        console.log("\nAvailable Printer Modes:");
        console.log("  [1] System Default Printer (Physical)");
        let optIndex = 2;
        printers.forEach((p) => {
            const pName = p.name || p;
            console.log(`  [${optIndex}] ${pName} (Physical)`);
            optIndex++;
        });
        console.log(`  [${optIndex}] Mock Testing Mode (Simulate prints to 'printed_jobs/' without printer)`);

        const printerChoice = await askQuestion(rl, `\nSelect Printer Option [1-${optIndex}] (Default: 1): `);
        const choiceNum = parseInt(printerChoice.trim(), 10) || 1;

        let printerMode = "real";
        let printerName = null;

        if (choiceNum === optIndex) {
            printerMode = "mock";
            console.log("👉 Selected: Mock Testing Mode");
        } else if (choiceNum > 1 && choiceNum <= printers.length + 1) {
            printerMode = "real";
            const selected = printers[choiceNum - 2];
            printerName = selected.name || selected;
            console.log(`👉 Selected Printer: ${printerName}`);
        } else {
            printerMode = "real";
            printerName = null;
            console.log("👉 Selected: System Default Printer");
        }

        // 5. Windows Startup Option
        const enableStartupAnswer = await askQuestion(rl, "\n🚀 Start PrintSaaS Agent automatically on Windows startup? [Y/n]: ");
        const shouldEnableStartup = !enableStartupAnswer.toLowerCase().startsWith("n");

        if (shouldEnableStartup) {
            enableStartup();
        }

        // 6. Save Configuration Securely
        const newConfig = {
            apiUrl,
            agentToken,
            printerMode,
            printerName,
            pollInterval: 5000,
            agentId: agentIdentity.agentId,
            shopCode: agentIdentity.shopCode,
            agentName: agentIdentity.name,
            configuredAt: new Date().toISOString()
        };

        credentialStore.saveConfig(newConfig);

        console.log("\n=========================================================");
        console.log("  🎉 SETUP COMPLETED SUCCESSFULLY!");
        console.log("=========================================================");
        console.log(`  Agent ID    : ${agentIdentity.agentId || "N/A"}`);
        console.log(`  Shop Code   : ${agentIdentity.shopCode}`);
        console.log(`  Printer     : ${printerName || (printerMode === "mock" ? "MOCK SIMULATION" : "System Default")}`);
        console.log(`  Secure File : ${credentialStore.getConfigFilePath()}`);
        console.log("=========================================================\n");

        rl.close();
        return newConfig;

    } catch (err) {
        console.error("Setup wizard error:", err.message);
        rl.close();
        process.exit(1);
    }
};

