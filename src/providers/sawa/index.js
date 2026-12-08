
import { loginHttp } from "./httpAuth.js";

import {
  searchHttp,
  formatSawaPhone,
} from "./httpSearch.js";

import {
  prepareHttpPayment,
  submitHttpPayment,
  confirmHttpPayment,
} from "./httpPayment.js";

// ==========================================
// SAWA methods
// ==========================================

const sawaMethods = {

  login: loginHttp,

  // =====================================
  // Search subscriber
  // =====================================

  search: async (session, phone, config) => {

    const result = await searchHttp(
      session,
      phone,
      config
    );

    if (
      result?.success !== true ||
      result.status !== "subscriber_found"
    ) {
      return result;
    }

    const requestedPhone =
      result.subscriber?.requestedPhone;

    const expectedPhone = formatSawaPhone(phone);

    if (
      typeof requestedPhone !== "string" ||
      !/^13\d{7}$/.test(requestedPhone) ||
      requestedPhone !== expectedPhone ||
      typeof result.subscriber.name !== "string" ||
      !result.subscriber.name.trim()
    ) {
      return {
        success: false,
        provider: "sawa",
        status: "manual_required",
        reason: "SUBSCRIBER_NOT_VERIFIED",
      };
    }

    // Successful phone lookup

    return {
      ...result,

      status: "subscriber_found",

      identityVerified: false,

      subscriber: {
        ...result.subscriber,

        subscriberId: requestedPhone,

        phone: requestedPhone.slice(2),

        identityVerified: false,

        phoneLookupVerified: true,

        identityVerificationMethod:
          "provider_phone_lookup",
      },
    };
  },

  // =====================================
  // Prepare payment
  // =====================================

  prepare: (session, subscriber, amount, config) => {

    return prepareHttpPayment({
      session,
      config,

      searchResult: {
        success: true,
        provider: "sawa",
        status: "subscriber_found",
        subscriber,
      },

      phone: subscriber.phone,

      amount,
    });
  },

  // =====================================
  // Submit preparation
  // =====================================

  submit: (session, prepared, orderId, config) => {

    return submitHttpPayment({
      session,
      config,
      prepared,
      orderId,
    });
  },

  // =====================================
  // Confirm payment
  // =====================================

  confirm: confirmHttpPayment,
};

// ==========================================
// Export adapter
// ==========================================

export const sawaProvider = Object.freeze({

  id: "sawa",

  name: "SAWA",

  ...sawaMethods,

  http: Object.freeze({

    ...sawaMethods,

    search: async (session, phone, config) => {

      const result = await sawaMethods.search(
        session,
        phone,
        config
      );

      if (
        result?.success !== true ||
        result.status !== "subscriber_found"
      ) {
        return result;
      }

      const lookupAllowed =
        config.allowPhoneLookupPayment === true &&
        result.subscriber.phoneLookupVerified === true;

      if (
        result.subscriber.identityVerified !== true &&
        !lookupAllowed
      ) {

        return {
          ...result,

          success: false,

          status: "manual_required",

          reason: "SUBSCRIBER_IDENTITY_NOT_VERIFIED",
        };
      }

      console.log(
        "[Sawa] Subscriber eligible for payment"
      );

      return {
        ...result,

        status: "ready_for_payment",
      };
    },
  }),
});
