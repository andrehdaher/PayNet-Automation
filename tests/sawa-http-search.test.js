import "dotenv/config";

import { request } from "playwright";

import { env } from "../src/config/env.js";
import {
    prepareHttpPayment,
} from "../src/providers/sawa/httpPayment.js";
import {
    loginHttp,
} from "../src/providers/sawa/httpAuth.js";

import {
    searchHttp,
    formatSawaPhone,
} from "../src/providers/sawa/httpSearch.js";

const config = {

    id: "sawa",

    name: "Sawa",

    url: process.env.SAWA_URL,

    username: process.env.SAWA_USERNAME,

    password: process.env.SAWA_PASSWORD,

    allowInsecureHttp:
        process.env.SAWA_ALLOW_INSECURE_HTTP === "true",
};

const phone = process.argv[2];

let client;

try {

    console.log("==========================");
    console.log("SAWA HTTP SEARCH TEST");
    console.log("==========================");

    if (!phone) {
        throw new Error("Phone number is required");
    }

    const formattedPhone = formatSawaPhone(phone);

    console.log("Original phone:", phone);

    console.log("Formatted phone:", formattedPhone);

    if (!config.allowInsecureHttp) {
        throw new Error("Insecure SAWA HTTP is disabled");
    }

    const url = new URL(config.url);

    if (
        url.origin !== "http://sp.sawaisp.sy" ||
        url.username ||
        url.password
    ) {
        throw new Error("Invalid SAWA URL");
    }

    client = await request.newContext({

        baseURL: url.origin,

        timeout: env.httpTimeout,

        ignoreHTTPSErrors: false,
    });

    const session = {

        provider: "sawa",

        url: config.url,

        client,

        authenticated: false,
    };

    // Login

    const loginResult = await loginHttp(
        session,
        config
    );

    if (!loginResult.success) {
        throw new Error("SAWA login failed");
    }

    // Search

    const result = await searchHttp(
        session,
        phone,
        config
    );

    if (
    result.success === true &&
    result.status === "subscriber_found"
) {

    const prepared = await prepareHttpPayment({

        session,

        config,

        searchResult: result,

        phone,

        amount: 1,
    });

    console.log("==========================");
    console.log("PAYMENT PREPARATION");
    console.log("==========================");

    console.dir(prepared);
}

    console.log("==========================");
    console.log("SEARCH RESULT");
    console.log("==========================");

    console.dir({

        success: result.success,

        provider: result.provider,

        status: result.status,

        reason: result.reason,

        identityVerified: result.identityVerified,

        responseFields: result.responseFields,
    });

} catch (error) {

    console.error("[Sawa Test] Failed:", {

        name: error.name,

        code: error.code || error.cause?.code,
    });

    process.exitCode = 1;

} finally {

    if (client) {
        await client.dispose();
    }
}