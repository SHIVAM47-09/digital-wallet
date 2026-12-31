import { registerUser, loginUser } from "./auth.service.js";

import { asyncHandler } from "../../utils/asyncHandler.js";

export const register = asyncHandler(async (req, res) => {
  const result = await registerUser(req.validatedBody);

  res.status(201).json({
    success: true,
    message: "User registered successfully",
    data: result,
  });
});

export const login = asyncHandler(async (req, res) => {
  const result = await loginUser(req.validatedBody);

  res.status(200).json({
    success: true,
    message: "Login successful",
    data: result,
  });
});
