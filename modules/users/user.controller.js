import { asyncHandler } from "../../utils/asyncHandler.js";

export const getMyProfile = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    message: "User details fetched successfully",
    data: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      isActive: req.user.isActive,
    },
  });
});