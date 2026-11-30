import { loginHttp } from "./httpAuth.js";

import { searchHttp } from "./httpSearch.js";

import {
  prepareHttpPayment,
  submitHttpPayment,
  confirmHttpPayment,
} from "./httpPayment.js";

import { loginBrowser } from "./browser.js";

export const inetProvider = Object.freeze({
  http: {
    login: loginHttp,
    search: searchHttp,
    prepare: prepareHttpPayment,
    submit: submitHttpPayment,
    confirm: confirmHttpPayment,
  },

  browser: {
    login: loginBrowser,
  },
});