export const normalizePhone = (phone) => {
  let value = String(phone ?? "")
    .trim()
    .replace(/[\s-]/g, "");

  // Remove phone prefix
  value = value.replace(/^(013|13|33|033)(?=\d{7}$)/, "");

  // Validate phone number
  if (!/^\d{7}$/.test(value)) {
    const error = new Error("Invalid phone number");

    error.code = "INVALID_PHONE_FORMAT";

    throw error;
  }

  return value;
};

export const formatProviderPhone = (phone, prefix = "") => {
  const normalizedPhone = normalizePhone(phone);

  return `${prefix}${normalizedPhone}`;
};
