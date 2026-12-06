import { loginHttp } from "./httpAuth.js";

import { searchHttp } from "./httpSearch.js";

import {
    prepareHttpPayment,
    submitHttpPayment,
    confirmHttpPayment,
} from "./httpPayment.js";

export const viewProvider = Object.freeze({

    http: Object.freeze({

        login: loginHttp,

        search: async (session, phone, config) => {

            const result = await searchHttp(
                session,
                phone,
                config
            );

            if (
                result.success !== true ||
                result.status !== "subscriber_found"
            ) {
                return result;
            }

            const rawId = result.subscriber?.subscriberId;

            const subscriberId =
                typeof rawId === "string" ||
                Number.isSafeInteger(rawId)
                    ? String(rawId).trim()
                    : "";

            if (
                !/^\d+$/.test(subscriberId) ||
                typeof result.subscriber.username !== "string" ||
                !result.subscriber.username.trim()
            ) {
                return {
                    success: false,
                    provider: "view",
                    status: "manual_required",
                    reason: "INVALID_SUBSCRIBER_DATA",
                };
            }

            return {
                ...result,

                status: "ready_for_payment",

                subscriber: {
                    ...result.subscriber,
                    subscriberId,
                },
            };
        },

        prepare: (session, subscriber, amount, config) => {

            return prepareHttpPayment({
                session,
                config,
                subscriber,
                phone: subscriber.phone,
                amount,
            });
        },

        submit: (session, prepared, orderId) => {

            return submitHttpPayment({
                session,
                prepared,
                orderId,
            });
        },

        confirm: confirmHttpPayment,
    }),
});