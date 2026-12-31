import { z } from "zod";
import {
  SUPPORTED_CURRENCIES,
  DEFAULT_CURRENCY,
} from "../utils/constants.js";

const currencySchema = z
  .string()
  .refine(
    (value) => SUPPORTED_CURRENCIES.includes(value),
    "Unsupported currency"
  );

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),

  email: z
    .string()
    .trim()
    .email()
    .transform((value) => value.toLowerCase()),

  password: z.string().min(8).max(72),

  currency: currencySchema.default(DEFAULT_CURRENCY),
}).strict();

export const loginSchema = z.object({
  email: z.string().trim().email().transform((value) => value.toLowerCase()),

  password: z.string().min(8).max(72),
}).strict();