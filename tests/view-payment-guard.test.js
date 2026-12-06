import assert from "node:assert/strict";

import {
    prepareHttpPayment,
    submitHttpPayment,
    confirmHttpPayment,
} from "../src/providers/view/httpPayment.js";

async function runTest({
    allowed = true,
    responseBody = {
        Message: "Successfully done",
        Key: 1,
    },
    networkFailure = false,
}) {

    let requests = 0;

    let savedStatus = null;

    let reserved = false;

    const config = {
        id: "view",
        url: "https://www.pos.view.sy/",
    };

    // Mock HTTP client - no actual connection

    const session = {

        provider: "view",

        url: config.url,

        authenticated: true,

        token: "TEST_TOKEN",

        client: {

            post: async (path, options) => {

                assert.equal(reserved, true);

                requests++;

                assert.equal(
                    path,
                    "/pos-api/api/subdsl/payment"
                );

                assert.equal(
                    options.data.amount,
                    1
                );

                assert.equal(
                    options.data.username,
                    "test@view.sy"
                );

                assert.equal(options.maxRetries, 0);

                if (networkFailure) {
                    throw new Error("Network failure");
                }

                return {
                    status: () => 200,

                    json: async () => responseBody,
                };
            },
        },
    };

    const subscriber = {
        subscriberId: "123456",

        username: "test@view.sy",

        phone: "013-1234567",
    };

    // Mock MongoDB store

    const store = {

        reserveConfirmation: async (data) => {

            assert.equal(
                data.receiptNumber,
                "VIEW-test-order-001"
            );

            assert.equal(
                data.claimId,
                "test-claim-001"
            );

            reserved = allowed;

            return {
                allowed,

                reason: allowed
                    ? null
                    : "ORDER_ALREADY_EXISTS",
            };
        },

        markCompleted: async () => {
            savedStatus = "completed";
        },

        markVerificationRequired: async () => {
            savedStatus = "verification_required";
        },
    };

    const prepared = prepareHttpPayment({

        session,

        config,

        subscriber,

        phone: "1234567",

        amount: 1,
    });

    const confirmation = submitHttpPayment({

        session,

        prepared,

        orderId: "test-order-001",
    });

    // Preparation must not send a payment

    assert.equal(requests, 0);

    const args = {

        session,

        store,

        orderId: "test-order-001",

        claimId: "test-claim-001",

        subscriber,

        confirmation,
    };

    const result = await confirmHttpPayment(args);

    // Same confirmation cannot be reused

    await assert.rejects(
        () => confirmHttpPayment(args)
    );

    return {
        result,
        requests,
        savedStatus,
    };
}

// =========================================
// Test 1: Successful payment
// =========================================

const success = await runTest({});

assert.equal(success.result.status, "completed");

assert.equal(success.requests, 1);

assert.equal(success.savedStatus, "completed");

console.log("[PASS] Successful guarded payment");

// =========================================
// Test 2: Duplicate reservation
// =========================================

const blocked = await runTest({
    allowed: false,
});

assert.equal(blocked.result.status, "blocked");

assert.equal(blocked.requests, 0);

console.log("[PASS] Blocked payment was not sent");

// =========================================
// Test 3: Invalid provider response
// =========================================

const invalid = await runTest({
    responseBody: {
        Message: "Error",
        Key: 0,
    },
});

assert.equal(
    invalid.result.status,
    "verification_required"
);

assert.equal(invalid.requests, 1);

assert.equal(
    invalid.savedStatus,
    "verification_required"
);

console.log("[PASS] Invalid response - no retry");

// =========================================
// Test 4: Network interruption
// =========================================

const failed = await runTest({
    networkFailure: true,
});

assert.equal(
    failed.result.status,
    "verification_required"
);

assert.equal(failed.requests, 1);

assert.equal(
    failed.savedStatus,
    "verification_required"
);

console.log("[PASS] Network failure - no retry");

console.log("All VIEW payment guard tests passed");