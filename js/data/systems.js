// Coordinate Reference System (CRS) registry for Malaysia.
// Keeps system definitions, EPSG codes, datums, and projection factories in one place.

import { tmMake, cassMake, hotMake } from "../core/projections.js";
import { STATE_ORIGINS } from "./states.js";
import { WGS84, EVEREST_1830_MOD, EVEREST_1830_SS, makeBursaWolf7 } from "../core/ellipsoid.js";

export const REGISTRY = {};
export const SYSTEM_ORDER = [];

export function isGeoSystem(id) {
  return Boolean(REGISTRY[id]?.geo);
}

// Official JUPEM 7-Parameter Bursa-Wolf Transformations (Box 2 — verified against PKPUP 3/2021 Section 3.5(ix)-(xiii))
export const BW7_PMGSN94 = makeBursaWolf7(
  [1.69276, -1.92994, 2.07108, 0.03515, -0.02858, -0.00617, 0.24859],
  WGS84, undefined, "fromGdm"
);
export const BW7_EMGSN97 = makeBursaWolf7(
  [-1.04278, -0.30902, 0.57544, 0.01102, -0.03471, 0.02865, -0.01934],
  WGS84, undefined, "fromGdm"
);
export const BW7_MRT68 = makeBursaWolf7(
  [381.46888, -777.31353, 88.68038, 2.63189, 2.07355, -12.11994, 0.24672],
  EVEREST_1830_MOD, undefined, "fromGdm"
);
export const BW7_BT68_SABAH = makeBursaWolf7(
  [-596.09491, 624.51262, -2.78150, 1.44640, 0.88308, -1.82849, 10.45516],
  EVEREST_1830_SS, undefined, "toGdm"
);
export const BW7_BT68_SARAWAK = makeBursaWolf7(
  [-519.26763, 676.11908, -83.69458, -1.28439, 0.51517, -4.79004, 9.39456],
  EVEREST_1830_SS, undefined, "toGdm"
);

function register(sys) {
  REGISTRY[sys.id] = sys;
  SYSTEM_ORDER.push(sys.id);
}

register({
  id: "geo",
  name: "WGS 84 — Geographic (Lat/Lon)",
  grp: "Geographic",
  datum: "WGS 84",
  epsg: "EPSG:4326",
  unit: "deg",
  geo: true,
  desc: "Latitude, Longitude (WGS 84 / GRS80 ellipsoids, sub-cm difference)."
});

const UTM_ZONES = [
  { id: "utm47", zone: 47, lon0: 99, epsg: "EPSG:32647" },
  { id: "utm48", zone: 48, lon0: 105, epsg: "EPSG:32648" },
  { id: "utm49", zone: 49, lon0: 111, epsg: "EPSG:32649" },
  { id: "utm50", zone: 50, lon0: 117, epsg: "EPSG:32650" }
];

for (const z of UTM_ZONES) {
  register({
    id: z.id,
    name: `WGS 84 / UTM ${z.zone}N`,
    grp: "UTM",
    datum: "WGS 84",
    epsg: z.epsg,
    unit: "m",
    desc: `Transverse Mercator, lon0 ${z.lon0}E, k0 0.9996, FE 500000`,
    p: tmMake(z.lon0, 0.9996, 500000, 0)
  });
}

register({
  id: "rso",
  name: "Peninsula RSO (GDM2000 · EPSG:3375)",
  grp: "Skew grids (RSO and BRSO)",
  datum: "GDM2000",
  epsg: "EPSG:3375",
  unit: "m",
  desc: "Hotine Oblique Mercator A, 4N 102.25E, az 323.0257964667, grid 323.1301023611, k0 0.99984, FE 804671",
  p: hotMake(4, 102.25, 323.02579646666663, 323.13010236111114, 0.99984, 804671, 0)
});

register({
  id: "brso",
  name: "East Malaysia BRSO (GDM2000 · EPSG:3376)",
  grp: "Skew grids (RSO and BRSO)",
  datum: "GDM2000",
  epsg: "EPSG:3376",
  unit: "m",
  desc: "Hotine Oblique Mercator A, 4N 115E, az 53.3158099500, grid 53.1301023611, k0 0.99984 (Sabah, Sarawak, Labuan)",
  p: hotMake(4, 115, 53.315809949999995, 53.13010236111111, 0.99984, 0, 0)
});

for (const st of STATE_ORIGINS) {
  register({
    id: st.id,
    name: `${st.name} Grid (GDM2000)`,
    grp: "State grids (Cassini-Soldner)",
    datum: "GDM2000",
    epsg: "JUPEM Cassini",
    unit: "m",
    st,
    getProjection(ctx) {
      const origin = ctx?.epoch === "2020" ? st.g2020 : ctx?.epoch === "2009" ? st.g2009 : st.g2000;
      return cassMake(origin[0], origin[1], 0, 0);
    },
    getDesc(ctx) {
      const origin = ctx?.epoch === "2020" ? st.g2020 : ctx?.epoch === "2009" ? st.g2009 : st.g2000;
      return `Origin ${st.station}: ${origin[0].toFixed(8)}N ${origin[1].toFixed(8)}E, N=0 E=0`;
    }
  });
}

register({
  id: "custom",
  name: "Custom Cassini origin",
  grp: "State grids (Cassini-Soldner)",
  datum: "GDM2000",
  epsg: "Custom Cassini",
  unit: "m",
  isCustom: true,
  getProjection(ctx) {
    const c = ctx?.custom || [3.680104939, 101.506801614, 0, 0];
    return cassMake(c[0], c[1], c[2] || 0, c[3] || 0);
  },
  getDesc(ctx) {
    const c = ctx?.custom || [3.680104939, 101.506801614, 0, 0];
    return `Custom origin: ${c[0]}N ${c[1]}E, FE=${c[2] || 0}, FN=${c[3] || 0}`;
  }
});

register({
  id: "kertau",
  name: "Kertau (MRT68) / RSO Malaya (EPSG:3168)",
  grp: "Historical & Regional Datums (JUPEM 7-Param)",
  datum: "MRT68 (Kertau)",
  epsg: "EPSG:3168",
  unit: "m",
  bw7: BW7_MRT68,
  p: hotMake(4, 102.25, 323.02579646666663, 323.13010236111114, 0.99984, 804671.299775, 0, EVEREST_1830_MOD),
  desc: "Modified Everest + JUPEM 7-parameter Bursa-Wolf (Box 2 & Box 3)"
});

register({
  id: "timbalai",
  name: "Timbalai (BT68 Sabah) / RSO Borneo",
  grp: "Historical & Regional Datums (JUPEM 7-Param)",
  datum: "BT68 (Sabah)",
  epsg: "EPSG:29873",
  unit: "m",
  bw7: BW7_BT68_SABAH,
  p: hotMake(4, 115, 53.31582047222222, 53.13010236111111, 0.99984, 0, 0, EVEREST_1830_SS),
  desc: "Everest Sabah/Sarawak + JUPEM Sabah 7-parameter Bursa-Wolf"
});

register({
  id: "timbalai_swk",
  name: "Timbalai (BT68 Sarawak) / RSO Borneo",
  grp: "Historical & Regional Datums (JUPEM 7-Param)",
  datum: "BT68 (Sarawak)",
  epsg: "EPSG:29873",
  unit: "m",
  bw7: BW7_BT68_SARAWAK,
  p: hotMake(4, 115, 53.31582047222222, 53.13010236111111, 0.99984, 0, 0, EVEREST_1830_SS),
  desc: "Everest Sabah/Sarawak + JUPEM Sarawak 7-parameter Bursa-Wolf"
});

register({
  id: "mrt68_geo",
  name: "MRT68 (Kertau) — Geographic (Lat/Lon)",
  grp: "Historical & Regional Datums (JUPEM 7-Param)",
  datum: "MRT68 (Kertau)",
  epsg: "EPSG:4245",
  unit: "deg",
  geo: true,
  bw7: BW7_MRT68,
  desc: "Modified Everest Geographic via JUPEM 7-parameter Bursa-Wolf"
});

register({
  id: "bt68_sab_geo",
  name: "BT68 (Sabah) — Geographic (Lat/Lon)",
  grp: "Historical & Regional Datums (JUPEM 7-Param)",
  datum: "BT68 (Sabah)",
  epsg: "EPSG:4298",
  unit: "deg",
  geo: true,
  bw7: BW7_BT68_SABAH,
  desc: "Timbalai 1948 (Sabah) Geographic via JUPEM 7-parameter Bursa-Wolf"
});

register({
  id: "bt68_swk_geo",
  name: "BT68 (Sarawak) — Geographic (Lat/Lon)",
  grp: "Historical & Regional Datums (JUPEM 7-Param)",
  datum: "BT68 (Sarawak)",
  epsg: "EPSG:4298",
  unit: "deg",
  geo: true,
  bw7: BW7_BT68_SARAWAK,
  desc: "Timbalai 1948 (Sarawak) Geographic via JUPEM 7-parameter Bursa-Wolf"
});

register({
  id: "pmgsn94",
  name: "PMGSN94 (1994 Peninsular WGS 84) — Geographic",
  grp: "Historical & Regional Datums (JUPEM 7-Param)",
  datum: "PMGSN94",
  epsg: "PMGSN94",
  unit: "deg",
  geo: true,
  bw7: BW7_PMGSN94,
  desc: "1994 Peninsular GPS Network via JUPEM 7-parameter Bursa-Wolf"
});

register({
  id: "emgsn97",
  name: "EMGSN97 (1997 East Malaysia WGS 84) — Geographic",
  grp: "Historical & Regional Datums (JUPEM 7-Param)",
  datum: "EMGSN97",
  epsg: "EMGSN97",
  unit: "deg",
  geo: true,
  bw7: BW7_EMGSN97,
  desc: "1997 East Malaysia GPS Network via JUPEM 7-parameter Bursa-Wolf"
});

// Old Cassini grids (with legacy false origin shifts from CoordSystemParamList.json; tY=FE, tX=FN)
const OLD_CASSINI = [
  { id: "old_cas_sel", name: "Old Cassini — Selangor, KL & Putrajaya", lat0: 3.68010494444725, lon0: 101.5068016111139, fe: -21759.673, fn: 55960.196 },
  { id: "old_cas_nsm", name: "Old Cassini — N. Sembilan & Melaka", lat0: 2.7121205000028064, lon0: 101.93970269444725, fe: -240.8246, fn: -949.3522 },
  { id: "old_cas_prks", name: "Old Cassini — Perak Selatan", lat0: 4.859068027780583, lon0: 100.81540844444724, fe: -2.134, fn: 133454.876 },
  { id: "old_cas_prku", name: "Old Cassini — Perak Utara", lat0: 4.859068027780583, lon0: 100.81540844444724, fe: -1.767, fn: 133455.013 }
];

for (const oc of OLD_CASSINI) {
  register({
    id: oc.id,
    name: oc.name,
    grp: "Old Cassini (Legacy Shifts)",
    datum: "GDM2000 (Old Origin)",
    epsg: "Old Cassini",
    unit: "m",
    p: cassMake(oc.lat0, oc.lon0, oc.fe, oc.fn),
    desc: `Legacy shift FE ${oc.fe} m, FN ${oc.fn} m`
  });
}

export function buildSelectOptionsHTML() {
  let html = "";
  const seen = [];
  for (const id of SYSTEM_ORDER) {
    const sys = REGISTRY[id];
    if (!seen.includes(sys.grp)) {
      if (seen.length) html += "</optgroup>";
      html += `<optgroup label="${sys.grp}">`;
      seen.push(sys.grp);
    }
    html += `<option value="${id}">${sys.name}</option>`;
  }
  return html + "</optgroup>";
}
