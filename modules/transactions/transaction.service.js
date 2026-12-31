import walletModel from "../../models/wallet.js";
import transactionModel from "../../models/transactions.js";
import AppError from "../../utils/AppError.js";
import { formatMinor } from "../../utils/money.js";

export const getTransactionHistory = async (userId, page = 1, limit = 10) => {
  const wallet = await walletModel.findOne({
    owner: userId,
  });

  if (!wallet) {
    throw new AppError("Wallet not found", 404);
  }

  page = Number(page);
  limit = Number(limit);

  if (
    !Number.isInteger(page) ||
    !Number.isInteger(limit) ||
    page < 1 ||
    limit < 1 ||
    limit > 100
  ) {
    throw new AppError("Invalid pagination parameters", 400);
  }

  const filter = {
    "entries.wallet": wallet._id,
  };

  const [transactions, totalTransactions] = await Promise.all([
    transactionModel
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),

    transactionModel.countDocuments(filter),
  ]);

  const history = transactions.map((transaction) => {
    const entry = transaction.entries.find(
      (item) => item.wallet.toString() === wallet._id.toString(),
    );

    return {
      reference: transaction.reference,
      type: transaction.type,
      status: transaction.status,
      direction: entry.direction,
      amount: formatMinor(entry.amountMinor),
      currency: entry.currency,

      balanceBefore:
        entry.balanceBeforeMinor !== null
          ? formatMinor(entry.balanceBeforeMinor)
          : null,

      balanceAfter:
        entry.balanceAfterMinor !== null
          ? formatMinor(entry.balanceAfterMinor)
          : null,

      timestamp: transaction.createdAt,
    };
  });

  return {
    walletId: wallet._id,
    currency: wallet.currency,

    pagination: {
      currentPage: page,
      pageSize: limit,
      totalTransactions,
      totalPages: Math.ceil(totalTransactions / limit),
    },

    transactions: history,
  };
};