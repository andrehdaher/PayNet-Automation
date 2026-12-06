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
});