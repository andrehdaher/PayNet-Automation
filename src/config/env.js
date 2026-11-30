import "dotenv/config";

function positiveInteger(name, fallback) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`Invalid environment setting: ${name}`);
  }
  return value;
}

export const env = Object.freeze({
  port: positiveInteger("PORT", 5002),
  host: process.env.HOST || "127.0.0.1",
  httpTimeout: positiveInteger("HTTP_TIMEOUT", 120000),
  browserTimeout: positiveInteger("BROWSER_TIMEOUT", 120000),
  browserHeadless: process.env.BROWSER_HEADLESS !== "false",
});
if (env.port > 65535) throw new Error("Invalid PORT");
