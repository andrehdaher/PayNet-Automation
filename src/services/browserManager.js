import { chromium } from "playwright";
import { env } from "../config/env.js";

let browser;
let launching;
export async function getBrowser() {
  if (browser?.isConnected()) return browser;
  if (!launching) {
    launching = chromium.launch({ headless: env.browserHeadless })
      .then((instance) => (browser = instance))
      .finally(() => { launching = undefined; });
  }
  return launching;
}
export async function createContext() {
  const instance = await getBrowser();
  const context = await instance.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(env.browserTimeout);
  context.setDefaultNavigationTimeout(env.browserTimeout);
  return context;
}
export async function closeBrowser() {
  if (launching) await launching.catch(() => {});
  if (browser) {
    const instance = browser;
    browser = undefined;
    await instance.close();
  }
}
