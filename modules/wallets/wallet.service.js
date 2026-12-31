import { randomUUID } from "node:crypto";

import userModel from "../../models/userModel.js";
import walletModel from "../../models/wallet.js";
import transactionModel from "../../models/transactions.js";

import AppError from "../../utils/AppError.js";
import { parseAmountToMinor, formatMinor } from "../../utils/money.js";

import {
  getExchangeRate,
  convertMinorAmount,
} from "../exchange/exchange.service.js";

import {
  getDailyLimitDate,
  assertNoSuspiciousActivity,
  debitWithDailyLimit,
  refundWalletDebit,
} from "../../utils/walletRisk.js";

const getWallet = async (userId) => {
  const wallet = await walletModel.findOne({ owner: userId });

  if (!wallet) {
    throw new AppError("Wallet not found", 404);
  }

  return wallet;
};

const validateIdempotencyKey = (key) => {
  if (
    typeof key !== "string" ||
    key.length < 8 ||
    key.length > 128 ||
    !/^[a-zA-Z0-9._:-]+$/.test(key)
  ) {
    throw new AppError("A valid Idempotency-Key header is required", 400);
  }

  return key;
};

const prepareTransaction = async ({
  userId,
  wallet,
  type,
  amountMinor,
  idempotencyKey,
  exchangeRate = null,
  metadata = {},
}) => {
  let transaction;

  try {
    transaction = await transactionModel.create({
      reference: randomUUID(),
      initiatedBy: userId,
      type,
      status: "processing",

      entries: [
        {
          wallet: wallet._id,
          direction: type === "deposit" ? "credit" : "debit",
          amountMinor,
          currency: wallet.currency,
        },
      ],

      exchangeRate,
      idempotencyKey,

      metadata: {
        amountMinor,
        currency: wallet.currency,
        ...metadata,
      },
    });
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }

    transaction = await transactionModel.findOne({
      initiatedBy: userId,
      idempotencyKey,
    });

    if (!transaction) {
      throw error;
    }

    const sameRequest =
      transaction.type === type &&
      transaction.metadata.amountMinor === amountMinor &&
      transaction.metadata.currency === wallet.currency &&
      transaction.entries[0]?.wallet.toString() === wallet._id.toString();

    if (!sameRequest) {
      throw new AppError(
        "Idempotency key was already used for a different request",
        409,
      );
    }

    if (transaction.status === "completed") {
      return { transaction, completed: true };
    }

    if (transaction.status !== "processing") {
      throw new AppError(`Transaction already ${transaction.status}`, 409);
    }
  }

  return { transaction, completed: false };
};

const applyWalletOperation = async ({
  wallet,
  transaction,
  amountMinor,
  type,
}) => {
  const reference = transaction.reference;

  const isDeposit = type === "deposit";

  const balanceCondition = isDeposit
    ? {
        balanceMinor: {
          $lte: Number.MAX_SAFE_INTEGER - amountMinor,
        },
      }
    : {
        balanceMinor: {
          $gte: amountMinor,
        },
      };

  // Atomic single-document balance update.
  const updatedWallet = await walletModel.findOneAndUpdate(
    {
      _id: wallet._id,
      processedOperationRefs: { $ne: reference },
      ...balanceCondition,
    },
    {
      $inc: {
        balanceMinor: isDeposit ? amountMinor : -amountMinor,
      },

      $addToSet: {
        processedOperationRefs: reference,
      },
    },
    {
      new: true,
      runValidators: true,
    },
  );

  let balanceBeforeMinor = null;
  let balanceAfterMinor = null;

  if (updatedWallet) {
    balanceAfterMinor = updatedWallet.balanceMinor;

    balanceBeforeMinor = isDeposit
      ? balanceAfterMinor - amountMinor
      : balanceAfterMinor + amountMinor;
  } else {
    // A previous attempt may have updated the wallet
    // but failed before completing the transaction record.
    const alreadyApplied = await walletModel.exists({
      _id: wallet._id,
      processedOperationRefs: reference,
    });

    if (!alreadyApplied) {
      const reason = isDeposit
        ? "Wallet unavailable or balance limit exceeded"
        : "Insufficient wallet balance";

      await transactionModel.updateOne(
        {
          _id: transaction._id,
          status: "processing",
        },
        {
          $set: {
            status: "failed",
            failureReason: reason,
          },
        },
      );

      throw new AppError(reason, isDeposit ? 400 : 400);
    }
  }

  // Complete the transaction record.
  // If the process crashes before this update, retrying
  // will detect the reference in the wallet and won't
  // apply the balance change again.
  const completedTransaction = await transactionModel.findByIdAndUpdate(
    transaction._id,
    {
      $set: {
        status: "completed",
        failureReason: null,
        "entries.0.balanceBeforeMinor": balanceBeforeMinor,
        "entries.0.balanceAfterMinor": balanceAfterMinor,
      },
    },
    { new: true },
  );

  return {
    transaction: completedTransaction,
    wallet: updatedWallet,
  };
};

const formatTransaction = (transaction) => ({
  reference: transaction.reference,
  type: transaction.type,
  status: transaction.status,

  amount: formatMinor(transaction.entries[0].amountMinor),

  currency: transaction.entries[0].currency,

  direction: transaction.entries[0].direction,

  createdAt: transaction.createdAt,
});

export const getWalletDetails = async (userId) => {
  const wallet = await getWallet(userId);

  return {
    walletId: wallet._id,
    currency: wallet.currency,
    balanceMinor: wallet.balanceMinor,
    balance: formatMinor(wallet.balanceMinor),
  };
};

export const getWalletBalance = async (userId) => {
  const wallet = await getWallet(userId);

  return {
    balance: formatMinor(wallet.balanceMinor),
    currency: wallet.currency,
  };
};

export const depositFunds = async ({ userId, amount, idempotencyKey }) => {
  const wallet = await getWallet(userId);

  const amountMinor = parseAmountToMinor(amount);

  const key = validateIdempotencyKey(idempotencyKey);

  const { transaction, completed } = await prepareTransaction({
    userId,
    wallet,
    type: "deposit",
    amountMinor,
    idempotencyKey: key,
  });

  if (completed) {
    return {
      transaction: formatTransaction(transaction),
      message: "Transaction already processed",
    };
  }

  const result = await applyWalletOperation({
    wallet,
    transaction,
    amountMinor,
    type: "deposit",
  });

  return {
    transaction: formatTransaction(result.transaction),
    message: "Funds deposited successfully",
  };
};

export const withdrawFunds = async ({ userId, amount, idempotencyKey }) => {
  const wallet = await getWallet(userId);

  const amountMinor = parseAmountToMinor(amount);
  const key = validateIdempotencyKey(idempotencyKey);

  // Convert withdrawal amount to INR
  const inrExchange = await getExchangeRate(wallet.currency, "INR");

  const amountInrMinor = convertMinorAmount(amountMinor, inrExchange.rate);

  const dailyLimitDate = getDailyLimitDate();

  // Create transaction record
  const { transaction, completed } = await prepareTransaction({
    userId,
    wallet,
    type: "withdrawal",
    amountMinor,
    idempotencyKey: key,
    exchangeRate: inrExchange.rate,

    metadata: {
      sourceAmountInrMinor: amountInrMinor,
      dailyLimitDate,
      exchangeRateDate: inrExchange.date,
    },
  });

  if (completed) {
    return {
      transaction: formatTransaction(transaction),
      message: "Transaction already processed",
    };
  }

  // Always use persisted values for retries
  const storedAmountMinor = transaction.entries[0].amountMinor;

  const storedAmountInrMinor = transaction.metadata.sourceAmountInrMinor;

  const storedDailyLimitDate = transaction.metadata.dailyLimitDate;

  const reference = transaction.reference;

  // Check whether withdrawal was already applied
  const alreadyDebited = await walletModel.exists({
    _id: wallet._id,
    processedOperationRefs: reference,
  });

  // Fraud detection
  if (!alreadyDebited) {
    try {
      await assertNoSuspiciousActivity({
        userId,
        amountInrMinor: storedAmountInrMinor,
      });
    } catch (error) {
      await transactionModel.updateOne(
        {
          _id: transaction._id,
          status: "processing",
        },
        {
          $set: {
            status: "blocked",
            failureReason: error.message,
          },
        },
      );

      throw error;
    }
  }

  let debitResult;

  // Apply debit and daily limit
  try {
    debitResult = await debitWithDailyLimit({
      walletId: wallet._id,
      amountMinor: storedAmountMinor,
      amountInrMinor: storedAmountInrMinor,
      reference,
    });
  } catch (error) {
    if ([400, 429].includes(error.statusCode)) {
      await transactionModel.updateOne(
        {
          _id: transaction._id,
          status: "processing",
        },
        {
          $set: {
            status: error.statusCode === 429 ? "blocked" : "failed",
            failureReason: error.message,
          },
        },
      );
    }

    throw error;
  }

  // Store balance details
  if (!debitResult.alreadyApplied) {
    await transactionModel.updateOne(
      { _id: transaction._id },
      {
        $set: {
          "entries.0.balanceBeforeMinor": debitResult.balanceBeforeMinor,

          "entries.0.balanceAfterMinor": debitResult.balanceAfterMinor,

          "metadata.dailyLimitDate": debitResult.dailyLimitDate,
        },
      },
    );
  }

  // Complete transaction
  let completedTransaction;

  try {
    completedTransaction = await transactionModel.findOneAndUpdate(
      {
        _id: transaction._id,
        status: "processing",
      },
      {
        $set: {
          status: "completed",
          failureReason: null,
        },
      },
      {
        new: true,
      },
    );
  } catch (error) {
    // Verify whether completion actually succeeded
    const currentTransaction = await transactionModel.findById(transaction._id);

    if (currentTransaction?.status === "completed") {
      return {
        transaction: formatTransaction(currentTransaction),
        message: "Funds withdrawn successfully",
      };
    }

    // Completion failed: compensate the debit
    const refundedWallet = await refundWalletDebit({
      walletId: wallet._id,
      amountMinor: storedAmountMinor,
      amountInrMinor: storedAmountInrMinor,
      reference,
      dailyLimitDate: storedDailyLimitDate,
    });

    if (!refundedWallet) {
      throw new AppError(
        "Withdrawal requires reconciliation. Contact support.",
        500,
      );
    }

    await transactionModel.updateOne(
      {
        _id: transaction._id,
        status: "processing",
      },
      {
        $set: {
          status: "refunded",
          failureReason: "Withdrawal completion failed",
        },
      },
    );

    throw new AppError(
      "Withdrawal failed. Funds and daily limit restored.",
      500,
    );
  }

  if (!completedTransaction) {
    const currentTransaction = await transactionModel.findById(transaction._id);

    if (currentTransaction?.status !== "completed") {
      // Refund only after verifying transaction wasn't completed.
      const refundedWallet = await refundWalletDebit({
        walletId: wallet._id,
        amountMinor: storedAmountMinor,
        amountInrMinor: storedAmountInrMinor,
        reference,
        dailyLimitDate: storedDailyLimitDate,
      });

      if (!refundedWallet) {
        throw new AppError("Withdrawal requires reconciliation.", 500);
      }

      await transactionModel.updateOne(
        {
          _id: transaction._id,
          status: "processing",
        },
        {
          $set: {
            status: "refunded",
            failureReason: "Withdrawal completion failed",
          },
        },
      );

      throw new AppError(
        "Withdrawal failed. Funds and daily limit restored.",
        500,
      );
    }

    completedTransaction = currentTransaction;
  }

  return {
    transaction: formatTransaction(completedTransaction),
    message: "Funds withdrawn successfully",
  };
};

export const transferFunds = async ({
  userId,
  recipientEmail,
  amount,
  idempotencyKey,
}) => {
  const amountMinor = parseAmountToMinor(amount);
  const key = validateIdempotencyKey(idempotencyKey);

  // 1. Get sender wallet
  const senderWallet = await getWallet(userId);

  // 2. Find recipient
  const recipient = await userModel.findOne({
    email: recipientEmail,
    isActive: true,
  });

  if (!recipient) {
    throw new AppError("Recipient not found", 404);
  }

  if (recipient._id.toString() === userId.toString()) {
    throw new AppError("Cannot transfer funds to your own wallet", 400);
  }

  const recipientWallet = await walletModel.findOne({
    owner: recipient._id,
  });

  if (!recipientWallet) {
    throw new AppError("Recipient wallet not found", 404);
  }

  // 3. Check existing idempotency key
  let transaction = await transactionModel.findOne({
    initiatedBy: userId,
    idempotencyKey: key,
  });

  const validateExistingRequest = (existing) => {
    const debitEntry = existing.entries.find(
      (entry) => entry.direction === "debit",
    );

    const creditEntry = existing.entries.find(
      (entry) => entry.direction === "credit",
    );

    const storedAmount =
      existing.metadata?.sourceAmountMinor ??
      existing.metadata?.amountMinor ??
      debitEntry?.amountMinor;

    const storedSender =
      existing.metadata?.senderWalletId ?? debitEntry?.wallet?.toString();

    const storedRecipient =
      existing.metadata?.recipientWalletId ?? creditEntry?.wallet?.toString();

    const matches =
      existing.type === "transfer" &&
      storedAmount === amountMinor &&
      storedSender === senderWallet._id.toString() &&
      storedRecipient === recipientWallet._id.toString();

    if (!matches) {
      throw new AppError(
        "Idempotency key already used for another request",
        409,
      );
    }
  };

  // 4. Handle previously completed transactions
  if (transaction) {
    validateExistingRequest(transaction);

    if (transaction.status === "completed") {
      return {
        reference: transaction.reference,
        status: transaction.status,
        message: "Transfer already completed",
      };
    }

    if (transaction.status !== "processing") {
      throw new AppError(`Transfer is already ${transaction.status}`, 409);
    }
  }

  // 5. Fetch exchange rates and create transaction
  if (!transaction) {
    const [exchange, inrExchange] = await Promise.all([
      getExchangeRate(senderWallet.currency, recipientWallet.currency),

      getExchangeRate(senderWallet.currency, "INR"),
    ]);

    const recipientAmountMinor = convertMinorAmount(amountMinor, exchange.rate);

    // Convert sender amount into INR for daily limit
    const sourceAmountInrMinor = convertMinorAmount(
      amountMinor,
      inrExchange.rate,
    );

    const reference = randomUUID();

    try {
      transaction = await transactionModel.create({
        reference,
        initiatedBy: userId,
        type: "transfer",
        status: "processing",

        entries: [
          {
            wallet: senderWallet._id,
            direction: "debit",
            amountMinor,
            currency: senderWallet.currency,
          },
          {
            wallet: recipientWallet._id,
            direction: "credit",
            amountMinor: recipientAmountMinor,
            currency: recipientWallet.currency,
          },
        ],

        exchangeRate: exchange.rate,
        idempotencyKey: key,

        metadata: {
          amountMinor,
          sourceAmountMinor: amountMinor,
          targetAmountMinor: recipientAmountMinor,

          // INR equivalent for daily limit and fraud detection
          sourceAmountInrMinor,

          dailyLimitDate: getDailyLimitDate(),

          senderWalletId: senderWallet._id.toString(),
          recipientWalletId: recipientWallet._id.toString(),

          senderCurrency: senderWallet.currency,
          recipientCurrency: recipientWallet.currency,

          exchangeRateDate: exchange.date,

          inrExchangeRate: inrExchange.rate,
          inrExchangeRateDate: inrExchange.date,
        },
      });
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }

      transaction = await transactionModel.findOne({
        initiatedBy: userId,
        idempotencyKey: key,
      });

      if (!transaction) {
        throw error;
      }

      validateExistingRequest(transaction);

      if (transaction.status === "completed") {
        return {
          reference: transaction.reference,
          status: transaction.status,
          message: "Transfer already completed",
        };
      }

      if (transaction.status !== "processing") {
        throw new AppError(`Transfer is already ${transaction.status}`, 409);
      }
    }
  }

  // 6. Use persisted amounts for retries
  const debitEntry = transaction.entries.find(
    (entry) => entry.direction === "debit",
  );

  const creditEntry = transaction.entries.find(
    (entry) => entry.direction === "credit",
  );

  if (!debitEntry || !creditEntry) {
    throw new AppError(
      "Invalid transfer record. Reconciliation required.",
      500,
    );
  }

  const sourceAmount = debitEntry.amountMinor;
  const targetAmount = creditEntry.amountMinor;

  const sourceAmountInrMinor = transaction.metadata?.sourceAmountInrMinor;

  const reference = transaction.reference;

  if (
    !Number.isSafeInteger(sourceAmountInrMinor) ||
    sourceAmountInrMinor <= 0 ||
    !transaction.metadata?.dailyLimitDate
  ) {
    throw new AppError(
      "Transfer is missing INR limit information. Reconciliation required.",
      500,
    );
  }

  // 7. Check whether sender was already debited
  const alreadyDebited = await walletModel.exists({
    _id: senderWallet._id,
    processedOperationRefs: reference,
  });

  // Do not rerun fraud checks for an already-applied debit.
  if (!alreadyDebited) {
    try {
      await assertNoSuspiciousActivity({
        userId,
        amountInrMinor: sourceAmountInrMinor,
      });
    } catch (error) {
      await transactionModel.updateOne(
        {
          _id: transaction._id,
          status: "processing",
        },
        {
          $set: {
            status: "blocked",
            failureReason: error.message,
          },
        },
      );

      throw error;
    }
  }

  // 8. Debit sender and reserve daily INR limit atomically
  let debitResult;

  try {
    debitResult = await debitWithDailyLimit({
      walletId: senderWallet._id,
      amountMinor: sourceAmount,
      amountInrMinor: sourceAmountInrMinor,
      reference,
    });
  } catch (error) {
    if ([400, 429].includes(error.statusCode)) {
      await transactionModel.updateOne(
        {
          _id: transaction._id,
          status: "processing",
        },
        {
          $set: {
            status: error.statusCode === 429 ? "blocked" : "failed",

            failureReason: error.message,
          },
        },
      );
    }

    throw error;
  }

  // Store actual debit date and balance details.
  if (!debitResult.alreadyApplied) {
    await transactionModel.updateOne(
      { _id: transaction._id },
      {
        $set: {
          "entries.0.balanceBeforeMinor": debitResult.balanceBeforeMinor,

          "entries.0.balanceAfterMinor": debitResult.balanceAfterMinor,

          "metadata.dailyLimitDate": debitResult.dailyLimitDate,
        },
      },
    );
  }

  // 9. Credit recipient atomically
  const recipientUpdated = await walletModel.findOneAndUpdate(
    {
      _id: recipientWallet._id,

      processedOperationRefs: {
        $ne: reference,
      },

      balanceMinor: {
        $lte: Number.MAX_SAFE_INTEGER - targetAmount,
      },
    },
    {
      $inc: {
        balanceMinor: targetAmount,
      },

      $addToSet: {
        processedOperationRefs: reference,
      },
    },
    {
      new: true,
    },
  );

  if (!recipientUpdated) {
    const alreadyCredited = await walletModel.exists({
      _id: recipientWallet._id,
      processedOperationRefs: reference,
    });

    if (!alreadyCredited) {
      // 10. Compensating refund
      const refundedWallet = await refundWalletDebit({
        walletId: senderWallet._id,

        amountMinor: sourceAmount,

        amountInrMinor: sourceAmountInrMinor,

        reference,

        dailyLimitDate: transaction.metadata.dailyLimitDate,
      });

      if (!refundedWallet) {
        const stillDebited = await walletModel.exists({
          _id: senderWallet._id,
          processedOperationRefs: reference,
        });

        if (stillDebited) {
          throw new AppError(
            "Transfer requires reconciliation. Contact support.",
            500,
          );
        }
      }

      await transactionModel.updateOne(
        {
          _id: transaction._id,
          status: "processing",
        },
        {
          $set: {
            status: "refunded",
            failureReason: "Recipient credit failed",
          },
        },
      );

      throw new AppError(
        "Recipient credit failed. Sender refund processed.",
        400,
      );
    }
  } else {
    // Record recipient balance details
    const balanceAfter = recipientUpdated.balanceMinor;

    await transactionModel.updateOne(
      { _id: transaction._id },
      {
        $set: {
          "entries.1.balanceBeforeMinor": balanceAfter - targetAmount,

          "entries.1.balanceAfterMinor": balanceAfter,
        },
      },
    );
  }

  // 11. Complete transfer only after recipient credit
  const completedTransaction = await transactionModel.findOneAndUpdate(
    {
      _id: transaction._id,
      status: "processing",
    },
    {
      $set: {
        status: "completed",
        failureReason: null,
      },
    },
    {
      new: true,
    },
  );

  const finalTransaction =
    completedTransaction || (await transactionModel.findById(transaction._id));

  if (!finalTransaction || finalTransaction.status !== "completed") {
    throw new AppError("Transfer requires reconciliation", 500);
  }

  // 12. Return transfer details
  return {
    reference: finalTransaction.reference,
    status: finalTransaction.status,

    sender: {
      currency: senderWallet.currency,
      amount: formatMinor(sourceAmount),
    },

    recipient: {
      email: recipient.email,
      currency: recipientWallet.currency,
      amount: formatMinor(targetAmount),
    },

    exchangeRate: {
      rate: finalTransaction.exchangeRate,
      date: finalTransaction.metadata?.exchangeRateDate || null,
    },

    dailyLimit: {
      currency: "INR",
      amount: "100000.00",
      appliedAmount: formatMinor(sourceAmountInrMinor),
    },

    message: "Funds transferred successfully",
  };
};
