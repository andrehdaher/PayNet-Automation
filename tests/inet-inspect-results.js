import { readFile } from "node:fs/promises";
import { parseHtml } from "../src/utils/html.js";

const html = await readFile(
  "inet-search-response.html",
  "utf8"
);

const $ = parseHtml(html);

// Read content without subscriber information
const content = $("#app-data").clone();

content.find("tr.ispcare-list-row").remove();
content.find("script, style").remove();

// Find pagination elements

$("[class], [id]").each((index, element) => {
  const el = $(element);

  const className = el.attr("class") || "";
  const id = el.attr("id") || "";

  if (/pag|count|total|record|nav/i.test(`${className} ${id}`)) {
  }
});

