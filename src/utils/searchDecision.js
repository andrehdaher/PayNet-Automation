  // totalCount must be the provider's verified total across all pages.
  export function handleSearchResults(subscribers, totalCount) {
    if (!Array.isArray(subscribers) || !Number.isSafeInteger(totalCount) || totalCount < 0 || subscribers.length > totalCount) {
      return { success: false, status: "manual_required", reason: "UNVERIFIED_RESULT_COUNT" };
    }
    if (totalCount !== 1 || subscribers.length !== 1) {
      return { success: false, status: "manual_required", reason: totalCount === 0 ? "SUBSCRIBER_NOT_FOUND" : totalCount > 1 ? "MULTIPLE_SUBSCRIBERS_FOUND" : "UNVERIFIED_RESULT_COUNT", count: totalCount };
    }
    return { success: true, status: "ready_for_payment", count: 1, subscriber: subscribers[0] };
  }
