const normalizeLabel = (value) => {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .replace(/[:：]\s*$/, "")
    .trim();
};

export const readReceiptField = (
  $,
  container,
  labels
) => {
  const matches = [];

  const normalizedLabels = labels.map(normalizeLabel);

  $(container).find("tr").each((index, row) => {
    const cells = $(row).children("td, th");

    if (cells.length !== 2) {
      return;
    }

    const label = normalizeLabel(
      cells.eq(0).text()
    );

    if (normalizedLabels.includes(label)) {
      const value = cells.eq(1).text().trim();

      matches.push(value);
    }
  });

  if (matches.length !== 1 || !matches[0]) {
    throw new Error(
      `Cannot verify receipt field: ${labels.join("/")}`
    );
  }

  return matches[0];
};