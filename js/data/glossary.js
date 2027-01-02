// Plain-English Malaysian surveying glossary (structured for future i18n translation).
// Keys match technical terms displayed in Simple Mode Technical details & Pro UI.

export const GLOSSARY = {
  RSO: {
    term: "RSO",
    en: "Rectified Skew Orthomorphic — the standard national map grid for Peninsular Malaysia, tilted slightly to fit the shape of the peninsula."
  },
  BRSO: {
    term: "BRSO",
    en: "Borneo Rectified Skew Orthomorphic — the standard national map grid used across Sabah and Sarawak."
  },
  Cassini: {
    term: "Cassini",
    en: "Cassini-Soldner — the state-level land survey grid used by JUPEM on certified plans (Pelan Akui). Each state has its own local origin."
  },
  GDM2000: {
    term: "GDM2000",
    en: "Geocentric Datum of Malaysia 2000 — Malaysia's modern GPS-aligned coordinate system used on current land plans and RTK surveys."
  },
  Kertau: {
    term: "Kertau",
    en: "Malaysia's older Peninsular Malaysia datum (MRT68 / 1948). Mixing Kertau with GDM2000 shifts points by roughly 180–200 metres."
  },
  Timbalai: {
    term: "Timbalai",
    en: "The older Sabah and Sarawak datum (BT68 / 1948). Always convert to GDM2000 before overlaying onto modern GPS or Google Maps."
  },
  UTM: {
    term: "UTM",
    en: "Universal Transverse Mercator — a worldwide zone grid (47N–50N across Malaysia) commonly used in GIS, drones, and engineering software."
  },
  geoid: {
    term: "geoid",
    en: "The sea-level reference surface (MyGEOID / WMGEOID04). Subtracting geoid height N from GPS height h gives your approximate land level (RL)."
  },
  convergence: {
    term: "convergence",
    en: "The small angle between Grid North on a map and True North on the Earth, needed when comparing bearings from solar or compass checks."
  },
  scaleFactor: {
    term: "scale factor",
    en: "A tiny multiplier (near 1.0000) that corrects for stretching a curved Earth onto a flat map grid when turning grid distance into ground distance."
  }
};
