// Coordinate Reference System (CRS) registry for Malaysia.
// Keeps system definitions, EPSG codes, datums, and projection factories in one place.

import { tmMake, cassMake, hotMake } from "../core/projections.js";
import { STATE_ORIGINS } from "./states.js";
import { EVEREST_1830_MOD, EVEREST_1830_SS } from "../core/ellipsoid.js";

export const REGISTRY = {};
export const SYSTEM_ORDER = [];

function register(sys) {
  REGISTRY[sys.id] = sys;
  SYSTEM_ORDER.push(sys.id);
}

register({
  id: "geo",
  name: "GDM2000 / WGS84 Geographic (Lat/Lon)",
  grp: "Geographic",
  datum: "GDM2000 / WGS84",
  epsg: "EPSG:4742 / 4326",
  unit: "deg",
  geo: true,
  desc: "Latitude, Longitude (GRS80 / WGS84 ellipsoids, sub-cm difference)."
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
    name: `GDM2000 / UTM ${z.zone}N`,
    grp: "UTM",
    datum: "GDM2000",
    epsg: z.epsg,
    unit: "m",
    desc: `Transverse Mercator, lon0 ${z.lon0}E, k0 0.9996, FE 500000`,
    p: tmMake(z.lon0, 0.9996, 500000, 0)
  });
}

register({
  id: "rso",
  name: "GDM2000 / Peninsula RSO (EPSG:3375)",
  grp: "Skew grids (RSO and BRSO)",
  datum: "GDM2000",
  epsg: "EPSG:3375",
  unit: "m",
  desc: "Hotine Oblique Mercator A, 4N 102.25E, az 323.0257964667, grid 323.1301023611, k0 0.99984, FE 804671",
  p: hotMake(4, 102.25, 323.02579646666663, 323.13010236111114, 0.99984, 804671, 0)
});

register({
  id: "brso",
  name: "GDM2000 / East Malaysia BRSO (EPSG:3376)",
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
    name: `GDM2000 / ${st.name} Grid`,
    grp: "State grids (Cassini-Soldner)",
    datum: "GDM2000",
    epsg: "JUPEM Cassini",
    unit: "m",
    st,
    getProjection(ctx) {
      const origin = ctx?.epoch === "2009" ? st.g2009 : st.g2000;
      return cassMake(origin[0], origin[1], 0, 0);
    },
    getDesc(ctx) {
      const origin = ctx?.epoch === "2009" ? st.g2009 : st.g2000;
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
  name: "Kertau (RSO) / RSO Malaya (EPSG:3168)",
  grp: "Legacy datums (approximate)",
  datum: "Kertau 1948",
  epsg: "EPSG:3168",
  unit: "m",
  legacy: true,
  ellipsoid: EVEREST_1830_MOD,
  // +towgs84=-11,851,5 means local -> WGS84 adds (-11, +851, +5)
  toWgs84: [-11, 851, 5],
  desc: "Everest 1830 Modified, 3-param shift dX -11 dY 851 dZ 5 (~15-19 m accuracy)"
});

register({
  id: "timbalai",
  name: "Timbalai 1948 / RSO Borneo (EPSG:29873)",
  grp: "Legacy datums (approximate)",
  datum: "Timbalai 1948",
  epsg: "EPSG:29873",
  unit: "m",
  legacy: true,
  ellipsoid: EVEREST_1830_SS,
  toWgs84: [-679, 669, -48],
  desc: "Everest 1830 Sabah/Sarawak, 3-param shift dX -679 dY 669 dZ -48 (~15-19 m accuracy)"
});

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
