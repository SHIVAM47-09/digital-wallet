import express from "express";

import { register, login } from "./auth.controller.js";

import validateBody from "../../middlewares/validate.middleware.js";

import {
  registerSchema,
  loginSchema,
} from "../../validators/auth.validator.js";

const router = express.Router();

router.post("/register", validateBody(registerSchema), register);

router.post("/login", validateBody(loginSchema), login);

export default router;