import { load } from "cheerio";
export function parseHtml(html) {
  if (typeof html !== "string") throw new Error("Expected HTML string");
  return load(html);
}
