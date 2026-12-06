import mongoose from "mongoose";

const automationPaymentSchema = new mongoose.Schema(
  {
    order_id: {
      type: String,
      required: true,
      immutable: true,
    },

    provider: {
      type: String,
      required: true,
      immutable: true,
    },
claim_id: {
  type: String,
  default: null,
  immutable: true,
},
    subscriber_id: {
      type: String,
      default: null,
    },

    phone: {
      type: String,
      default: null,
    },

    amount: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },

    notes: {
      type: String,
      default: "AeD",
    },

    receipt_number: {
      type: String,
      default: null,
    },

    transaction_id: {
      type: String,
      default: null,
    },
    reference_type: {
    type: String,
    enum: ["provider", "internal"],
    default: "provider",
},

verification_method: {
    type: String,
    enum: [
        "provider_receipt",
        "provider_response",
    ],
    default: null,
},

    record_number: {
      type: String,
      default: null,
    },

    status: {
      type: String,
      enum: [
        "pending",
        "processing",
        "confirming",
        "verification_required",
        "completed",
        "failed",
        "manual_required",
      ],
      default: "pending",
    },

    stage: {
      type: String,
      default: "initialization",
    },

    reason: {
      type: String,
      default: null,
    },

    started_at: {
      type: Date,
      default: null,
    },

    completed_at: {
      type: Date,
      default: null,
    },

    archived_at: {
      type: Date,
      default: null,
    },
  },
  {
    collection: "payments",

    timestamps: {
      createdAt: "created_at",
      updatedAt: "updated_at",
    },

    versionKey: false,
    autoIndex: false,
    autoCreate: false,
    bufferCommands: false,

    writeConcern: {
      w: "majority",
      j: true,
    },
  }
);

// Prevent duplicate order IDs
automationPaymentSchema.index(
  { order_id: 1 },
  {
    unique: true,
    name: "unique_order_id",
  }
);

// Prevent duplicate receipt numbers
automationPaymentSchema.index(
  { provider: 1, receipt_number: 1 },
  {
    unique: true,
    name: "unique_provider_receipt",
    partialFilterExpression: {
      receipt_number: { $type: "string" },
    },
  }
);

// Prevent duplicate transaction IDs
automationPaymentSchema.index(
  { provider: 1, transaction_id: 1 },
  {
    unique: true,
    name: "unique_provider_transaction",
    partialFilterExpression: {
      transaction_id: { $type: "string" },
    },
  }
);

// Prevent multiple unresolved payments
// for the same subscriber
automationPaymentSchema.index(
  { provider: 1, subscriber_id: 1 },
  {
    unique: true,
    name: "one_unresolved_per_subscriber_v2",

    partialFilterExpression: {
      subscriber_id: { $type: "string" },

      status: {
        $in: [
          "processing",
          "confirming",
          "verification_required",
        ],
      },
    },
  }
);
// Improve dashboard and queue queries
automationPaymentSchema.index({
  provider: 1,
  status: 1,
  created_at: -1,
});

const AutomationPayment = mongoose.model(
  "AutomationPayment",
  automationPaymentSchema
);

export default AutomationPayment;