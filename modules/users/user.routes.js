import express from "express";

import authenticate from "../../middlewares/auth.middleware.js";
import { getMyProfile } from "./user.controller.js";

const router = express.Router();

router.get("/me", authenticate, getMyProfile);

export default router;