import { Router } from "express";

import {
  processPayment,
  paymentStatus,
} from "../controllers/paymentController.js";

import {
  automationAuth,
} from "../middleware/automationAuth.js";

const router = Router();

router.use(automationAuth);

router.post("/payments", processPayment);

router.get(
  "/payments/:orderId",
  paymentStatus
);

export default router;