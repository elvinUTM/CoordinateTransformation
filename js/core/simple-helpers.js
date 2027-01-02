// Pure helpers for Simple Mode (zero DOM, 100% unit-testable):
// - Paste splitter for GPS strings like "3.139, 101.687" or DMS
// - 16 Malaysian state/FT -> Cassini grid lookup
// - Coordinate-vs-system mismatch detection with plain-English guidance & one-click fix action

import { splitPastedPair, parseAngle, readInputPair } from "./formatters.js";
import { gridForState } from "../data/states.js";

export const MALAYSIA_STATES = [
  "Selangor",
  "Kuala Lumpur",
  "Putrajaya",
  "Johor",
  "Kedah",
  "Kelantan",
  "Melaka",
  "Negeri Sembilan",
  "Pahang",
  "Perak",
  "Perlis",
  "Pulau Pinang",
  "Terengganu",
  "Sabah",
  "Sarawak",
  "Labuan"
];

/**
 * Resolve the recommended Cassini/local grid ID for a Malaysian state name.
 */
export function detectStateGrid(stateName, lon = null) {
  if (!stateName) return null;
  if (stateName === "Sabah" || stateName === "Sarawak" || stateName === "Labuan") {
    return "brso";
  }
  return gridForState(stateName, lon) || null;
}

/**
 * Parse a pasted GPS coordinate string like "3.139, 101.687", "3.139 101.687",
 * or "3 08 20.4 N, 101 41 12.8 E". Returns { lat, lon } or null.
 */
export function parseSimplePaste(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  const pair = splitPastedPair(raw);
  if (!pair || pair.length < 2) return null;
  const a = parseAngle(pair[0]);
  const b = parseAngle(pair[1]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  // Swap automatically if user pasted lon, lat (Malaysia lon ~98-120, lat ~0-9)
  if (Math.abs(a) > 90 && Math.abs(b) <= 90) {
    return { lat: b, lon: a, swapped: true };
  }
  return { lat: a, lon: b, swapped: false };
}

/**
 * Detect common beginner input-vs-system mismatches and return plain-English warning + fix action.
 * mode: "gps" | "plan"
 */
export function detectCoordinateMismatch({
  mode,
  rawA,
  rawB,
  selectedState,
  actualState = null,
  lat = null,
  lon = null
}) {
  const a = parseFloat(rawA);
  const b = parseFloat(rawB);

  if (mode === "gps") {
    const pair = readInputPair(true, String(rawA ?? ""), String(rawB ?? ""), "en");
    const lat = pair[0];
    const lonV = pair[1];
    if (Number.isFinite(lat) && Number.isFinite(lonV)) {
      if (Math.abs(lat) > 90 || Math.abs(lonV) > 180) {
        return {
          code: "grid_in_gps",
          message:
            "These numbers are too large for latitude/longitude — they look like map grid coordinates (metres). Converting as-is will fail or put the point in the wrong place.",
          actionLabel: "Switch to Drawing / Plan coordinates",
          action: "switch_to_plan"
        };
      }
    }
    return null;
  }

  if (mode === "plan") {
    // Check if user entered Malaysian GPS lat/lon values into the E / N drawing boxes
    const looksLikeLat = (v) => Number.isFinite(v) && v >= 0.5 && v <= 8.5;
    const looksLikeLon = (v) => Number.isFinite(v) && v >= 98.0 && v <= 120.0;
    const bothSmallDeg =
      Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 180 && Math.abs(b) <= 180;
    const singleLonTyped = looksLikeLon(a) || looksLikeLon(b);
    const pairLatLon =
      (looksLikeLat(a) && looksLikeLon(b)) || (looksLikeLat(b) && looksLikeLon(a));

    if (pairLatLon || (singleLonTyped && (!Number.isFinite(b) || !Number.isFinite(a) || bothSmallDeg))) {
      return {
        code: "gps_in_plan",
        allowOverride: true,
        message:
          "This looks like latitude/longitude, not grid coordinates — converting as-is would put the point in the wrong place.",
        actionLabel: "Use GPS / phone coordinates instead",
        action: "switch_to_gps",
        overrideLabel: "Convert as drawing coordinates anyway"
      };
    }

    // Check if inverse result fell outside Malaysia or magnitude doesn't fit a state Cassini grid
    const isCassini = selectedState && !["Sabah", "Sarawak", "Labuan"].includes(selectedState);
    const hugeForCassini = isCassini && Number.isFinite(a) && Number.isFinite(b) && Math.hypot(a, b) > 350000;
    const outsideMy =
      Number.isFinite(lat) && Number.isFinite(lon) &&
      (lat < 0.5 || lat > 8.0 || lon < 98.0 || lon > 120.0);

    if (outsideMy || hugeForCassini) {
      return {
        code: "magnitude_or_outside_my",
        message: hugeForCassini
          ? `These numbers (${a}, ${b}) are much larger than typical ${selectedState} state grid coordinates — they may be RSO or UTM coordinates instead. Using the wrong grid shifts the point by hundreds of kilometres.`
          : `Using the ${selectedState || "selected"} grid puts this point outside Malaysia. Check the state name, East/North order, or try Pro mode if your plan uses RSO or UTM.`,
        actionLabel: "Switch to Pro mode (RSO / UTM)",
        action: "switch_to_pro"
      };
    }

    // Check if converted point actually landed in a different state than selected
    if (selectedState && actualState && actualState !== selectedState) {
      const pairKl =
        (selectedState === "Selangor" && (actualState === "Kuala Lumpur" || actualState === "Putrajaya")) ||
        (selectedState === "Kuala Lumpur" && actualState === "Selangor") ||
        (selectedState === "Putrajaya" && actualState === "Selangor");
      const pairNs =
        (selectedState === "Negeri Sembilan" && actualState === "Melaka") ||
        (selectedState === "Melaka" && actualState === "Negeri Sembilan");
      const pairPrk =
        (selectedState === "Kedah" && actualState === "Perlis") ||
        (selectedState === "Perlis" && actualState === "Kedah");

      if (!pairKl && !pairNs && !pairPrk) {
        const recGrid = detectStateGrid(actualState, lon);
        return {
          code: "wrong_state",
          message: `You selected ${selectedState}, but these coordinates fall in ${actualState}. Using the wrong state grid shifts your location by hundreds of metres or kilometres.`,
          actionLabel: recGrid ? `Switch to ${actualState} grid` : null,
          action: recGrid ? "switch_state" : null,
          suggestedState: actualState
        };
      }
    }
  }

  return null;
}

/**
 * Build a plain-English summary sentence for Simple Mode results.
 */
export function buildSimpleSummary({
  mode,
  locationName,
  lat,
  lon,
  gridName,
  gridE,
  gridN,
  stateName
}) {
  const place = locationName || "Malaysia";
  if (mode === "gps") {
    const usedFor = stateName ? ` (used for land survey in ${stateName})` : "";
    return `This point is in ${place}. In the ${gridName}${usedFor} it is E ${gridE.toFixed(3)}, N ${gridN.toFixed(3)}.`;
  }
  return `This point is in ${place}. On GPS / Google Maps it is ${lat.toFixed(6)}, ${lon.toFixed(6)}.`;
}
