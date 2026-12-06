import "dotenv/config";

import { request } from "playwright";

import { env } from "../src/config/env.js";
import {
    prepareHttpPayment,
} from "../src/providers/view/httpPayment.js";
import {
    loginHttp,
} from "../src/providers/view/httpAuth.js";

import {
    searchHttp,
} from "../src/providers/view/httpSearch.js";

const config = {
    id: "view",
    name: "View",
    url: process.env.VIEW_URL,
    username: process.env.VIEW_USERNAME,
    password: process.env.VIEW_PASSWORD,
    phonePrefix: process.env.VIEW_PHONE_PREFIX || "",
};

const phone = process.argv[2];

let client;

try {

    console.log("==========================");
    console.log("VIEW HTTP SEARCH TEST");
    console.log("==========================");

    if (!phone) {
        throw new Error("Phone number is required");
    }

    if (
        !config.url ||
        !config.username ||
        !config.password
    ) {
        throw new Error("Missing VIEW configuration");
    }

    const url = new URL(config.url);

    if (
        url.origin !== "https://www.pos.view.sy" ||
        url.username ||
        url.password
    ) {
        throw new Error("Invalid VIEW URL");
    }

    // Create secure HTTP client
    client = await request.newContext({
        baseURL: url.origin,
        timeout: env.httpTimeout,
        ignoreHTTPSErrors: false,
    });

    const session = {
        provider: config.id,
        url: config.url,
        client,
        authenticated: false,
        token: null,
        refreshToken: null,
    };

    // Step 1: Login
    const loginResult = await loginHttp(
        session,
        config
    );

    if (!loginResult.success) {
        throw new Error("VIEW login failed");
    }

    // Step 2: Search
    const result = await searchHttp(
        session,
        phone,
        config
    );

    if (
    result.success &&
    result.status === "subscriber_found"
) {

    const prepared = prepareHttpPayment({
        session,
        config,
        subscriber: result.subscriber,
        phone,
        amount: 1,
    });

    console.log("PAYMENT PREPARATION:");

    console.dir({
        success: prepared.success,
        provider: prepared.provider,
        status: prepared.status,
        amount: prepared.amount,
        method: prepared.request.method,
        path: prepared.request.path,
    });
}

    console.log("==========================");
    console.log("SEARCH RESULT");
    console.log("==========================");

    console.dir({
        success: result.success,
        provider: result.provider,
        status: result.status,
        reason: result.reason,
        count: result.count,
        responseFields: result.responseFields,
    });

} catch (error) {

    console.error("[View Test] Failed:", {
        name: error.name,
        code: error.code || error.cause?.code,
    });

    process.exitCode = 1;

} finally {

    if (client) {
        await client.dispose();
    }
}