import { z } from "zod";

export const amountSchema = z
  .object({
    amount: z
      .string()
      .regex(/^(0|[1-9]\d*)(\.\d{1,2})?$/, "Enter a valid amount"),
  })
  .strict();