import { execFile } from "child_process";
import util from "util";
import logger from "./logger.js";

const execFileAsync = util.promisify(execFile);

/**
 * Standardize paper sizes from raw driver strings
 */
const normalizePaperSizes = (paperNames = []) => {
    const recognized = new Set();
    const rawList = Array.isArray(paperNames) ? paperNames : [paperNames];

    for (const name of rawList) {
        if (!name || typeof name !== "string") continue;
        const upper = name.toUpperCase();
        if (upper.includes("A4")) recognized.add("A4");
        if (upper.includes("A3")) recognized.add("A3");
        if (upper.includes("LETTER")) recognized.add("Letter");
        if (upper.includes("LEGAL")) recognized.add("Legal");
    }

    // Default to at least A4 if none recognized
    if (recognized.size === 0) {
        recognized.add("A4");
    }

    return Array.from(recognized);
};

/**
 * Native PowerShell WMI discovery script
 */
const PS_DISCOVERY_SCRIPT = `
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
try {
    $printers = Get-CimInstance Win32_Printer | ForEach-Object {
        $p = $_
        $capDesc = @($p.CapabilityDescriptions)
        $papers = @($p.PrinterPaperNames)
        $hasColor = ($capDesc -contains 'Color') -or ($p.Capabilities -contains 2) -or ($p.Capabilities -contains 3)
        $hasDuplex = ($capDesc -contains 'Duplex') -or ($p.Capabilities -contains 4)
        
        # Try checking PrintConfiguration for additional driver confirmation
        try {
            $config = Get-PrintConfiguration -PrinterName $p.Name -ErrorAction SilentlyContinue
            if ($config) {
                if ($config.Color -eq $true) { $hasColor = $true }
                if ($config.DuplexingMode -and $config.DuplexingMode -ne 'OneSided') { $hasDuplex = $true }
            }
        } catch {}

        [PSCustomObject]@{
            deviceId = $p.DeviceID
            name = $p.Name
            isDefault = [bool]$p.Default
            isOnline = (-not $p.WorkOffline) -and ($p.PrinterStatus -ne 7)
            supportsColor = [bool]$hasColor
            supportsDuplex = [bool]$hasDuplex
            supportedPapers = $papers
        }
    }
    $printers | ConvertTo-Json -Depth 3
} catch {
    Write-Output "[]"
}
`;

/**
 * Discover all installed Windows printers with capability inspection
 */
export const discoverPrinters = async (printerMode = "real") => {
    if (printerMode === "mock") {
        return [
            {
                deviceId: "MOCK_HP_LASER_B1",
                name: "Mock High-Speed Laser",
                alias: "Main Counter Laser (B/W)",
                isDefault: true,
                isOnline: true,
                supportsColor: false,
                supportsDuplex: true,
                supportedPapers: ["A4", "Letter"],
                priority: 1,
                enabled: true,
                status: "READY"
            },
            {
                deviceId: "MOCK_CANON_COLOR_A1",
                name: "Mock PhotoJet Color",
                alias: "Photo & Color Desk (Color)",
                isDefault: false,
                isOnline: true,
                supportsColor: true,
                supportsDuplex: false,
                supportedPapers: ["A4", "A3", "Letter"],
                priority: 2,
                enabled: true,
                status: "READY"
            }
        ];
    }

    // Physical Windows Mode:
    try {
        const { stdout } = await execFileAsync("powershell.exe", [
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            PS_DISCOVERY_SCRIPT
        ], { timeout: 10000 });

        if (stdout && stdout.trim() && stdout.trim() !== "[]") {
            const rawPrinters = JSON.parse(stdout.trim());
            const list = Array.isArray(rawPrinters) ? rawPrinters : [rawPrinters];

            const discovered = list.map((p, idx) => ({
                deviceId: p.deviceId || `PRN-${idx + 1}`,
                name: p.name,
                alias: p.name,
                isDefault: Boolean(p.isDefault),
                isOnline: Boolean(p.isOnline),
                supportsColor: Boolean(p.supportsColor),
                supportsDuplex: Boolean(p.supportsDuplex),
                supportedPapers: normalizePaperSizes(p.supportedPapers),
                priority: idx + 1,
                enabled: true,
                status: p.isOnline ? "READY" : "OFFLINE"
            }));

            if (discovered.length > 0) {
                return discovered;
            }
        }
    } catch (wmiErr) {
        logger.warn(`WMI printer discovery fallback: ${wmiErr.message}`);
    }

    // Fallback Tier 2: pdf-to-printer API
    try {
        const mod = await import("pdf-to-printer");
        const pdfToPrinter = mod.default || mod;
        const basicPrinters = await pdfToPrinter.getPrinters();

        if (basicPrinters && basicPrinters.length > 0) {
            return basicPrinters.map((p, idx) => ({
                deviceId: p.deviceId || p.name || `PRN-${idx + 1}`,
                name: p.name,
                alias: p.name,
                isDefault: idx === 0,
                isOnline: true,
                supportsColor: true, // Default conservative assumption in fallback
                supportsDuplex: false,
                supportedPapers: normalizePaperSizes(p.paperSizes),
                priority: idx + 1,
                enabled: true,
                status: "READY"
            }));
        }
    } catch (fallbackErr) {
        logger.warn(`pdf-to-printer discovery fallback: ${fallbackErr.message}`);
    }

    // Fallback Tier 3: Return default system spooler entry if no printers returned
    return [
        {
            deviceId: "DEFAULT_SPOOLER",
            name: "Default Windows Printer",
            alias: "Default Windows Printer",
            isDefault: true,
            isOnline: true,
            supportsColor: true,
            supportsDuplex: false,
            supportedPapers: ["A4"],
            priority: 1,
            enabled: true,
            status: "READY"
        }
    ];
};

