import Decimal from "decimal.js";
import { SUPPORTED_CURRENCIES } from "../../utils/constants.js";
import AppError from "../../utils/AppError.js";

const BASE_URL = "https://api.frankfurter.dev/v2";

const rateCache = new Map();

const CACHE_TTL = 60 * 60 * 1000;

export const getExchangeRate = async (base, quote) => {
  if (
    !SUPPORTED_CURRENCIES.includes(base) ||
    !SUPPORTED_CURRENCIES.includes(quote)
  ) {
    throw new AppError("Unsupported currency", 400);
  }

  if (base === quote) {
    return {
      base,
      quote,
      rate: "1",
      date: null,
    };
  }

  const cacheKey = `${base}_${quote}`;
  const cached = rateCache.get(cacheKey);

  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  let response;

  try {
    response = await fetch(
      `${BASE_URL}/rate/${base.toLowerCase()}/${quote.toLowerCase()}`,
      {
        headers: {
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10000),
      },
    );
  } catch (error) {
    throw new AppError("Exchange rate service is currently unavailable", 503);
  }

  if (!response.ok) {
    throw new AppError("Unable to fetch exchange rates", 503);
  }

  const data = await response.json();

  const rate = new Decimal(String(data.rate));

  if (!rate.isFinite() || rate.lte(0) || !data.date) {
    throw new AppError("Invalid exchange rate received", 502);
  }

  const result = {
    base,
    quote,
    rate: rate.toString(),
    date: data.date,
  };

  rateCache.set(cacheKey, {
    data: result,
    expiresAt: Date.now() + CACHE_TTL,
  });

  return result;
};

export const convertMinorAmount = (amountMinor, rate) => {
  const converted = new Decimal(amountMinor)
    .mul(new Decimal(rate))
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);

  if (
    !converted.isFinite() ||
    converted.lte(0) ||
    converted.gt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new AppError("Converted amount is outside the supported range", 400);
  }

  return converted.toNumber();
};