import { parseAndValidatePageRange } from "./pageRangeValidator.js";

/**
 * Resolve standard pricing matrix key from order specifications
 */
export const resolveRateKey = (options = {}) => {
    const size = (options.paperSize || "A4").toLowerCase().includes("a3") ? "a3" : "a4";
    const color = (options.colorMode || "B/W").toUpperCase() === "COLOR" ? "color" : "bw";
    const side = (options.sides || options.side || "SINGLE").toUpperCase() === "DOUBLE" ? "double" : "single";

    return `${size}_${color}_${side}`;
};

/**
 * Resolve rate per page in integer paise from shop pricing matrix
 */
export const resolveRatePaise = (pricing = {}, options = {}) => {
    const key = resolveRateKey(options);
    const rate = pricing[key];

    if (typeof rate === "number" && rate >= 0) {
        return Math.round(rate);
    }

    // Default fallbacks in paise
    const defaultRates = {
        a4_bw_single: 200,    // ₹2.00
        a4_bw_double: 150,    // ₹1.50
        a4_color_single: 1000,// ₹10.00
        a4_color_double: 900, // ₹9.00
        a3_bw_single: 500,    // ₹5.00
        a3_bw_double: 400,    // ₹4.00
        a3_color_single: 2000,// ₹20.00
        a3_color_double: 1800 // ₹18.00
    };

    return defaultRates[key] || 200;
};

/**
 * Calculate full quotation for a single document with integer paise precision,
 * page-range evaluation, and service eligibility validation
 */
export const calculatePrintQuote = (shopSettings, options = {}) => {
    if (!shopSettings) {
        throw new Error("Shop settings are required to calculate quote");
    }

    const services = shopSettings.services || {};
    const pricing = shopSettings.pricing || {};

    const colorMode = (options.colorMode || "B/W").toUpperCase();
    const paperSize = (options.paperSize || "A4").toUpperCase();
    const sides = (options.sides || options.side || "SINGLE").toUpperCase();
    const pageCount = Math.max(1, parseInt(options.pageCount || options.pages, 10) || 1);
    const copies = Math.max(1, parseInt(options.copies, 10) || 1);

    // 1. Service Eligibility Checks
    if (colorMode === "COLOR" && services.allowColor === false) {
        throw new Error("Color printing is not supported by this shop");
    }

    if (paperSize === "A3" && services.allowA3 === false) {
        throw new Error("A3 paper size is not supported by this shop");
    }

    if (sides === "DOUBLE" && services.allowDuplex === false) {
        throw new Error("Double-sided printing is not supported by this shop");
    }

    if (services.maxPagesPerOrder && pageCount > services.maxPagesPerOrder) {
        throw new Error(`Document exceeds maximum limit of ${services.maxPagesPerOrder} pages`);
    }

    if (services.maxCopiesPerOrder && copies > services.maxCopiesPerOrder) {
        throw new Error(`Order exceeds maximum limit of ${services.maxCopiesPerOrder} copies`);
    }

    // 2. Page Range Evaluation & Validation
    const rangeResult = parseAndValidatePageRange(options.pageRange, pageCount);
    if (!rangeResult.valid) {
        throw new Error(rangeResult.error || "Invalid page range specified");
    }

    const selectedPagesCount = rangeResult.selectedPagesCount;
    const selectedPagesList = rangeResult.selectedPagesList;
    const pageRange = rangeResult.pageRange;

    // 3. Integer Arithmetic Calculation
    const rateKey = resolveRateKey({ colorMode, paperSize, sides });
    const ratePerPagePaise = resolveRatePaise(pricing, { colorMode, paperSize, sides });

    const impressionsCount = selectedPagesCount * copies;
    const sheetsCount = sides === "DOUBLE"
        ? Math.ceil(selectedPagesCount / 2) * copies
        : selectedPagesCount * copies;

    // For double-sided, rate applies per sheet consumed; for single-sided, per page impression
    const billableUnits = sides === "DOUBLE" ? sheetsCount : impressionsCount;
    const printCostPaise = billableUnits * ratePerPagePaise;
    const serviceFeePaise = Math.max(0, parseInt(services.serviceFeePaise, 10) || 0);
    const minimumOrderPaise = Math.max(0, parseInt(services.minimumOrderPaise, 10) || 100);

    const subtotalPaise = printCostPaise + serviceFeePaise;
    const totalAmountPaise = Math.max(subtotalPaise, minimumOrderPaise);
    const totalAmount = totalAmountPaise / 100;

    const pricingMatrixSnapshot = pricing.toObject ? pricing.toObject() : { ...pricing };

    return {
        pageCount,
        pages: selectedPagesCount,
        selectedPagesCount,
        selectedPagesList,
        pageRange,
        copies,
        sheetsCount,
        sheets: sheetsCount,
        impressionsCount,
        impressions: impressionsCount,
        colorMode,
        paperSize,
        sides,
        rateKey,
        ratePerPagePaise,
        ratePerPage: (ratePerPagePaise / 100).toFixed(2),
        printCostPaise,
        printCost: (printCostPaise / 100).toFixed(2),
        serviceFeePaise,
        serviceFee: (serviceFeePaise / 100).toFixed(2),
        minimumOrderPaise,
        totalAmountPaise,
        totalAmount,
        currency: "INR",
        snapshot: {
            rateKey,
            rateAppliedPaise: ratePerPagePaise,
            serviceFeeAppliedPaise: serviceFeePaise,
            pricingMatrix: pricingMatrixSnapshot,
            quotedAt: new Date().toISOString()
        }
    };
};

/**
 * Calculate multi-document quotation with individual document breakdowns,
 * page range validation, and single combined order total
 */
export const calculateMultiDocQuote = (shopSettings, documents = []) => {
    if (!shopSettings) {
        throw new Error("Shop settings are required to calculate quote");
    }

    if (!Array.isArray(documents) || documents.length === 0) {
        throw new Error("At least one document is required to calculate quote");
    }

    const services = shopSettings.services || {};
    const pricing = shopSettings.pricing || {};

    let totalPrintCostPaise = 0;
    let totalSelectedPages = 0;
    let totalSheets = 0;
    let totalImpressions = 0;

    const documentQuotes = documents.map((doc, idx) => {
        const docName = doc.filename || doc.fileName || `Document ${idx + 1}`;
        const colorMode = (doc.colorMode || doc.printOptions?.colorMode || "B/W").toUpperCase();
        const paperSize = (doc.paperSize || doc.printOptions?.paperSize || "A4").toUpperCase();
        const sides = (doc.sides || doc.side || doc.printOptions?.sides || doc.printOptions?.side || "SINGLE").toUpperCase();
        const pageCount = Math.max(1, parseInt(doc.pageCount || doc.pages, 10) || 1);
        const copies = Math.max(1, parseInt(doc.copies || doc.printOptions?.copies, 10) || 1);
        const rawRange = doc.pageRange || doc.printOptions?.pageRange || "ALL";

        // Service eligibility per document
        if (colorMode === "COLOR" && services.allowColor === false) {
            throw new Error(`Color printing is not supported by this shop (${docName})`);
        }
        if (paperSize === "A3" && services.allowA3 === false) {
            throw new Error(`A3 paper size is not supported by this shop (${docName})`);
        }
        if (sides === "DOUBLE" && services.allowDuplex === false) {
            throw new Error(`Double-sided printing is not supported by this shop (${docName})`);
        }
        if (services.maxPagesPerOrder && pageCount > services.maxPagesPerOrder) {
            throw new Error(`${docName} exceeds maximum limit of ${services.maxPagesPerOrder} pages`);
        }
        if (services.maxCopiesPerOrder && copies > services.maxCopiesPerOrder) {
            throw new Error(`${docName} exceeds maximum limit of ${services.maxCopiesPerOrder} copies`);
        }

        // Validate page range
        const rangeResult = parseAndValidatePageRange(rawRange, pageCount);
        if (!rangeResult.valid) {
            throw new Error(`${docName}: ${rangeResult.error}`);
        }

        const selectedPagesCount = rangeResult.selectedPagesCount;
        const selectedPagesList = rangeResult.selectedPagesList;
        const pageRange = rangeResult.pageRange;

        const rateKey = resolveRateKey({ colorMode, paperSize, sides });
        const ratePerPagePaise = resolveRatePaise(pricing, { colorMode, paperSize, sides });

        const impressionsCount = selectedPagesCount * copies;
        const sheetsCount = sides === "DOUBLE"
            ? Math.ceil(selectedPagesCount / 2) * copies
            : selectedPagesCount * copies;

        const billableUnits = sides === "DOUBLE" ? sheetsCount : impressionsCount;
        const docCostPaise = billableUnits * ratePerPagePaise;

        totalPrintCostPaise += docCostPaise;
        totalSelectedPages += selectedPagesCount;
        totalSheets += sheetsCount;
        totalImpressions += impressionsCount;

        return {
            docId: doc.docId || `DOC-${idx + 1}`,
            filename: docName,
            pageCount,
            pageRange,
            selectedPagesCount,
            selectedPagesList,
            copies,
            colorMode,
            sides,
            paperSize,
            rateKey,
            ratePerPagePaise,
            ratePerPage: (ratePerPagePaise / 100).toFixed(2),
            sheetsCount,
            impressionsCount,
            docCostPaise,
            subtotalPaise: docCostPaise,
            docCost: (docCostPaise / 100).toFixed(2)
        };
    });

    const serviceFeePaise = Math.max(0, parseInt(services.serviceFeePaise, 10) || 0);
    const minimumOrderPaise = Math.max(0, parseInt(services.minimumOrderPaise, 10) || 100);

    const subtotalPaise = totalPrintCostPaise + serviceFeePaise;
    const totalAmountPaise = Math.max(subtotalPaise, minimumOrderPaise);
    const totalAmount = totalAmountPaise / 100;

    const pricingMatrixSnapshot = pricing.toObject ? pricing.toObject() : { ...pricing };

    return {
        documents: documentQuotes,
        totalDocuments: documentQuotes.length,
        totalSelectedPages,
        totalSheets,
        totalImpressions,
        totalPrintCostPaise,
        totalPrintCost: (totalPrintCostPaise / 100).toFixed(2),
        serviceFeePaise,
        serviceFee: (serviceFeePaise / 100).toFixed(2),
        minimumOrderPaise,
        totalAmountPaise,
        totalAmount,
        currency: "INR",
        snapshot: {
            documents: documentQuotes.map(d => ({
                docId: d.docId,
                filename: d.filename,
                rateKey: d.rateKey,
                rateAppliedPaise: d.ratePerPagePaise,
                copies: d.copies,
                pages: d.selectedPagesCount,
                sheets: d.sheetsCount,
                docCostPaise: d.docCostPaise
            })),
            serviceFeeAppliedPaise: serviceFeePaise,
            pricingMatrix: pricingMatrixSnapshot,
            quotedAt: new Date().toISOString()
        }
    };
};
