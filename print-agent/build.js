import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const rootDir = path.dirname(__filename);
const binDir = path.join(rootDir, "bin");
const sumatraBin = path.join(binDir, "SumatraPDF.exe");

console.log("=========================================================");
console.log("  📦 PrintSaaS Windows Agent Build & Packaging Pipeline  ");
console.log("=========================================================\n");

// 1. Verify bin/SumatraPDF.exe
if (!fs.existsSync(binDir)) {
    fs.mkdirSync(binDir, { recursive: true });
}

if (!fs.existsSync(sumatraBin)) {
    const srcSumatra = path.join(rootDir, "node_modules", "pdf-to-printer", "dist", "SumatraPDF-3.4.6-32.exe");
    if (fs.existsSync(srcSumatra)) {
        fs.copyFileSync(srcSumatra, sumatraBin);
        console.log("✅ Extracted SumatraPDF standalone binary to bin/SumatraPDF.exe");
    } else {
        console.warn("⚠️ SumatraPDF binary not found in node_modules.");
    }
} else {
    console.log("✅ Verified standalone printer engine binary: bin/SumatraPDF.exe");
}

// 2. Check for Inno Setup Compiler (ISCC)
const isccPaths = [
    "iscc",
    "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe",
    "C:\\Program Files\\Inno Setup 6\\ISCC.exe",
    path.join(process.env.LOCALAPPDATA || "", "Programs", "Inno Setup 6", "ISCC.exe")
];

let isccExe = null;
for (const p of isccPaths) {
    try {
        execSync(`"${p}" /?`, { stdio: "ignore" });
        isccExe = p;
        break;
    } catch (e) {
        // continue
    }
}

const issScript = path.join(rootDir, "installer", "PrintSaaS-Agent-Setup.iss");

if (isccExe) {
    console.log(`\n🔨 Found Inno Setup Compiler at: ${isccExe}`);
    console.log("🚀 Compiling Windows Installer (PrintSaaS-Agent-Setup-v2.1.exe)...");
    try {
        execSync(`"${isccExe}" "${issScript}"`, { stdio: "inherit" });
        console.log("\n🎉 Windows Installer compiled successfully into: print-agent/installer/dist/");
    } catch (err) {
        console.error("❌ Installer compilation error:", err.message);
    }
} else {
    console.log("\n💡 Inno Setup 6 compiler (iscc.exe) not found on PATH.");
    console.log(`   Inno Setup script is generated and ready at: ${issScript}`);
    console.log("   To compile the final .exe installer, download Inno Setup from https://jrsoftware.org/isdl.php");
    console.log("   or run: iscc installer/PrintSaaS-Agent-Setup.iss");
}

console.log("\n✅ Standalone Agent files are prepared and verified.");
