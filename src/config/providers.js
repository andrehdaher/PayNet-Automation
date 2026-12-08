
import "dotenv/config";

// ==========================================
// Create provider configuration
// ==========================================

const createProvider = (id, name, adapter = "ispcare") => {

  const prefix = id.toUpperCase();

  return Object.freeze({
    id,
    name,
    adapter,

    enabled:
      process.env[`${prefix}_ENABLED`] === "true",

    mode:
      process.env[`${prefix}_MODE`] || "http",

    url:
      process.env[`${prefix}_URL`] || "",

    username:
      process.env[`${prefix}_USERNAME`] || "",

    password:
      process.env[`${prefix}_PASSWORD`] || "",

    phonePrefix:
      process.env[`${prefix}_PHONE_PREFIX`] || "",

    searchOperator: "like",

    // Allow HTTP for SAWA only

    allowInsecureHttp:
      id === "sawa" &&
      process.env.SAWA_ALLOW_INSECURE_HTTP === "true",

    // SAWA phone lookup payment policy

    allowPhoneLookupPayment:
      id === "sawa" &&
      process.env.SAWA_ALLOW_PHONE_LOOKUP_PAYMENT === "true",
  });
};

// ==========================================
// Registered providers
// ==========================================

export const providers = Object.freeze({

  inet: createProvider("inet", "INET"),

  takamol: createProvider("takamol", "Takamol"),

  lema: createProvider("lema", "Lema"),

  bitakat: createProvider("bitakat", "Bitakat"),

  mts: createProvider("mts", "MTS"),

  line: createProvider("line", "Line"),

  scsnet: createProvider("scsnet", "SCSNet"),

  view: createProvider("view", "View", "view"),

  sawa: createProvider("sawa", "SAWA", "sawa"),
});
