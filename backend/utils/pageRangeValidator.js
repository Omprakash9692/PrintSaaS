/**
 * Parse and validate page ranges against actual document page count.
 * Supported formats:
 * - "ALL" (or null / undefined / empty string)
 * - Single pages: "1, 3, 5"
 * - Ranges: "1-5"
 * - Mixed: "1-3, 5, 8-10"
 *
 * @param {string|null} rangeStr - User provided page range string
 * @param {number} totalPages - Total verified pages in the PDF document
 * @returns {{ valid: boolean, pageRange: string, selectedPagesCount: number, selectedPagesList: number[], error?: string }}
 */
export const parseAndValidatePageRange = (rangeStr, totalPages) => {
    const total = Math.max(1, parseInt(totalPages, 10) || 1);

    // Default to ALL pages
    if (!rangeStr || typeof rangeStr !== "string" || rangeStr.trim().toUpperCase() === "ALL") {
        const allPages = Array.from({ length: total }, (_, i) => i + 1);
        return {
            valid: true,
            pageRange: "ALL",
            selectedPagesCount: total,
            selectedPagesList: allPages,
            pagesCount: total,
            pagesList: allPages
        };
    }

    const trimmed = rangeStr.trim();
    const parts = trimmed.split(",").map(p => p.trim()).filter(Boolean);

    if (parts.length === 0) {
        const allPages = Array.from({ length: total }, (_, i) => i + 1);
        return {
            valid: true,
            pageRange: "ALL",
            selectedPagesCount: total,
            selectedPagesList: allPages,
            pagesCount: total,
            pagesList: allPages
        };
    }

    const pagesSet = new Set();

    for (const part of parts) {
        if (part.includes("-")) {
            const rangeParts = part.split("-").map(p => p.trim());
            if (rangeParts.length !== 2) {
                return {
                    valid: false,
                    error: `Invalid range format: "${part}"`
                };
            }

            const start = parseInt(rangeParts[0], 10);
            const end = parseInt(rangeParts[1], 10);

            if (isNaN(start) || isNaN(end)) {
                return {
                    valid: false,
                    error: `Invalid numeric range: "${part}"`
                };
            }

            if (start < 1) {
                return {
                    valid: false,
                    error: `Page number must be at least 1: got ${start}`
                };
            }

            if (start > end) {
                return {
                    valid: false,
                    error: `Range start cannot be greater than end: "${part}"`
                };
            }

            if (end > total) {
                return {
                    valid: false,
                    error: `Page ${end} exceeds total document pages (${total})`
                };
            }

            for (let p = start; p <= end; p++) {
                pagesSet.add(p);
            }
        } else {
            const pageNum = parseInt(part, 10);

            if (isNaN(pageNum)) {
                return {
                    valid: false,
                    error: `Invalid page number: "${part}"`
                };
            }

            if (pageNum < 1) {
                return {
                    valid: false,
                    error: `Page number must be at least 1: got ${pageNum}`
                };
            }

            if (pageNum > total) {
                return {
                    valid: false,
                    error: `Page ${pageNum} exceeds total document pages (${total})`
                };
            }

            pagesSet.add(pageNum);
        }
    }

    const sortedPages = Array.from(pagesSet).sort((a, b) => a - b);

    if (sortedPages.length === 0) {
        return {
            valid: false,
            error: "No valid pages selected for printing"
        };
    }

    // If customer selected all pages, normalize to "ALL"
    const isAll = sortedPages.length === total && sortedPages[0] === 1 && sortedPages[total - 1] === total;

    return {
        valid: true,
        pageRange: isAll ? "ALL" : trimmed,
        selectedPagesCount: sortedPages.length,
        selectedPagesList: sortedPages,
        pagesCount: sortedPages.length,
        pagesList: sortedPages
    };
};

