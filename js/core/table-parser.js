// Pure tabular text & DXF detection helpers shared by Bulk table and Traverse / LOS.
// Zero DOM dependencies — safe to unit test directly in Node.

/**
 * Parse CSV / TSV / semicolon / whitespace-delimited text into [id, coord1, coord2, height] rows.
 * Automatically skips a non-numeric header row and treats 3 numeric columns as XYZ (auto-generating IDs).
 */
export function parseTabularRows(text, defaultPrefix = "P") {
  const lines = String(text ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .filter((l) => l.trim());
  const rows = lines.map((l) =>
    l
      .split(/\t|,|;|\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
  );
  if (rows.length && !/\d/.test(rows[0].slice(rows[0].length > 2 ? 1 : 0).join(""))) {
    rows.shift();
  }
  return rows.map((f, i) => {
    if (f.length >= 4) return [f[0], f[1], f[2], f[3]];
    if (f.length === 3) {
      if (f.every((v) => /^-?\d+(?:\.\d+)?$/.test(v))) {
        return [`${defaultPrefix}${i + 1}`, f[0], f[1], f[2]];
      }
      return [f[0], f[1], f[2], "0"];
    }
    return [`${defaultPrefix}${i + 1}`, f[0] ?? "", f[1] ?? "", "0"];
  });
}

/**
 * Return true when a filename or file content indicates an ASCII DXF file.
 */
export function isDxfContent(filename, content) {
  return (
    String(filename ?? "").toLowerCase().endsWith(".dxf") ||
    /^\s*0\s*\r?\n\s*SECTION\b/i.test(String(content ?? ""))
  );
}
