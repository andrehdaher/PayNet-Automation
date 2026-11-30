export const confirmWithGuard = async ({
  store,
  orderId,
  provider,
  confirmation,
  sendAndVerify,
  phone = null,
}) => {
  // Validate confirmation
  if (
    !confirmation?.success ||
    confirmation.status !== "awaiting_confirmation"
  ) {
    throw new Error("Invalid payment confirmation");
  }

  if (typeof sendAndVerify !== "function") {
    throw new Error("Invalid confirmation handler");
  }

  // Reserve payment
  const reservation = await store.reserveConfirmation({
    orderId,
    provider,
    subscriberId: confirmation.subscriberId,
    amount: confirmation.amount,
    receiptNumber: confirmation.receiptNumber,
    transactionId: confirmation.transactionId,
    phone,
  });

  if (!reservation.allowed) {


    return {
      success: false,
      status: "blocked",
      reason: reservation.reason,
      orderId,
      existingStatus: reservation.status,
    };
  }


  let stage = "SEND_AND_VERIFY";

  try {
    // STEP 1: Send and verify payment

    const result = await sendAndVerify();

    stage = "VALIDATE_RECEIPT";

if (
  result?.success !== true ||
  result.status !== "completed" ||
  result.provider !== provider ||
  result.subscriberId !== confirmation.subscriberId ||
  result.amount !== confirmation.amount ||
  result.receiptNumber !== confirmation.receiptNumber ||
  result.transactionId !== confirmation.transactionId
) {
  throw new Error("Invalid verified payment result");
}


    // STEP 2: Save result in database
    stage = "SAVE_COMPLETED";


   await store.markCompleted(orderId, result);

    return {
      ...result,
      orderId,
    };

  } catch (error) {
    console.error("[Payment Guard] Failed:", {
      orderId,
      stage,
      errorName: error.name,
      reason: String(error.message || "")
        .split("\n")[0]
        .slice(0, 200),
    });

  try {
  await store.markVerificationRequired(
    orderId,
    stage + "_FAILED"
  );
}
catch (storageError) {
      console.error(
        "[Payment Guard] Failed to save verification status:",
        storageError.name
      );
    }

    return {
      success: false,
      status: "verification_required",
      orderId,
      reason: stage + "_FAILED",
    };
  }
};
