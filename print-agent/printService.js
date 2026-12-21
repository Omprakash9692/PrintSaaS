import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import config from "./config.js";
import logger from "./src/logger.js";
import { discoverPrinters } from "./src/printerDiscovery.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const getSumatraBinaryPath = () => {
    const candidatePaths = [
        process.env.SUMATRA_PDF_PATH,
        path.join(__dirname, "bin", "SumatraPDF.exe"),
        path.join(process.cwd(), "bin", "SumatraPDF.exe"),
        path.join(path.dirname(process.execPath), "bin", "SumatraPDF.exe"),
        path.join(path.dirname(process.execPath), "SumatraPDF.exe"),
        path.join(process.env.LOCALAPPDATA || "", "Programs", "PrintSaaS", "bin", "SumatraPDF.exe")
    ].filter(Boolean);

    for (const p of candidatePaths) {
        if (fs.existsSync(p)) {
            return p;
        }
    }
    return undefined;
};

const validatePrintOptions = (options) => {
    if (!options) {
        throw new Error("Print options are missing");
    }

    if (!Number.isInteger(options.copies) || options.copies < 1) {
        throw new Error("Invalid number of copies");
    }

    const validColorModes = ["B/W", "COLOR"];
    const validSides = ["SINGLE", "DOUBLE"];
    const validPaperSizes = ["A4", "A3"];

    if (!validColorModes.includes(options.colorMode)) {
        throw new Error("Invalid color mode");
    }

    if (!validSides.includes(options.sides)) {
        throw new Error("Invalid sides option");
    }

    if (!validPaperSizes.includes(options.paperSize)) {
        throw new Error("Invalid paper size");
    }
};

export const getSystemPrinters = async () => {
    try {
        return await discoverPrinters(config.printerMode);
    } catch (err) {
        logger.warn(`Could not enumerate printers: ${err.message}`);
        return [];
    }
};

export const printDocument = async (filePath, options, targetPrinter = null) => {
    console.log("\n🖨️  PRINT JOB INITIATED");
    console.log("-----------------------------------------");

    if (!filePath || !fs.existsSync(filePath)) {
        throw new Error("PDF file does not exist");
    }

    validatePrintOptions(options);

    const printerToUse = targetPrinter || config.printerName || null;
    const isMonochrome = options.colorMode === "B/W";

    console.log(`📄 File      : ${path.basename(filePath)}`);
    console.log(`📄 Copies    : ${options.copies}`);
    console.log(`🎨 Color     : ${options.colorMode} (${isMonochrome ? "Monochrome Driver Mode" : "Color CMYK Mode"})`);
    console.log(`🔄 Sides     : ${options.sides}`);
    console.log(`📐 Paper     : ${options.paperSize}`);
    console.log(`🖨️  Printer   : ${printerToUse || "System Default"}`);
    console.log(`⚙️  Mode      : ${config.printerMode.toUpperCase()}`);

    const mode = config.printerMode;

    if (mode === "mock") {
        console.log("🧪 Running in MOCK mode (Laptop Dev Testing)...");

        // Save simulated output copy to printed_jobs/ folder for visual inspection
        const printedJobsDir = path.join(process.cwd(), "printed_jobs");
        if (!fs.existsSync(printedJobsDir)) {
            fs.mkdirSync(printedJobsDir, { recursive: true });
        }

        const timeStamp = Date.now();
        const safePrinterTag = (printerToUse || "Default").replace(/[^a-zA-Z0-9_-]/g, "_");
        const safeColorTag = (options.colorMode || "BW").replace(/[^a-zA-Z0-9_-]/g, "_");
        const safeBaseName = path.basename(filePath, ".pdf");
        const copyFileName = `mock_printed_${timeStamp}_${safePrinterTag}_${safeColorTag}_${options.paperSize}_${safeBaseName}.pdf`;
        const copyPath = path.join(printedJobsDir, copyFileName);
        fs.copyFileSync(filePath, copyPath);

        // Store mock print receipt for test verification and audits
        const receiptPath = copyPath.replace(/\.pdf$/, ".json");
        const receiptData = {
            orderId: safeBaseName,
            printedAt: new Date().toISOString(),
            targetPrinter: printerToUse || "Default",
            colorMode: options.colorMode,
            monochrome: isMonochrome,
            sides: options.sides,
            paperSize: options.paperSize,
            copies: options.copies,
            pageRange: options.pageRange || "ALL",
            simulatedPages: (options.selectedPagesCount || 1) * options.copies,
            status: "SPOOLED_SUCCESS"
        };
        fs.writeFileSync(receiptPath, JSON.stringify(receiptData, null, 2), "utf8");

        // Retain only the 30 most recent mock outputs to prevent disk bloat
        try {
            const files = fs.readdirSync(printedJobsDir);
            if (files.length > 30) {
                const fileStats = files.map((file) => {
                    const fullPath = path.join(printedJobsDir, file);
                    return { fullPath, mtime: fs.statSync(fullPath).mtimeMs };
                }).sort((a, b) => b.mtime - a.mtime);

                for (let i = 30; i < fileStats.length; i++) {
                    fs.unlinkSync(fileStats[i].fullPath);
                }
            }
        } catch (cleanupErr) {
            // Ignore non-critical cleanup error
        }

        console.log(`📁 Mock output saved to: ${copyPath}`);
        console.log("⏳ Simulating paper feed & printer ink output...");

        await new Promise((resolve) => setTimeout(resolve, 1500));

        console.log("✅ Simulated printing successful!");
        logger.print(`Mock Job spooled successfully to [${printerToUse || "Default"}] (${options.colorMode})`);
        return {
            success: true,
            spoolerJobId: `MOCK-SPOOL-${timeStamp}`,
            spooledAt: new Date()
        };
    } else {
        console.log("📠 Sending job to Physical System Printer...");
        const mod = await import("pdf-to-printer");
        const pdfToPrinter = mod.default || mod;

        const printParams = {
            copies: options.copies,
            paperSize: options.paperSize,
            side: options.sides === "DOUBLE" ? "duplex" : "simplex",
            monochrome: isMonochrome, // Explicitly enforce driver color vs monochrome mode!
        };

        if (options.pageRange && options.pageRange !== "ALL") {
            printParams.pages = options.pageRange;
        }

        const sumatraPath = getSumatraBinaryPath();
        if (sumatraPath) {
            printParams.sumatraPdfPath = sumatraPath;
        }

        if (printerToUse) {
            printParams.printer = printerToUse;
            logger.print(`Target Printer: ${printerToUse}`);
        } else {
            logger.print(`Target Printer: System Default Printer`);
        }

        const spoolStartTime = Date.now();
        await pdfToPrinter.print(filePath, printParams);

        logger.print(`Job spooled & sent to physical printer [${printerToUse || "Default"}] successfully!`);
        return {
            success: true,
            spoolerJobId: `WIN-SPOOL-${spoolStartTime}`,
            spooledAt: new Date()
        };
    }
};