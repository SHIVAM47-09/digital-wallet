import express from "express";

import authenticate from "../../middlewares/auth.middleware.js";
import validateBody from "../../middlewares/validate.middleware.js";

import { amountSchema } from "../../validators/wallet.validator.js";

import { transferSchema } from "../../validators/transfer.validator.js";

import {
  getWallet,
  getBalance,
  deposit,
  withdraw,
  transfer,
} from "./wallet.controller.js";

const router = express.Router();

// All wallet endpoints require authentication.
router.use(authenticate);

router.get("/", getWallet);

router.get("/balance", getBalance);

router.post("/deposit", validateBody(amountSchema), deposit);

router.post("/withdraw", validateBody(amountSchema), withdraw);

router.post("/transfer", validateBody(transferSchema), transfer);

export default router;
