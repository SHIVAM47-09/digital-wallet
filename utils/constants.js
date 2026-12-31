export const SUPPORTED_CURRENCIES = ["INR", "USD", "EUR", "GBP"];

export const DEFAULT_CURRENCY = "INR";

export const TRANSACTION_TYPES = ["deposit", "withdrawal", "transfer"];

export const TRANSACTION_STATUS = [
  "processing",
  "completed",
  "failed",
  "refunded",
  "blocked",
];

// Daily outgoing limit: ₹1,00,000
export const DAILY_OUTGOING_LIMIT_INR_MINOR = 10000000;

// High-value transaction threshold: ₹50,000
export const HIGH_VALUE_TRANSACTION_INR_MINOR = 5000000;

export const FRAUD_WINDOW_MINUTES = 10;

export const MAX_RECENT_HIGH_VALUE_TRANSACTIONS = 2;