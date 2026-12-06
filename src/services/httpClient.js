import { request } from "playwright";
import { env } from "../config/env.js";

// One isolated cookie jar per provider account.
export async function createHttpClient(baseURL) {

  const url = new URL(baseURL);

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password
  ) {
    throw new Error("A valid HTTPS provider URL is required");
  }

  const origin = url.origin;

  const context = await request.newContext({
    baseURL: origin,

    timeout: env.httpTimeout,

    // Disable SSL certificate verification
    ignoreHTTPSErrors: true,

    extraHTTPHeaders: {
      Accept: "text/html,application/xhtml+xml",
    },
  });

  function resolve(path) {

    const target = new URL(path, origin);

    if (
      target.origin !== origin ||
      target.username ||
      target.password
    ) {
      throw new Error("Unexpected HTTP destination");
    }

    return target.href;
  }

  return {

    get: (path, options = {}) =>
      context.get(resolve(path), {
        ...options,
        ignoreHTTPSErrors: true,
        maxRedirects: 0,
        maxRetries: 0,
      }),

    post: (path, options = {}) =>
      context.post(resolve(path), {
        ...options,
        ignoreHTTPSErrors: true,
        maxRedirects: 0,
        maxRetries: 0,
      }),
      

    dispose: () => context.dispose(),

  };
}