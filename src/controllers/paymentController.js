import {
  executePayment,
  getPaymentStatus,
} from "../services/paymentEngine.js";

export const processPayment = async (req, res) => {
  try {
    const {
      orderId,
      provider,
      phone,
      amount,
    } = req.body ?? {};

    if (
      typeof orderId !== "string" ||
      !orderId.trim() ||
      orderId !== orderId.trim() ||
      orderId.length > 128 ||
      typeof phone !== "string" ||
      !phone.trim() ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      provider !== "inet"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment data",
      });
    }

    const result = await executePayment({
      orderId,
      provider,
      phone,
      amount,
    });

    return res.status(200).json(result);

  } catch (error) {

    console.error("[Payment Controller] Failed:", {
      orderId: req.body?.orderId,
      errorName: error.name,
    });

    return res.status(500).json({
      success: false,
      orderId: req.body?.orderId,
      status: "verification_required",
      reason: "INTERNAL_ERROR",
    });
  }
};

export const paymentStatus = async (req, res) => {
  try {
    const result = await getPaymentStatus(
      req.params.orderId
    );

    return res.json(result);

  } catch (error) {

    console.error("[Payment Status] Failed:", {
      orderId: req.params.orderId,
      errorName: error.name,
    });

    return res.status(500).json({
      success: false,
      orderId: req.params.orderId,
      status: "unknown",
      reason: "STATUS_READ_FAILED",
    });
  }
};