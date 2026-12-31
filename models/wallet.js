import mongoose from "mongoose";
import { SUPPORTED_CURRENCIES } from "../utils/constants.js";

const walletSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    currency: {
      type: String,
      enum: SUPPORTED_CURRENCIES,
      default: "INR",
      required: true,
    },

    balanceMinor: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },

    // Prevent duplicate application of financial operations.
    processedOperationRefs: {
      type: [String],
      default: [],
    },

    dailyLimitDate: {
      type: String,
      default: null,
    },

    dailyOutgoingInrMinor: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
  },
  {
    timestamps: true,
  },
);

const walletModel = mongoose.model("wallets", walletSchema, "wallets");

export default walletModel;
