import mongoose from "mongoose";
import { TRANSACTION_TYPES, TRANSACTION_STATUS } from "../utils/constants.js";

const entrySchema = new mongoose.Schema(
  {
    wallet: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Wallet",
      required: true,
    },

    direction: {
      type: String,
      enum: ["credit", "debit"],
      required: true,
    },

    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },

    currency: {
      type: String,
      required: true,
    },

    balanceBeforeMinor: {
      type: Number,
      default: null,
    },

    balanceAfterMinor: {
      type: Number,
      default: null,
    },
  },
  { _id: false },
);

const transactionSchema = new mongoose.Schema(
  {
    reference: {
      type: String,
      required: true,
      unique: true,
    },

    initiatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    type: {
      type: String,
      enum: TRANSACTION_TYPES,
      required: true,
    },

    status: {
      type: String,
      enum: TRANSACTION_STATUS,
      default: "processing",
    },

    entries: {
      type: [entrySchema],
      required: true,
    },

    exchangeRate: {
      type: String,
      default: null,
    },

    idempotencyKey: {
      type: String,
      default: undefined,
    },

    failureReason: {
      type: String,
      default: null,
    },

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  },
);

transactionSchema.index({
  "entries.wallet": 1,
  createdAt: -1,
});

transactionSchema.index(
  { initiatedBy: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: "string" },
    },
  },
);

const transactionModel = mongoose.model(
  "transactions",
  transactionSchema,
  "transactions",
);

export default transactionModel;
