import assert from "node:assert/strict";

import {
    validatePaymentResponse,
} from "../src/providers/view/httpPayment.js";

// Successful payment
const success = validatePaymentResponse(200, {
    Message: "Successfully done",
    Key: 1,
});

assert.equal(success.success, true);
assert.equal(success.status, "completed");

console.log("[PASS] Successful payment");

// Invalid success key
const invalidKey = validatePaymentResponse(200, {
    Message: "Successfully done",
    Key: 0,
});

assert.equal(
    invalidKey.status,
    "verification_required"
);

console.log("[PASS] Invalid payment key");

// Server error
const serverError = validatePaymentResponse(500, {});

assert.equal(
    serverError.status,
    "verification_required"
);

console.log("[PASS] Server error");

// Invalid response
const invalidResponse = validatePaymentResponse(
    200,
    null
);

assert.equal(
    invalidResponse.status,
    "verification_required"
);

console.log("[PASS] Invalid response");

console.log("All VIEW response tests passed");