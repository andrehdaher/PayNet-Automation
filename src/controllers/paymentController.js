import {
  executePayment,
  getPaymentStatus,
} from "../services/paymentEngine.js";

import { providers } from "../config/providers.js";

// ==========================================
// Validate order ID
// ==========================================

const isValidOrderId = (orderId) => {
  return (
    typeof orderId === "string" &&
    orderId.trim().length > 0 &&
    orderId === orderId.trim() &&
    orderId.length <= 128
  );
};

// ==========================================
// 1. Process payment
// ==========================================

export const processPayment = async (req, res) => {

  const {
    orderId,
    provider,
    phone,
    amount,
  } = req.body ?? {};

  try {

    // Validate payment data

    if (
      !isValidOrderId(orderId) ||
      typeof provider !== "string" ||
      !provider.trim() ||
      provider !== provider.trim() ||
      typeof phone !== "string" ||
      !phone.trim() ||
      !Number.isSafeInteger(amount) ||
      amount <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment data",
        reason: "INVALID_PAYMENT_DATA",
      });
    }

    // ======================================
    // Validate registered provider
    // ======================================

    if (!Object.hasOwn(providers, provider)) {

      return res.status(400).json({
        success: false,
        orderId,
        provider,
        status: "verification_required",
        reason: "PROVIDER_NOT_FOUND",
      });
    }

    const config = providers[provider];

    // ======================================
    // Validate provider availability
    // ======================================

    if (!config.enabled) {

      return res.status(503).json({
        success: false,
        orderId,
        provider,
        status: "verification_required",
        reason: "PROVIDER_DISABLED",
      });
    }

    // ======================================
    // Validate provider mode
    // ======================================

    if (config.mode !== "http") {

      return res.status(503).json({
        success: false,
        orderId,
        provider,
        status: "verification_required",
        reason: "UNSUPPORTED_PROVIDER_MODE",
      });
    }

    // ======================================
    // Execute automatic payment
    // ======================================

    console.log("[Payment Controller] Request received:", {
      orderId,
      provider,
      amount,
    });

    const result = await executePayment({
      orderId,
      provider,
      phone,
      amount,
    });

    // ======================================
    // Validate engine response
    // ======================================

    if (
      result?.orderId !== orderId ||
      result?.provider !== provider
    ) {
      throw new Error("Payment response mismatch");
    }

    return res.status(200).json(result);

  } catch (error) {

    console.error("[Payment Controller] Failed:", {
      orderId: isValidOrderId(orderId)
        ? orderId
        : null,

      provider: typeof provider === "string"
        ? provider
        : null,

      errorName: error.name,
    });

    return res.status(500).json({
      success: false,
      orderId: isValidOrderId(orderId)
        ? orderId
        : null,

      provider: typeof provider === "string"
        ? provider
        : null,

      status: "verification_required",
      reason: "INTERNAL_ERROR",
    });
  }
};

// ==========================================
// 2. Read payment status
// ==========================================

export const paymentStatus = async (req, res) => {

  const { orderId } = req.params;

  try {

    if (!isValidOrderId(orderId)) {

      return res.status(400).json({
        success: false,
        reason: "INVALID_ORDER_ID",
      });
    }

    const result = await getPaymentStatus(orderId);

    return res.status(200).json(result);

  } catch (error) {

    console.error("[Payment Status] Failed:", {
      orderId,
      errorName: error.name,
    });

    return res.status(500).json({
      success: false,
      orderId,
      status: "unknown",
      reason: "STATUS_READ_FAILED",
    });
  }
};