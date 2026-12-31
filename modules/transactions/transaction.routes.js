import express from "express";

import authenticate from "../../middlewares/auth.middleware.js";

import { getHistory } from "./transaction.controller.js";

const router = express.Router();

router.get("/", authenticate, getHistory);

export default router;