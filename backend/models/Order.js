import mongoose from "mongoose";

const orderDocumentSchema = new mongoose.Schema(
    {
        docId: {
            type: String,
            required: true
        },
        filename: {
            type: String,
            required: true
        },
        path: {
            type: String,
            default: null
        },
        url: {
            type: String,
            default: null
        },
        publicId: {
            type: String,
            default: null
        },
        fileId: {
            type: String,
            default: null
        },
        size: {
            type: Number,
            default: 0
        },
        pageCount: {
            type: Number,
            default: 1
        },
        pageRange: {
            type: String,
            default: "ALL"
        },
        selectedPagesCount: {
            type: Number,
            default: 1
        },
        selectedPagesList: {
            type: [Number],
            default: []
        },
        printOptions: {
            copies: {
                type: Number,
                default: 1,
                min: 1
            },
            colorMode: {
                type: String,
                enum: ["B/W", "COLOR"],
                default: "B/W"
            },
            sides: {
                type: String,
                enum: ["SINGLE", "DOUBLE"],
                default: "SINGLE"
            },
            paperSize: {
                type: String,
                enum: ["A4", "A3"],
                default: "A4"
            }
        },
        pricing: {
            pages: {
                type: Number,
                default: 1
            },
            copies: {
                type: Number,
                default: 1
            },
            sheets: {
                type: Number,
                default: 1
            },
            ratePerPagePaise: {
                type: Number,
                default: 200
            },
            ratePerPage: {
                type: Number,
                default: 2
            },
            docCostPaise: {
                type: Number,
                default: 200
            },
            docCost: {
                type: Number,
                default: 2
            }
        },
        status: {
            type: String,
            enum: [
                "PAYMENT_PENDING",
                "PENDING",
                "PRINTING",
                "COMPLETED",
                "CANCELLED",
                "PRINT_FAILED"
            ],
            default: "PAYMENT_PENDING"
        },
        claimedBy: {
            agentId: {
                type: String,
                default: null
            },
            agentName: {
                type: String,
                default: null
            },
            claimedAt: {
                type: Date,
                default: null
            },
            leaseExpiresAt: {
                type: Date,
                default: null
            }
        },
        routedTo: {
            agentId: {
                type: String,
                default: null
            },
            printerDeviceId: {
                type: String,
                default: null
            },
            printerName: {
                type: String,
                default: null
            },
            routedAt: {
                type: Date,
                default: null
            }
        },
        printSpool: {
            spooledAt: {
                type: Date,
                default: null
            },
            spoolerJobId: {
                type: String,
                default: null
            },
            uncertain: {
                type: Boolean,
                default: false
            }
        },
        retryCount: {
            type: Number,
            default: 0
        },
        maxRetries: {
            type: Number,
            default: 3
        },
        failureReason: {
            type: String,
            default: null
        },
        completedAt: {
            type: Date,
            default: null
        }
    },
    { _id: false, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

orderDocumentSchema.virtual("copies").get(function () {
    return this.printOptions?.copies || 1;
});
orderDocumentSchema.virtual("colorMode").get(function () {
    return this.printOptions?.colorMode || "B/W";
});
orderDocumentSchema.virtual("sides").get(function () {
    return this.printOptions?.sides || "SINGLE";
});
orderDocumentSchema.virtual("paperSize").get(function () {
    return this.printOptions?.paperSize || "A4";
});

const orderSchema = new mongoose.Schema(
    {
        orderId: {
            type: String,
            required: true,
            unique: true
        },

        shopCode: {
            type: String,
            required: true,
            index: true
        },

        // Phase 5: Multi-PDF document sub-collection
        documents: {
            type: [orderDocumentSchema],
            default: []
        },

        // Root fields preserved for backward compatibility
        document: {
            filename: {
                type: String,
                default: null
            },

            path: {
                type: String,
                default: null
            },

            url: {
                type: String,
                default: null
            },

            publicId: {
                type: String,
                default: null
            },

            fileId: {
                type: String,
                default: null
            },

            size: {
                type: Number,
                default: 0
            }
        },

        copies: {
            type: Number,
            default: 1,
            min: 1
        },

        colorMode: {
            type: String,
            enum: ["B/W", "COLOR"],
            default: "B/W"
        },

        sides: {
            type: String,
            enum: ["SINGLE", "DOUBLE"],
            default: "SINGLE"
        },

        paperSize: {
            type: String,
            enum: ["A4", "A3"],
            default: "A4"
        },

        status: {
            type: String,
            enum: [
                "PAYMENT_PENDING",
                "PENDING",
                "PRINTING",
                "COMPLETED",
                "CANCELLED",
                "PRINT_FAILED"
            ],
            default: "PAYMENT_PENDING"
        },

        paymentStatus: {
            type: String,
            enum: ["UNPAID", "PAID", "FAILED"],
            default: "UNPAID",
            index: true
        },

        pricing: {
            pages: {
                type: Number,
                default: 1
            },
            copies: {
                type: Number,
                default: 1
            },
            sheets: {
                type: Number,
                default: 1
            },
            ratePerPagePaise: {
                type: Number,
                default: 200
            },
            ratePerPage: {
                type: Number,
                default: 2
            },
            printCostPaise: {
                type: Number,
                default: 200
            },
            serviceFeePaise: {
                type: Number,
                default: 0
            },
            totalAmountPaise: {
                type: Number,
                default: 200
            },
            totalAmount: {
                type: Number,
                default: 2
            },
            currency: {
                type: String,
                default: "INR"
            },
            snapshot: {
                type: Object,
                default: null
            }
        },

        paymentDetails: {
            razorpayOrderId: {
                type: String,
                default: null
            },
            razorpayPaymentId: {
                type: String,
                default: null
            },
            paidAt: {
                type: Date,
                default: null
            }
        },

        completedAt: {
            type: Date
        },

        claimedBy: {
            agentId: {
                type: String,
                default: null,
                index: true
            },
            agentName: {
                type: String,
                default: null
            },
            claimedAt: {
                type: Date,
                default: null
            },
            leaseExpiresAt: {
                type: Date,
                default: null,
                index: true
            }
        },

        routedTo: {
            agentId: {
                type: String,
                default: null
            },
            printerDeviceId: {
                type: String,
                default: null
            },
            printerName: {
                type: String,
                default: null
            },
            routedAt: {
                type: Date,
                default: null
            }
        },

        printSpool: {
            spooledAt: {
                type: Date,
                default: null
            },
            spoolerJobId: {
                type: String,
                default: null
            },
            uncertain: {
                type: Boolean,
                default: false
            }
        },

        retryCount: {
            type: Number,
            default: 0
        },

        maxRetries: {
            type: Number,
            default: 3
        },

        failureReason: {
            type: String,
            default: null
        }
    },
    {
        timestamps: true
    }
);

/**
 * Aggregates parent order status from sub-document statuses
 */
orderSchema.methods.aggregateStatus = function () {
    if (!this.documents || this.documents.length === 0) {
        return this.status;
    }

    const statuses = this.documents.map(d => d.status);

    if (statuses.every(s => s === "COMPLETED")) {
        return "COMPLETED";
    }

    if (statuses.some(s => s === "PRINTING") || (statuses.some(s => s === "COMPLETED") && statuses.some(s => s === "PENDING"))) {
        return "PRINTING";
    }

    if (statuses.some(s => s === "PRINT_FAILED") && !statuses.some(s => s === "PRINTING" || s === "PENDING")) {
        return "PRINT_FAILED";
    }

    if (statuses.every(s => s === "PENDING")) {
        return "PENDING";
    }

    if (statuses.every(s => s === "PAYMENT_PENDING")) {
        return "PAYMENT_PENDING";
    }

    if (statuses.every(s => s === "CANCELLED")) {
        return "CANCELLED";
    }

    return this.status;
};

orderSchema.index({ shopCode: 1, status: 1, paymentStatus: 1, createdAt: 1 });
orderSchema.index({ shopCode: 1, status: 1, "claimedBy.leaseExpiresAt": 1 });
orderSchema.index({ shopCode: 1, "documents.status": 1 });
orderSchema.index({ shopCode: 1, paymentStatus: 1, createdAt: -1 });
orderSchema.index({ paymentStatus: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });

const Order = mongoose.model("Order", orderSchema);

export default Order;
