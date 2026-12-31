import walletModel from "../models/wallet.js";
import transactionModel from "../models/transactions.js";

import AppError from "./AppError.js";

import {
  DAILY_OUTGOING_LIMIT_INR_MINOR,
  HIGH_VALUE_TRANSACTION_INR_MINOR,
  FRAUD_WINDOW_MINUTES,
  MAX_RECENT_HIGH_VALUE_TRANSACTIONS,
} from "./constants.js";

export const getDailyLimitDate = () => {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
};

// Fraud detection
export const assertNoSuspiciousActivity = async ({
  userId,
  amountInrMinor,
}) => {
  if (amountInrMinor < HIGH_VALUE_TRANSACTION_INR_MINOR) {
    return;
  }

  const since = new Date(Date.now() - FRAUD_WINDOW_MINUTES * 60 * 1000);

  const recentTransactions = await transactionModel.countDocuments({
    initiatedBy: userId,

    type: {
      $in: ["transfer", "withdrawal"],
    },

    status: "completed",

    createdAt: {
      $gte: since,
    },

    "metadata.sourceAmountInrMinor": {
      $gte: HIGH_VALUE_TRANSACTION_INR_MINOR,
    },
  });

  if (recentTransactions >= MAX_RECENT_HIGH_VALUE_TRANSACTIONS) {
    throw new AppError(
      "Suspicious activity detected. Transaction blocked.",
      403,
    );
  }
};

// Atomic wallet debit + daily outgoing limit
export const debitWithDailyLimit = async ({
  walletId,
  amountMinor,
  amountInrMinor,
  reference,
}) => {
  if (!Number.isSafeInteger(amountInrMinor) || amountInrMinor <= 0) {
    throw new AppError("Invalid outgoing amount", 400);
  }

  const today = getDailyLimitDate();

  // Fetch wallet before checking the daily limit.
  const initialWallet = await walletModel.findById(walletId);

  if (!initialWallet) {
    throw new AppError("Wallet not found", 404);
  }

  // Check idempotency before other validations.
  if ((initialWallet.processedOperationRefs || []).includes(reference)) {
    return {
      wallet: initialWallet,
      alreadyApplied: true,
      balanceBeforeMinor: null,
      balanceAfterMinor: null,
      dailyLimitDate: today,
    };
  }

  // Balance check gets priority over daily limit.
  if (initialWallet.balanceMinor < amountMinor) {
    throw new AppError("Insufficient wallet balance", 400);
  }

  // Check whether a single transaction exceeds the daily limit.
  if (amountInrMinor > DAILY_OUTGOING_LIMIT_INR_MINOR) {
    throw new AppError("Daily outgoing limit of INR 1,00,000 exceeded", 429);
  }

  const baseFilter = {
    _id: walletId,

    balanceMinor: {
      $gte: amountMinor,
    },

    processedOperationRefs: {
      $ne: reference,
    },
  };

  // First outgoing operation of the Indian calendar day.
  let updatedWallet = await walletModel.findOneAndUpdate(
    {
      ...baseFilter,

      dailyLimitDate: {
        $ne: today,
      },
    },
    {
      $inc: {
        balanceMinor: -amountMinor,
      },

      $set: {
        dailyLimitDate: today,
        dailyOutgoingInrMinor: amountInrMinor,
      },

      $addToSet: {
        processedOperationRefs: reference,
      },
    },
    {
      new: true,
    },
  );

  // Subsequent outgoing operations on the same day.
  if (!updatedWallet) {
    updatedWallet = await walletModel.findOneAndUpdate(
      {
        ...baseFilter,

        dailyLimitDate: today,

        dailyOutgoingInrMinor: {
          $lte: DAILY_OUTGOING_LIMIT_INR_MINOR - amountInrMinor,
        },
      },
      {
        $inc: {
          balanceMinor: -amountMinor,
          dailyOutgoingInrMinor: amountInrMinor,
        },

        $addToSet: {
          processedOperationRefs: reference,
        },
      },
      {
        new: true,
      },
    );
  }

  if (updatedWallet) {
    return {
      wallet: updatedWallet,
      alreadyApplied: false,

      balanceBeforeMinor: updatedWallet.balanceMinor + amountMinor,

      balanceAfterMinor: updatedWallet.balanceMinor,

      dailyLimitDate: today,
    };
  }

  // Check whether this operation was already applied.
  const existingWallet = await walletModel.findById(walletId);

  if (!existingWallet) {
    throw new AppError("Wallet not found", 404);
  }

  if ((existingWallet.processedOperationRefs || []).includes(reference)) {
    return {
      wallet: existingWallet,
      alreadyApplied: true,
      balanceBeforeMinor: null,
      balanceAfterMinor: null,
      dailyLimitDate: today,
    };
  }

  if (existingWallet.balanceMinor < amountMinor) {
    throw new AppError("Insufficient wallet balance", 400);
  }

  const currentUsage =
    existingWallet.dailyLimitDate === today
      ? existingWallet.dailyOutgoingInrMinor || 0
      : 0;

  if (currentUsage + amountInrMinor > DAILY_OUTGOING_LIMIT_INR_MINOR) {
    throw new AppError("Daily outgoing limit of INR 1,00,000 exceeded", 429);
  }

  throw new AppError("Unable to process wallet debit. Please retry.", 409);
};

// Compensating refund
export const refundWalletDebit = async ({
  walletId,
  amountMinor,
  amountInrMinor,
  reference,
  dailyLimitDate,
}) => {
  // Same-day refund: restore balance and daily usage.
  let refundedWallet = await walletModel.findOneAndUpdate(
    {
      _id: walletId,

      processedOperationRefs: reference,

      dailyLimitDate,

      dailyOutgoingInrMinor: {
        $gte: amountInrMinor,
      },
    },
    {
      $inc: {
        balanceMinor: amountMinor,
        dailyOutgoingInrMinor: -amountInrMinor,
      },

      $pull: {
        processedOperationRefs: reference,
      },
    },
    {
      new: true,
    },
  );

  if (refundedWallet) {
    return refundedWallet;
  }

  // If the Indian calendar day has changed,
  // restore balance without modifying the new day's usage.
  refundedWallet = await walletModel.findOneAndUpdate(
    {
      _id: walletId,

      processedOperationRefs: reference,

      dailyLimitDate: {
        $ne: dailyLimitDate,
      },
    },
    {
      $inc: {
        balanceMinor: amountMinor,
      },

      $pull: {
        processedOperationRefs: reference,
      },
    },
    {
      new: true,
    },
  );

  return refundedWallet;
};
