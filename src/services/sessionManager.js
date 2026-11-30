import { createHttpClient } from "./httpClient.js";

const sessions = new Map();

// Cache initialization, not proof of authentication. In-memory only.
export async function getHttpSession(key, url) {
  if (!sessions.has(key)) {
    const pending = createHttpClient(url).then((client) => ({ client, authenticated: false }));
    sessions.set(key, pending);
    pending.catch(() => {
      if (sessions.get(key) === pending) sessions.delete(key);
    });
  }
  return sessions.get(key);
}
export async function removeHttpSession(key) {
  const pending = sessions.get(key);
  sessions.delete(key);
  if (!pending) return;
  const session = await pending.catch(() => null);
  if (session) await session.client.dispose();
}
export async function closeAllHttpSessions() {
  const results = await Promise.allSettled([...sessions.keys()].map(removeHttpSession));
  if (results.some((result) => result.status === "rejected")) throw new Error("HTTP session cleanup failed");
}
