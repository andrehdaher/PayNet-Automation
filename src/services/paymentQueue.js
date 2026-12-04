const queues = new Map();

// ==========================================
// Enqueue payment by provider
// ==========================================

export const enqueuePayment = (providerId, task) => {

  if (
    typeof providerId !== "string" ||
    !providerId.trim() ||
    providerId !== providerId.trim()
  ) {
    throw new Error("Invalid provider ID");
  }

  if (typeof task !== "function") {
    throw new Error("Payment task must be a function");
  }

  // Get previous provider task

  const previous =
    queues.get(providerId) || Promise.resolve();

  // Execute after previous task finishes

  const current = previous.then(() => task());

  // Clean up completed queue

  const finished = current.finally(() => {

    if (queues.get(providerId) === tail) {
      queues.delete(providerId);
    }

  });

  // Prevent failure from stopping the queue

  const tail = finished.catch(() => {});

  // Save latest provider task

  queues.set(providerId, tail);

  return finished;
};

// ==========================================
// Check provider queue status
// ==========================================

export const isProviderBusy = (providerId) => {
  return queues.has(providerId);
};