import { z } from "zod";

export const transferSchema = z
  .object({
    recipientEmail: z
      .string()
      .trim()
      .email()
      .transform((email) => email.toLowerCase()),

    amount: z
      .string()
      .regex(/^(0|[1-9]\d*)(\.\d{1,2})?$/, "Enter a valid amount"),
  })
  .strict();
