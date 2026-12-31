import { asyncHandler } from "../../utils/asyncHandler.js";

import { getTransactionHistory } from "./transaction.service.js";

export const getHistory = asyncHandler(async (req, res) => {
  const result = await getTransactionHistory(
    req.user._id,
    req.query.page || 1,
    req.query.limit || 10,
  );

  res.status(200).json({
    success: true,
    message: "Transaction history fetched successfully",
    data: result,
  });
});