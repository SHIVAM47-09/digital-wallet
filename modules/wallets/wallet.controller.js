import { asyncHandler } from "../../utils/asyncHandler.js";
import { transferFunds } from "./wallet.service.js";

import {
  getWalletDetails,
  getWalletBalance,
  depositFunds,
  withdrawFunds,
} from "./wallet.service.js";

export const getWallet = asyncHandler(async (req, res) => {
  const wallet = await getWalletDetails(req.user._id);

  res.status(200).json({
    success: true,
    data: wallet,
  });
});

export const getBalance = asyncHandler(async (req, res) => {
  const balance = await getWalletBalance(req.user._id);

  res.status(200).json({
    success: true,
    data: balance,
  });
});

export const deposit = asyncHandler(async (req, res) => {
  const result = await depositFunds({
    userId: req.user._id,
    amount: req.validatedBody.amount,
    idempotencyKey: req.get("Idempotency-Key"),
  });

  res.status(200).json({
    success: true,
    ...result,
  });
});

export const withdraw = asyncHandler(async (req, res) => {
  const result = await withdrawFunds({
    userId: req.user._id,
    amount: req.validatedBody.amount,
    idempotencyKey: req.get("Idempotency-Key"),
  });

  res.status(200).json({
    success: true,
    ...result,
  });
});

export const transfer = asyncHandler(async (req, res) => {
  const result = await transferFunds({
    userId: req.user._id,
    recipientEmail: req.validatedBody.recipientEmail,
    amount: req.validatedBody.amount,
    idempotencyKey: req.get("Idempotency-Key"),
  });

  res.status(200).json({
    success: true,
    data: result,
  });
});