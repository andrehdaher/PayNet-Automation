import "dotenv/config";

import { request } from "playwright";

import { env } from "../src/config/env.js";

import {
    loginHttp,
} from "../src/providers/sawa/httpAuth.js";

const config = {

    id: "sawa",

    name: "Sawa",

    url: process.env.SAWA_URL,

    username: process.env.SAWA_USERNAME,

    password: process.env.SAWA_PASSWORD,

    allowInsecureHttp:
        process.env.SAWA_ALLOW_INSECURE_HTTP === "true",
};

let client;

try {

    console.log("==========================");
    console.log("SAWA HTTP LOGIN TEST");
    console.log("==========================");

    if (
        !config.url ||
        !config.username ||
        !config.password
    ) {
        throw new Error("Missing SAWA configuration");
    }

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

        extraHTTPHeaders: {
            Accept: "text/html,application/xhtml+xml",
        },
    });

    const session = {

        provider: "sawa",

        url: config.url,

        client,

        authenticated: false,
    };

    const result = await loginHttp(
        session,
        config
    );

    // Check session cookies without exposing values

    const state = await client.storageState();

    const cookieNames = state.cookies.map(
        cookie => cookie.name
    );

    if (!cookieNames.includes("sawacpsession")) {
        throw new Error("SAWA session cookie missing");
    }

    console.dir({

        ...result,

        cookiesCount: cookieNames.length,

        cookieNames,

        hasSessionCookie:
            cookieNames.includes("sawacpsession"),

        hasXSRFToken:
            cookieNames.includes("XSRF-TOKEN"),
    });

} catch (error) {

    console.error("[Sawa Test] Failed:", {
        name: error.name,
        code: error.code || error.cause?.code,

        message: error.message?.startsWith("SAWA") ||
                 error.message?.startsWith("Invalid SAWA")
            ? error.message
            : "Unexpected connection error",
    });

    process.exitCode = 1;

} finally {

    if (client) {
        await client.dispose();
    }
}