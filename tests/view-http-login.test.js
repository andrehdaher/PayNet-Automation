import "dotenv/config";

import { request } from "playwright";

import { env } from "../src/config/env.js";

import {
    loginHttp,
} from "../src/providers/view/httpAuth.js";

const config = {
    id: "view",
    name: "View",
    url: process.env.VIEW_URL,
    username: process.env.VIEW_USERNAME,
    password: process.env.VIEW_PASSWORD,
};

let client;

try {

    console.log("==========================");
    console.log("VIEW HTTP LOGIN TEST");
    console.log("==========================");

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

    const result = await loginHttp(session, config);

    console.dir({
        ...result,

        hasToken: Boolean(session.token),

        hasRefreshToken: Boolean(
            session.refreshToken
        ),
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