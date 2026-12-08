import { request } from "playwright";
import * as cheerio from "cheerio";

const urls = [
    "https://sp.sawaisp.sy/",
    "https://sp.sawaisp.sy/abili/",
    "https://sp.sawaisp.sy/abili/login",
    "https://sp.sawaisp.sy/abili/home",

    "http://sp.sawaisp.sy/",
    "http://sp.sawaisp.sy/abili/",
    "http://sp.sawaisp.sy/abili/login",
    "http://sp.sawaisp.sy/abili/home",
];

console.log("==========================");
console.log("SAWA URL PROBE TEST");
console.log("==========================");

for (const url of urls) {

    let client;

    try {

        client = await request.newContext({
            timeout: 15000,
            ignoreHTTPSErrors: true,
        });

        const response = await client.get(url, {
            maxRedirects: 0,
            maxRetries: 0,
        });

        const html = await response.text();

        const $ = cheerio.load(html);

        console.dir({
            url,
            status: response.status(),
            redirect: response.headers()["location"] || null,

            title: $("title").text().trim(),

            loginFormFound:
                $('input[name="username"]').length > 0 &&
                $('input[name="password"]').length > 0,

            csrfTokenFound:
                $('input[name="_token"]').length > 0,
        });

    } catch (error) {

        console.error({
            url,
            error: error.code || error.name,
        });

    } finally {

        if (client) {
            await client.dispose();
        }
    }
}