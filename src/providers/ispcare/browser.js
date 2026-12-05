// Separate fallback adapter. No automatic fallback after payment submission.
export async function loginBrowser(_page, _config) {
  throw new Error("INET browser adapter not implemented");
}
