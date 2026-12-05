import { createHttpClient } from "./httpClient.js";

const sessions = new Map();

// ==========================================
// Get or create HTTP session
// ==========================================

export async function getHttpSession(key, url) {

  if (!key || !url) {
    throw new Error("Invalid session configuration");
  }

  const existing = sessions.get(key);

  // Reuse existing session

  if (existing) {

    if (existing.url !== url) {
      throw new Error(`Session URL mismatch: ${key}`);
    }

    return existing.pending;
  }

  // Create independent HTTP client

  const pending = createHttpClient(url).then(
    (client) => ({
      provider: key,
      url,
      client,
      authenticated: false,
    })
  );

  const entry = {
    url,
    pending,
  };

  sessions.set(key, entry);

  // Remove failed session initialization

  pending.catch(() => {
    if (sessions.get(key) === entry) {
      sessions.delete(key);
    }
  });

  return pending;
}

// ==========================================
// Remove provider session
// ==========================================

export async function removeHttpSession(key) {

  const entry = sessions.get(key);

  sessions.delete(key);

  if (!entry) return;

  const session = await entry.pending.catch(() => null);

  if (session) {
    await session.client.dispose();
  }
}

// ==========================================
// Close all HTTP sessions
// ==========================================

export async function closeAllHttpSessions() {

  const results = await Promise.allSettled(
    [...sessions.keys()].map(removeHttpSession)
  );

  if (
    results.some(
      (result) => result.status === "rejected"
    )
  ) {
    throw new Error("HTTP session cleanup failed");
  }
}