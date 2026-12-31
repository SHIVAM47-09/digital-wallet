import AppError from "./AppError.js";

export const parseAmountToMinor = (amount) => {
  if (
    typeof amount !== "string" ||
    !/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(amount)
  ) {
    throw new AppError(
      "Amount must be a valid positive decimal with up to 2 decimal places",
      400,
    );
  }

  const [whole, fraction = ""] = amount.split(".");

  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));

  if (minor <= 0n || minor > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AppError("Invalid or excessive amount", 400);
  }

  return Number(minor);
};

export const formatMinor = (amountMinor) => {
  const whole = Math.floor(amountMinor / 100);
  const fraction = amountMinor % 100;

  return `${whole}.${String(fraction).padStart(2, "0")}`;
};