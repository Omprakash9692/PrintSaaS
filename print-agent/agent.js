import axios from "axios";
import fs from "fs";
import path from "path";
import config from "./config.js";
import logger from "./src/logger.js";
import { printDocument, getSystemPrinters } from "./printService.js";

const api = axios.create({
  baseURL: config.apiUrl,
  headers: {
    Authorization: `Bearer ${config.agentToken}`,
  },
  timeout: 15000,
});

const getJobs = async () => {
  const response = await api.get("/agents/jobs");
  return response.data;
};

let cachedPrinters = [];

const sendHeartbeat = async () => {
  const response = await api.post("/agents/heartbeat", {
    version: config.agentVersion,
    printerMode: config.printerMode,
    printerName: config.printerName,
    agentId: config.agentId,
    printers: cachedPrinters
  });
  return response.data;
};

const downloadDocument = async (orderId, docId = null) => {
  const url = docId
    ? `/agents/jobs/${orderId}/${docId}/document`
    : `/agents/jobs/${orderId}/document`;
  const response = await api.get(url, {
    responseType: "arraybuffer",
  });

  const tempDir = path.join(process.cwd(), "temp");

  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }

  const fileTag = docId ? `${orderId}_${docId}` : orderId;
  const filePath = path.join(tempDir, `${fileTag}.pdf`);
  fs.writeFileSync(filePath, response.data);

  return filePath;
};

const updateJobStatus = async (orderId, status, extra = {}, docId = null) => {
  const url = docId
    ? `/agents/jobs/${orderId}/${docId}/status`
    : `/agents/jobs/${orderId}/status`;
  const response = await api.patch(url, {
    status,
    docId,
    ...extra
  });

  return response.data;
};

// Process one print job
const processJob = async (job) => {
  let filePath = null;

  try {
    if (!job || !job.orderId) {
      throw new Error("Invalid print job payload");
    }

    const docId = job.docId || null;
    const targetPrinterName = job.targetPrinter?.name || job.targetPrinter || null;
    logger.info(`⏳ Leased job [${job.orderId}${docId ? `/${docId}` : ""}] (${job.copies} copies • ${job.colorMode}) -> Target: [${targetPrinterName || "Auto"}]`);

    // 1. Confirm/Maintain status in PRINTING
    await updateJobStatus(job.orderId, "PRINTING", {}, docId);

    // 2. Download PDF
    filePath = await downloadDocument(job.orderId, docId);

    if (!fs.existsSync(filePath)) {
      throw new Error("Downloaded PDF was not found on local disk");
    }

    logger.info(`📥 PDF downloaded: ${filePath} (${fs.statSync(filePath).size} bytes)`);

    if (!job.copies || job.copies < 1) {
      throw new Error("Invalid number of copies");
    }

    // 3. Print document to targeted printer with explicit color/monochrome and page range flags
    const spoolResult = await printDocument(filePath, {
      copies: job.copies,
      colorMode: job.colorMode,
      sides: job.sides,
      paperSize: job.paperSize,
      pageRange: job.pageRange || "ALL",
      selectedPagesCount: job.selectedPagesCount,
    }, targetPrinterName);

    // 4. Change PRINTING → COMPLETED with spool tracking details
    await updateJobStatus(job.orderId, "COMPLETED", {
      spoolerJobId: spoolResult?.spoolerJobId || null,
      spooledAt: spoolResult?.spooledAt || new Date()
    }, docId);

    logger.info(`✅ Job [${job.orderId}${docId ? `/${docId}` : ""}] COMPLETED successfully on [${targetPrinterName || "Default"}]`);
  } catch (error) {
    logger.error(
      `Job [${job?.orderId || "unknown"}] failed:`,
      error.response?.data?.message || error.message
    );

    try {
      if (job?.orderId) {
        await updateJobStatus(job.orderId, "PRINT_FAILED", {
          failureReason: error.response?.data?.message || error.message
        }, job.docId || null);
        logger.warn(`Job [${job.orderId}] reported as PRINT_FAILED to cloud`);
      }
    } catch (statusError) {
      logger.error(
        "Failed to update print failure status:",
        statusError.response?.data?.message || statusError.message
      );
    }
  } finally {
    // 5. Clean up temporary downloaded PDF file
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
        logger.info(`🗑️  Temporary document [${path.basename(filePath)}] deleted from disk`);
      } catch (delErr) {
        // ignore deletion error
      }
    }
  }
};

let isShuttingDown = false;
const gracefulShutdown = (signal) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info(`Received ${signal}. Shutting down PrintSaaS Agent gracefully...`);

  try {
    const tempDir = path.join(process.cwd(), "temp");
    if (fs.existsSync(tempDir)) {
      const files = fs.readdirSync(tempDir);
      for (const file of files) {
        try {
          fs.unlinkSync(path.join(tempDir, file));
        } catch (e) {}
      }
    }
  } catch (e) {}

  logger.info("PrintSaaS Agent shutdown complete.");
  process.exit(0);
};

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

const main = async () => {
  if (!config.agentToken) {
    logger.error("Agent is not paired! Please run `node agent.js --setup` to configure your connection.");
    process.exit(1);
  }

  console.log("=================================================");
  console.log(`       🖨️   PrintSaaS Agent v${config.agentVersion} Active           `);
  console.log("=================================================");
  logger.info(`API Endpoint    : ${config.apiUrl}`);
  logger.info(`Agent ID        : ${config.agentId || "Configured"}`);
  logger.info(`Shop Code       : ${config.shopCode || "Connected"}`);
  logger.info(`Printer Mode    : ${config.printerMode.toUpperCase()}`);
  logger.info(`Persistent Logs : ${logger.getLogDirectory()}`);

  logger.info("🔍 Enumerating and inspecting installed printers & hardware capabilities...");
  try {
    cachedPrinters = await getSystemPrinters();
    if (cachedPrinters.length > 0) {
      logger.info(`🖨️  Discovered ${cachedPrinters.length} Printer(s):`);
      cachedPrinters.forEach((p, idx) => {
        const colorTag = p.supportsColor ? "🎨 Color" : "⚫ B/W";
        const duplexTag = p.supportsDuplex ? "🔄 Duplex" : "📄 Simplex";
        const paperTag = (p.supportedPapers || ["A4"]).join("/");
        logger.info(`   ${idx + 1}. [${p.name}] - ${colorTag} • ${duplexTag} • ${paperTag} (Status: ${p.status})`);
      });
    } else {
      logger.warn("No printers detected. Defaulting to system print spooler.");
    }
  } catch (e) {
    logger.warn(`Could not enumerate system printers: ${e.message}`);
  }

  logger.info("🚀 Listening for print jobs...\n");

  while (!isShuttingDown) {
    try {
      await sendHeartbeat();
      const data = await getJobs();

      if (data.count > 0) {
        logger.info(`📋 ${data.count} pending print job(s) leased for processing.`);
        for (const job of data.jobs) {
          if (isShuttingDown) break;
          await processJob(job);
        }
      }
    } catch (error) {
      logger.error(
        "Agent loop error:",
        error.response?.data?.message || error.message
      );
    }

    await new Promise((resolve) => setTimeout(resolve, config.pollInterval));
  }
};

main();
