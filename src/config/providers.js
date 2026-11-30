import "dotenv/config";

export const providers = Object.freeze({
  inet: Object.freeze({
    id: "inet",
    name: "INET",
    enabled: process.env.INET_ENABLED === "true",
    mode: process.env.INET_MODE || "http",
    url: process.env.INET_URL || "",
    username: process.env.INET_USERNAME || "",
    password: process.env.INET_PASSWORD || "",
    phonePrefix: process.env.INET_PHONE_PREFIX || "",
    searchOperator: "like",
  }),
});
