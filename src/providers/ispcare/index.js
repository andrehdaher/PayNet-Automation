import { loginHttp } from "./httpAuth.js";

import { searchHttp } from "./httpSearch.js";

import {
  prepareHttpPayment,
  submitHttpPayment,
  confirmHttpPayment,
} from "./httpPayment.js";

import { loginBrowser } from "./browser.js";

export const ispcareProvider = Object.freeze({
  http: Object.freeze({
    login: loginHttp,
    search: searchHttp,
    prepare: prepareHttpPayment,
    submit: submitHttpPayment,
    confirm: confirmHttpPayment,
  }),

  browser: Object.freeze({
    login: loginBrowser,
  }),
});