// Solar (Cerapan Matahari) panel (standalone direct-input workflow enhanced from SOLAR-render-deploy):
// - Select any Malaysian CRS (Cassini, RSO, BRSO, UTM, WGS 84, MRT68/BT68) and enter Station (+ optional RO) coordinates directly
// - Optional "Fill station from map pin" convenience button
// - Auto-computes exact grid convergence (γ), RO grid bearing & distance, and plots red RO line + amber Sun ray on 2D & 3D maps
// - Terrain obstruction check along Sun ray (Open-Meteo DEM + Earth curvature)
// - Best observation windows (15° - 35° alt), 4-pointing Predict schedule, and Reduce field sheet (SET 1 & SET 2)
// - Lazy-loads JUPEM Almanak Sudut Istiwa (2024-2028) on first Reduce click

import { forward, inverse, gridInfo } from "../core/converter.js";
import { R2D } from "../core/ellipsoid.js";
import { REGISTRY, isGeoSystem, buildSelectOptionsHTML } from "../data/systems.js";
import { stateAt, gridForState } from "../data/states.js";
import { sampleSegment, vincentyInverse } from "../core/geodesy.js?v=12";
import {
  dmsStr,
  formatTimeColon,
  sunAtLocal,
  destinationPoint,
  predictObservation,
  scanObservationWindows,
  evaluateSunObstruction,
  reduceSet,
  evaluateSolarSets
} from "../core/solar.js?v=10";

let almanakMod = null;
async function getAlmanakLookup() {
  if (!almanakMod) {
    almanakMod = await import("../data/almanak.js");
  }
  return almanakMod.almanakDec;
}

export function initSolarPanel({ mapView, getContext, getActiveGeo }) {
  const el = (id) => document.getElementById(id);
  const crsEl = el("solCrs");
  const stnEEl = el("solStnE");
  const stnNEl = el("solStnN");
  const stnHEl = el("solStnH");
  const roEEl = el("solRoE");
  const roNEl = el("solRoN");
  const stnELbl = el("solStnELbl");
  const stnNLbl = el("solStnNLbl");
  const roELbl = el("solRoELbl");
  const roNLbl = el("solRoNLbl");
  const dateEl = el("solDate");
  const timeEl = el("solTime");
  const timeLbl = el("solTimeLbl");
  const bsEl = el("solBS");
  const trEl = el("solTR");
  const tempEl = el("solTemp");
  const liveEl = el("solLive");
  const crsInfoEl = el("solCrsInfo");
  const predEl = el("solPred");
  const winEl = el("solWins");
  const losEl = el("solLos");
  const redOutEl = el("solRedOut");

  if (crsEl) {
    crsEl.innerHTML = buildSelectOptionsHTML();
    crsEl.value = "cas_selangor";
  }

  function updateCoordLabels() {
    const geo = isGeoSystem(crsEl?.value || "cas_selangor");
    if (stnELbl) stnELbl.textContent = geo ? "Station Lon (°)" : "Station E (m)";
    if (stnNLbl) stnNLbl.textContent = geo ? "Station Lat (°)" : "Station N (m)";
    if (roELbl) roELbl.textContent = geo ? "RO Lon (°)" : "RO E (m)";
    if (roNLbl) roNLbl.textContent = geo ? "RO Lat (°)" : "RO N (m)";
  }
  updateCoordLabels();

  // Default to today's date (local)
  const now = new Date();
  dateEl.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  function fillStationFromGeo(lat, lon, h = 0, crsOverride = null) {
    const crsId = crsOverride || gridForState(stateAt(lat, lon), lon) || "rso";
    if (crsEl) crsEl.value = crsId;
    updateCoordLabels();
    if (isGeoSystem(crsId)) {
      if (stnEEl) stnEEl.value = lon.toFixed(7);
      if (stnNEl) stnNEl.value = lat.toFixed(7);
    } else {
      const gv = forward(crsId, lat, lon, h, getContext()).v;
      if (stnEEl) stnEEl.value = gv[0].toFixed(3);
      if (stnNEl) stnNEl.value = gv[1].toFixed(3);
    }
    if (stnHEl) stnHEl.value = (h || 0).toFixed(2);
  }

  // Initialize Station fields from current active point on first load
  const initGeo = getActiveGeo?.() || [3.139, 101.6869, 0];
  fillStationFromGeo(initGeo[0], initGeo[1], initGeo[2] || 0);

  function resolveStation() {
    const crsId = crsEl?.value || "cas_selangor";
    const geo = isGeoSystem(crsId);
    const ctx = getContext();
    const sE = parseFloat(stnEEl?.value);
    const sN = parseFloat(stnNEl?.value);
    const h = parseFloat(stnHEl?.value) || 0;

    let lat, lon, label = "Station";
    if (Number.isFinite(sE) && Number.isFinite(sN)) {
      if (geo) {
        lat = sN;
        lon = sE;
      } else {
        const res = inverse(crsId, sE, sN, h, ctx);
        lat = res[0];
        lon = res[1];
      }
    } else {
      const g = getActiveGeo?.() || [3.139, 101.6869, 0];
      lat = g[0];
      lon = g[1];
      label = "Map Pin (enter Station E/N)";
    }

    const convDeg = -gridInfo(crsId, lat, lon, h, ctx).conv * R2D;

    // Optional RO coordinates -> auto-compute RO grid bearing & distance
    const rE = parseFloat(roEEl?.value);
    const rN = parseFloat(roNEl?.value);
    let ro = null;
    let roDistM = null;
    let gridBS = parseFloat(bsEl.value);
    if (Number.isFinite(rE) && Number.isFinite(rN)) {
      let roLat, roLon, dE, dN;
      if (geo) {
        roLat = rN;
        roLon = rE;
        const v = vincentyInverse(lat, lon, roLat, roLon);
        roDistM = v.distance;
        gridBS = v.fwdAzimuth;
      } else {
        const rr = inverse(crsId, rE, rN, h, ctx);
        roLat = rr[0];
        roLon = rr[1];
        dE = rE - sE;
        dN = rN - sN;
        roDistM = Math.hypot(dE, dN);
        gridBS = ((Math.atan2(dE, dN) * 180) / Math.PI + 360) % 360;
      }
      if (Number.isFinite(gridBS)) {
        ro = { lat: roLat, lon: roLon };
        bsEl.value = gridBS.toFixed(4);
      }
    }

    return {
      lat,
      lon,
      h,
      crsId,
      gammaDeg: convDeg,
      label,
      ro,
      roDistM,
      gridBS: Number.isFinite(gridBS) ? gridBS : 0
    };
  }

  function updateSunLive() {
    const st = resolveStation();
    const mins = parseInt(timeEl.value, 10);
    const localHour = mins / 60;
    const hhmm = formatTimeColon(localHour).slice(0, 5);
    timeLbl.textContent = `${hhmm} MYT`;

    const s = sunAtLocal({
      lat: st.lat,
      lon: st.lon,
      h: st.h,
      gammaDeg: st.gammaDeg,
      date: dateEl.value,
      localHour,
      utcOffset: 8,
      temperature: parseFloat(tempEl.value) || 30
    });

    const endPt = destinationPoint(st.lat, st.lon, s.az, 1500);
    if (s.alt > 0) {
      mapView.setSunRay({ lat: st.lat, lon: st.lon }, endPt, `☀ ${hhmm} · Az ${dmsStr(s.az)} · Alt ${s.alt.toFixed(1)}°`);
    } else {
      mapView.clearSunRay();
    }
    if (st.ro) {
      mapView.setSightline({ lat: st.lat, lon: st.lon }, st.ro);
    }

    const altNote =
      s.alt < 0
        ? '<span class="w">Below horizon</span>'
        : s.alt >= 15 && s.alt <= 35
          ? '<span style="color:var(--ok);font-weight:600">Ideal (15°–35°)</span>'
          : s.alt > 60
            ? '<span class="w">Too high (near zenith)</span>'
            : '<span class="note">Usable (check refraction)</span>';

    const crsName = REGISTRY[st.crsId]?.name || st.crsId.toUpperCase();
    let gridCoordStr = "";
    try {
      const gv = forward(st.crsId, st.lat, st.lon, st.h || 0, getContext()).v;
      gridCoordStr = `E ${gv[0].toFixed(3)}, N ${gv[1].toFixed(3)}`;
    } catch (_) {}

    if (crsInfoEl) {
      crsInfoEl.innerHTML =
        `<b>CRS:</b> ${crsName}<br>` +
        `<b>WGS 84:</b> <span class="mono">${st.lat.toFixed(6)}, ${st.lon.toFixed(6)}</span> · h ${st.h.toFixed(2)} m` +
        (gridCoordStr ? `<br><b>Grid:</b> <span class="mono">${gridCoordStr}</span>` : "") +
        (st.ro && st.roDistM != null ? `<br><b>RO:</b> <span class="mono">${dmsStr(st.gridBS)} · ${st.roDistM.toFixed(3)} m</span>` : "");
    }

    liveEl.innerHTML = `
      <div class="kv">
        <span>Station</span><span>${st.label} (P ${s.pressure.toFixed(1)} hPa)</span>
        <span>Coord. system</span><span>${crsName}</span>
        <span>True Azimuth</span><span class="mono"><b>${dmsStr(s.az)}</b></span>
        <span>Grid Bearing</span><span class="mono">${dmsStr(s.gridBearing)} (γ ${st.gammaDeg >= 0 ? "+" : ""}${(st.gammaDeg * 60).toFixed(2)}′)</span>
        <span>Altitude</span><span class="mono">${s.alt.toFixed(2)}° — ${altNote}</span>
        <span>Declination</span><span class="mono">${dmsStr(s.decl, 2)}</span>
      </div>`;
  }

  function renderPrediction() {
    const st = resolveStation();
    const localHour = parseInt(timeEl.value, 10) / 60;
    const gridBS = parseFloat(bsEl.value);
    const pred = predictObservation({
      lat: st.lat,
      lon: st.lon,
      h: st.h,
      gammaDeg: st.gammaDeg,
      gridBS: Number.isFinite(gridBS) ? gridBS : 0,
      circleOnBacksight: trEl.value || "0.0000",
      date: dateEl.value,
      startTime: localHour,
      utcOffset: 8,
      intervalMin: 1,
      temperature: parseFloat(tempEl.value) || 30
    });

    const rows = pred.pointings
      .map(
        (p) => `
      <tr>
        <td>${p.face} ${p.tag}</td>
        <td class="mono">${p.timeStr}</td>
        <td class="mono">${dmsStr(p.horizontal)}</td>
        <td class="mono">${dmsStr(p.vertical)}</td>
        <td class="mono">${p.altitude.toFixed(1)}°</td>
      </tr>`
      )
      .join("");

    predEl.innerHTML = `
      <span class="note">Az rate: ${pred.azRate.toFixed(2)}″/s · Pressure: ${pred.pressure.toFixed(1)} hPa</span>
      <div class="tw" style="margin-top:6px">
        <table>
          <thead><tr><th>Pointing</th><th>MYT</th><th>Hz Circle</th><th>Vt Circle</th><th>Alt</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  function renderWindows() {
    const st = resolveStation();
    const wins = scanObservationWindows({
      lat: st.lat,
      lon: st.lon,
      h: st.h,
      gammaDeg: st.gammaDeg,
      date: dateEl.value,
      utcOffset: 8,
      stepMin: 30
    }).filter((w) => w.ideal);

    if (!wins.length) {
      winEl.innerHTML = '<span class="note">No 15°–35° windows found for this date.</span>';
      return;
    }

    winEl.innerHTML = wins
      .map(
        (w) =>
          `<button class="g sm sol-win" data-mins="${Math.round(w.localHour * 60)}" type="button" style="margin:2px 4px 2px 0">${w.timeStr} · ${dmsStr(w.az, 3).slice(0, 7)} · ${w.alt.toFixed(0)}°</button>`
      )
      .join("");
  }

  async function checkSunTerrain() {
    const st = resolveStation();
    const localHour = parseInt(timeEl.value, 10) / 60;
    const s = sunAtLocal({
      lat: st.lat,
      lon: st.lon,
      h: st.h,
      gammaDeg: st.gammaDeg,
      date: dateEl.value,
      localHour,
      utcOffset: 8,
      temperature: parseFloat(tempEl.value) || 30
    });
    if (s.alt <= 0) {
      losEl.innerHTML = '<span class="w">Sun is below the horizon at this time.</span>';
      return;
    }
    losEl.innerHTML = '<span class="note">Checking terrain along Sun ray (2.5 km)...</span>';
    try {
      const endPt = destinationPoint(st.lat, st.lon, s.az, 2500);
      const pts = sampleSegment(st.lat, st.lon, endPt.lat, endPt.lon, 15);
      const lats = pts.map((p) => p[0].toFixed(6)).join(",");
      const lons = pts.map((p) => p[1].toFixed(6)).join(",");
      const resp = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const elev = data.elevation;
      const { blocked, marginDeg, blockDistM } = evaluateSunObstruction({
        altDeg: s.alt,
        stationLat: st.lat,
        stationH: st.h,
        elevations: elev,
        rayDistM: 2500
      });
      losEl.innerHTML = blocked
        ? `<span class="w">☀ BLOCKED by terrain (~${(blockDistM / 1000).toFixed(2)} km away; needs +${(-marginDeg).toFixed(1)}° altitude).</span>`
        : `<span style="color:var(--ok);font-weight:600">☀ TERRAIN CLEAR (margin +${marginDeg.toFixed(1)}°). Check Satellite/3D for nearby buildings or trees.</span>`;
    } catch (err) {
      losEl.innerHTML = `<span class="w">Elevation check unavailable (${err.message}). Inspect Satellite/3D view.</span>`;
    }
  }

  async function runReduce() {
    const st = resolveStation();
    try {
      const almanakDec = await getAlmanakLookup();
      const readSetInputs = (prefix, name) => {
        const pts = [1, 2, 3, 4].map((i) => ({
          face: i <= 2 ? "FL" : "FR",
          time: el(`${prefix}T${i}`)?.value || "",
          horizontal: el(`${prefix}H${i}`)?.value || "",
          vertical: el(`${prefix}V${i}`)?.value || ""
        }));
        if (!pts.some((p) => p.time && p.horizontal && p.vertical)) return null;
        return reduceSet({
          name,
          lat: st.lat,
          lon: st.lon,
          h: st.h,
          gammaDeg: st.gammaDeg,
          utcOffset: 8,
          date: dateEl.value,
          trOpen: el(`${prefix}TRO`)?.value || "0.0000",
          trClose: el(`${prefix}TRC`)?.value || "",
          declination: el("srDec").value,
          pointings: pts,
          temperature: parseFloat(tempEl.value) || 30,
          almanakLookup: almanakDec
        });
      };

      const set1 = readSetInputs("sr", "SET 1");
      const set2 = readSetInputs("s2", "SET 2");
      const results = [set1, set2].filter(Boolean);
      if (!results.length) {
        redOutEl.innerHTML = '<span class="w">Enter at least one complete FL/FR pointing in SET 1 or SET 2.</span>';
        return;
      }

      const roTarget = parseFloat(bsEl.value);
      const summary = evaluateSolarSets(results, roTarget, 20);
      const { meanGrid, spreadSec, hasSpread, pass, miscloseSec } = summary;
      const spreadBadge = hasSpread
        ? pass
          ? `<span class="badge-pass">PASS ≤ 20″</span>`
          : `<span class="badge-fail">FAIL > 20″</span>`
        : "";
      const setRows = results
        .map(
          (r) =>
            `<div><b>${r.name}:</b> <span class="mono">${dmsStr(r.grid)}</span> · clk ${r.clockSec.toFixed(1)}s · idx ${(r.idx * 60).toFixed(2)}′ · ${r.decSrc}</div>`
        )
        .join("");

      redOutEl.innerHTML = `
        <div class="kv">
          <span>Mean Grid Bearing</span><span class="mono"><b>${dmsStr(meanGrid)}</b></span>
          ${hasSpread ? `<span>Set 1–2 Spread</span><span class="mono">${spreadSec.toFixed(1)}″ ${spreadBadge}</span>` : ""}
          <span>Biasan (P=${results[0].pressure.toFixed(1)} hPa)</span><span class="mono">${(results[0].biasan * 3600).toFixed(1)}″</span>
          ${miscloseSec != null ? `<span>Δ vs. RO Bearing</span><span class="mono">${miscloseSec >= 0 ? "+" : ""}${miscloseSec.toFixed(1)}″</span>` : ""}
        </div>
        <div class="note" style="margin-top:6px">${setRows}</div>`;
    } catch (err) {
      redOutEl.innerHTML = `<span class="w">${err.message}</span>`;
    }
  }

  // Event wiring
  const refreshAll = () => {
    try {
      updateSunLive();
      renderPrediction();
      renderWindows();
    } catch (_) {}
  };

  crsEl?.addEventListener("change", () => {
    updateCoordLabels();
    refreshAll();
  });

  el("solUseActive")?.addEventListener("click", () => {
    const g = getActiveGeo?.() || [3.139, 101.6869, 0];
    fillStationFromGeo(g[0], g[1], g[2] || 0);
    refreshAll();
  });

  [stnEEl, stnNEl, stnHEl, roEEl, roNEl, dateEl, timeEl, bsEl, trEl, tempEl].forEach((inp) => {
    inp?.addEventListener("input", () => {
      try {
        updateSunLive();
        renderPrediction();
      } catch (_) {}
    });
  });

  dateEl?.addEventListener("change", renderWindows);
  el("solCheckLos")?.addEventListener("click", checkSunTerrain);
  el("solClearRay")?.addEventListener("click", () => {
    mapView.clearSunRay();
    losEl.innerHTML = "";
  });
  el("solReduceBtn")?.addEventListener("click", runReduce);

  const loadLot514 = () => {
    if (crsEl) crsEl.value = "cas_selangor";
    updateCoordLabels();
    if (stnEEl) stnEEl.value = "-10885.855";
    if (stnNEl) stnNEl.value = "-40885.480";
    if (stnHEl) stnHEl.value = "0";
    if (roEEl) roEEl.value = "";
    if (roNEl) roNEl.value = "";
    dateEl.value = "2025-06-09";
    bsEl.value = "350.0";
    trEl.value = "350.0000";
    el("srTRO").value = "350.0000";
    el("srTRC").value = "170.0000";
    el("srDec").value = "22.5618";
    const ex = [
      ["9.05", "66.0145", "63.0548"],
      ["9.06", "65.2600", "62.5209"],
      ["9.07", "245.2342", "297.2130"],
      ["9.08", "245.5453", "297.3509"]
    ];
    ex.forEach(([t, h, v], idx) => {
      const i = idx + 1;
      el(`srT${i}`).value = t;
      el(`srH${i}`).value = h;
      el(`srV${i}`).value = v;
    });
    refreshAll();
    runReduce();
  };

  el("solLoadExBtn")?.addEventListener("click", loadLot514);
  el("solLoadExTop")?.addEventListener("click", loadLot514);

  winEl?.addEventListener("click", (e) => {
    const btn = e.target.closest(".sol-win");
    if (btn) {
      timeEl.value = btn.dataset.mins;
      updateSunLive();
      renderPrediction();
    }
  });

  return {
    refresh() {
      updateSunLive();
      renderPrediction();
      renderWindows();
    }
  };
}
