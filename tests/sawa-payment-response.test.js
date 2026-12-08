import assert from "node:assert/strict";

import {
    validatePaymentResponse,
} from "../src/providers/sawa/httpPayment.js";

// =====================================
// TEST 1: Successful response
// =====================================

const successHtml = `
    <div class="alert alert-success">
        نجاح! تم تسجيل طلبك بنجاح...
    </div>
`;

const success = validatePaymentResponse(
    200,
    successHtml
);

assert.equal(success.success, true);

assert.equal(
    success.status,
    "payment_accepted"
);

console.log("[PASS] Successful payment acceptance");

// =====================================
// TEST 2: Invalid response
// =====================================

const invalid = validatePaymentResponse(
    200,
    "<html>Unknown response</html>"
);

assert.equal(
    invalid.status,
    "verification_required"
);

console.log("[PASS] Invalid response");

// =====================================
// TEST 3: Server error
// =====================================

const serverError = validatePaymentResponse(
    500,
    ""
);

assert.equal(
    serverError.status,
    "verification_required"
);

console.log("[PASS] Server error");

// =====================================
// TEST 4: Insufficient balance
// =====================================

const insufficientBalance =
    validatePaymentResponse(
        200,
        `
        <div class="alert alert-danger">
            رصيد غير كاف
        </div>
        `
    );

assert.equal(
    insufficientBalance.status,
    "verification_required"
);

console.log("[PASS] Error response");

// =====================================
// TEST 5: Login page
// =====================================

const loginPage = validatePaymentResponse(
    200,
    `
    <form>
        <input name="username">
        <input name="password">
    </form>
    `
);

assert.equal(
    loginPage.status,
    "verification_required"
);

console.log("[PASS] Expired session");

// =====================================
// TEST 6: Conflicting response
// =====================================

const conflicting = validatePaymentResponse(
    200,
    `
    ${successHtml}
    <div class="alert alert-danger">
        Error
    </div>
    `
);

assert.equal(
    conflicting.status,
    "verification_required"
);

console.log("[PASS] Conflicting response");

console.log(
    "All SAWA payment response tests passed"
);