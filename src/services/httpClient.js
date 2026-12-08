
import { request } from "playwright";
import { env } from "../config/env.js";

export async function createHttpClient(
  baseURL,
  { allowInsecureHttp = false } = {}
) {
  const url = new URL(baseURL);

  const isHttps = url.protocol === "https:";

  const isAllowedHttp =
    allowInsecureHttp &&
    url.protocol === "http:" &&
    url.origin === "http://sp.sawaisp.sy";

  if (
    (!isHttps && !isAllowedHttp) ||
    url.username ||
    url.password
  ) {
    throw new Error("Invalid provider URL");
  }

  const origin = url.origin;

  const context = await request.newContext({
    baseURL: origin,

    timeout: env.httpTimeout,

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
        maxRedirects: 0,
        maxRetries: 0,
      }),

    post: (path, options = {}) =>
      context.post(resolve(path), {
        ...options,
        maxRedirects: 0,
        maxRetries: 0,
      }),

    dispose: () => context.dispose(),
  };
}
