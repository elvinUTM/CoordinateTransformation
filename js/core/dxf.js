// Minimal ASCII AutoCAD DXF (AC1009 / R12) exporter for converted points + ID labels.

export function buildDXF(points, isGeo = false) {
  const lines = [
    "0", "SECTION",
    "2", "HEADER",
    "9", "$INSUNITS",
    "70", isGeo ? "0" : "6", // 6 = metres
    "0", "ENDSEC",
    "0", "SECTION",
    "2", "ENTITIES"
  ];

  const textHeight = isGeo ? 0.0002 : 2.5;

  for (const pt of points) {
    if (!pt.v) continue;
    // DXF X = Easting (or Lon if geo), Y = Northing (or Lat if geo)
    const x = isGeo ? pt.v[1] : pt.v[0];
    const y = isGeo ? pt.v[0] : pt.v[1];
    const z = Number.isFinite(pt.hOut) ? pt.hOut : 0;
    const label = String(pt.id || "PT").replace(/[\r\n]/g, " ");

    lines.push(
      "0", "POINT",
      "8", "POINTS",
      "10", x.toFixed(isGeo ? 8 : 3),
      "20", y.toFixed(isGeo ? 8 : 3),
      "30", z.toFixed(3),
      "0", "TEXT",
      "8", "LABELS",
      "10", (x + textHeight * 0.6).toFixed(isGeo ? 8 : 3),
      "20", (y + textHeight * 0.6).toFixed(isGeo ? 8 : 3),
      "30", z.toFixed(3),
      "40", String(textHeight),
      "1", label
    );
  }

  lines.push("0", "ENDSEC", "0", "EOF");
  return lines.join("\r\n") + "\r\n";
}

/**
 * Parse an ASCII DXF file and extract POINT, INSERT, TEXT, and LWPOLYLINE vertices
 * as rows: [id, x, y, z].
 */
export function parseDXF(text) {
  const raw = String(text ?? "").replace(/\r/g, "").split("\n");
  const pairs = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    pairs.push([raw[i].trim(), raw[i + 1].trim()]);
  }

  let inEntities = false;
  let cur = null;
  const rows = [];
  let count = 0;

  const flush = () => {
    if (!cur) return;
    if (cur.type === "POINT" || cur.type === "INSERT" || cur.type === "CIRCLE") {
      if (cur.x != null && cur.y != null) {
        count++;
        rows.push([cur.label || `${cur.layer || "PT"}-${count}`, cur.x, cur.y, cur.z ?? "0"]);
      }
    } else if (cur.type === "LWPOLYLINE" && cur.verts?.length) {
      for (const v of cur.verts) {
        count++;
        rows.push([`${cur.layer || "V"}-${count}`, v[0], v[1], cur.z ?? "0"]);
      }
    }
    cur = null;
  };

  for (let i = 0; i < pairs.length; i++) {
    const [code, val] = pairs[i];
    if (code === "2" && val.toUpperCase() === "ENTITIES") {
      inEntities = true;
      continue;
    }
    if (inEntities && code === "0" && val.toUpperCase() === "ENDSEC") {
      flush();
      break;
    }
    if (!inEntities) continue;

    if (code === "0") {
      flush();
      const t = val.toUpperCase();
      if (["POINT", "INSERT", "CIRCLE", "LWPOLYLINE", "VERTEX"].includes(t)) {
        cur = { type: t, verts: [] };
        if (t === "VERTEX") cur.type = "POINT";
      }
      continue;
    }
    if (!cur) continue;

    if (code === "8") cur.layer = val;
    else if (code === "1") cur.label = val;
    else if (code === "10") {
      if (cur.type === "LWPOLYLINE") cur.verts.push([val, "0"]);
      else cur.x = val;
    } else if (code === "20") {
      if (cur.type === "LWPOLYLINE" && cur.verts.length) cur.verts[cur.verts.length - 1][1] = val;
      else cur.y = val;
    } else if (code === "30") {
      cur.z = val;
    }
  }
  flush();
  return rows;
}
