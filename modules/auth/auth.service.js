import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import userModel from "../../models/userModel.js";
import walletModel from "../../models/wallet.js";
import AppError from "../../utils/AppError.js";

const generateToken = (userId) => {
  return jwt.sign(
    {
      sub: userId.toString(),
    },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || "1d",
    },
  );
};

const sanitizeUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
});

export const registerUser = async ({ name, email, password, currency }) => {
  const passwordHash = await bcrypt.hash(
    password,
    Number(process.env.BCRYPT_SALT_ROUNDS) || 12,
  );

  let user;

  try {
    // Step 1: Create user
    user = await userModel.create({
      name,
      email,
      passwordHash,
    });

    // Step 2: Create wallet
    const wallet = await walletModel.create({
      owner: user._id,
      currency,
      balanceMinor: 0,
    });

    // Step 3: Generate authentication token
    const token = generateToken(user._id);

    return {
      token,

      user: sanitizeUser(user),

      wallet: {
        id: wallet._id,
        currency: wallet.currency,
        balanceMinor: wallet.balanceMinor,
      },
    };
  } catch (error) {
    // Compensating operation if wallet creation fails
    if (user?._id) {
      try {
        await walletModel.deleteOne({ owner: user._id });
        await userModel.deleteOne({ _id: user._id });
      } catch (cleanupError) {
        console.error("Registration cleanup failed:", cleanupError.message);
      }
    }

    if (error.code === 11000) {
      throw new AppError("Email already registered", 409);
    }

    throw error;
  }
};

export const loginUser = async ({ email, password }) => {
  const user = await userModel.findOne({ email }).select("+passwordHash");

  if (!user) {
    throw new AppError("Invalid email or password", 401);
  }

  if (!user.isActive) {
    throw new AppError("Account is inactive", 403);
  }

  const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

  if (!isPasswordValid) {
    throw new AppError("Invalid email or password", 401);
  }

  return {
    token: generateToken(user._id),
    user: sanitizeUser(user),
  };
};
