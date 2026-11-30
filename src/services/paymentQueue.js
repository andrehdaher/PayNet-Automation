const queues = new Map();

export const enqueuePayment = (providerId, task) => {
  if (
    typeof providerId !== "string" ||
    !providerId.trim()
  ) {
    throw new Error("Invalid provider ID");
  }

  if (typeof task !== "function") {
    throw new Error("Payment task must be a function");
  }

  // Get previous task
  const previous =
    queues.get(providerId) || Promise.resolve();

  // Execute after previous task finishes
  const current = previous.then(async () => {

    try {
      return await task();
    } finally {
    }
  });

  // Clean up before returning the final result
  const finished = current.finally(() => {
    if (queues.get(providerId) === tail) {
      queues.delete(providerId);
    }
  });

  // Prevent failure from stopping the queue
  const tail = finished.catch(() => {});

  // Save latest task
  queues.set(providerId, tail);

  return finished;
};

export const isProviderBusy = (providerId) => {
  return queues.has(providerId);
};