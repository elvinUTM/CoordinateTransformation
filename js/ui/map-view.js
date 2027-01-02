// OpenLayers map view: street/satellite basemap, Malaysian state outlines, draggable pin,
// bulk point layer, address search (Nominatim), and zoom/center callbacks for URL state sync.

import { STATE_POLYGONS } from "../data/states.js";

export function createMapView({ onPickGeo, onSightlinePick, onMeasurePick, onViewChange, initialBase = "osm", initialZoom = 6 }) {
  const noop = {
    pin() {},
    clearPin() {},
    fit() {},
    setBase() {},
    getBase() { return initialBase; },
    getZoom() { return initialZoom; },
    bulkClear() {},
    bulkAdd() {},
    bulkFit() {},
    setTraverse() {},
    clearTraverse() {},
    setSightline() {},
    clearSightline() {},
    setDrawMode() {},
    setMeasureMode() {},
    setMeasureGeometry() {},
    setSunRay() {},
    clearSunRay() {},
    loadKML() { return 0; },
    clearKML() {},
    setFeatures() {},
    clearFeatures() {},
    setExtractPreview() {},
    clearExtractPreview() {},
    setDigitized() {},
    clearDigitized() {},
    getMetersPerPixel() { return 1; },
    updateSize() {}
  };

  let drawSightlineMode = false;
  let measureMode = false;

  const msgEl = document.getElementById("mapmsg");
  const baseEl = document.getElementById("base");
  const stvEl = document.getElementById("stv");

  if (typeof globalThis.ol === "undefined") {
    if (msgEl) {
      msgEl.textContent = "OpenLayers failed to load. Coordinate math still works offline.";
      msgEl.hidden = false;
    }
    return noop;
  }

  const ol = globalThis.ol;
  try {
    const makeXYZ = (url, attributions) => new ol.source.XYZ({ url, attributions, maxZoom: 19, crossOrigin: "anonymous" });
    const sOSM = makeXYZ(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      "Tiles © Esri"
    );
    const sSAT = makeXYZ(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      "Imagery © Esri"
    );
    const sTER = makeXYZ(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
      "Terrain/Topo © Esri"
    );

    const lOSM = new ol.layer.Tile({ visible: initialBase === "osm", source: sOSM });
    const lSAT = new ol.layer.Tile({ visible: initialBase === "sat", source: sSAT });
    const lTER = new ol.layer.Tile({ visible: initialBase === "ter", source: sTER });
    if (baseEl) baseEl.value = ["osm", "sat", "ter"].includes(initialBase) ? initialBase : "osm";

    for (const src of [sOSM, sSAT, sTER]) {
      src.on("tileloaderror", () => { if (msgEl) msgEl.hidden = false; });
      src.on("tileloadend", () => { if (msgEl) msgEl.hidden = true; });
    }

    const vStates = new ol.source.Vector();
    STATE_POLYGONS.forEach((st) => {
      st.rings.forEach((ring) => {
        vStates.addFeature(new ol.Feature(new ol.geom.Polygon([ring.map((c) => ol.proj.fromLonLat(c))])));
      });
    });
    const lStates = new ol.layer.Vector({
      source: vStates,
      style: new ol.style.Style({
        stroke: new ol.style.Stroke({ color: "rgba(11, 92, 74, 0.75)", width: 1.3 })
      })
    });

    const pinFeature = new ol.Feature(new ol.geom.Point(ol.proj.fromLonLat([101.6869, 3.139])));
    const lPin = new ol.layer.Vector({
      source: new ol.source.Vector({ features: [pinFeature] }),
      style: new ol.style.Style({
        image: new ol.style.Circle({
          radius: 8,
          fill: new ol.style.Fill({ color: "#c2410c" }),
          stroke: new ol.style.Stroke({ color: "#ffffff", width: 3 })
        })
      }),
      zIndex: 9
    });

    const bulkSource = new ol.source.Vector();
    const lBulk = new ol.layer.Vector({
      source: bulkSource,
      style: (f) =>
        new ol.style.Style({
          image: new ol.style.Circle({
            radius: 5,
            fill: new ol.style.Fill({ color: "#1d4ed8" }),
            stroke: new ol.style.Stroke({ color: "#ffffff", width: 2 })
          }),
          text: new ol.style.Text({
            text: f.get("label"),
            offsetY: -14,
            font: "600 12px system-ui",
            fill: new ol.style.Fill({ color: "#0b1f3a" }),
            stroke: new ol.style.Stroke({ color: "#ffffff", width: 3 })
          })
        })
    });

    const travSource = new ol.source.Vector();
    const lTrav = new ol.layer.Vector({
      source: travSource,
      style: (f) => {
        const type = f.getGeometry().getType();
        if (type === "LineString") {
          return new ol.style.Style({
            stroke: new ol.style.Stroke({ color: "#0b5c4a", width: 2.5 })
          });
        }
        return new ol.style.Style({
          image: new ol.style.Circle({
            radius: 6,
            fill: new ol.style.Fill({ color: "#0b5c4a" }),
            stroke: new ol.style.Stroke({ color: "#ffffff", width: 2 })
          }),
          text: new ol.style.Text({
            text: f.get("label") || "",
            offsetY: -15,
            font: "700 12px system-ui",
            fill: new ol.style.Fill({ color: "#0b5c4a" }),
            stroke: new ol.style.Stroke({ color: "#ffffff", width: 3 })
          })
        });
      },
      zIndex: 7
    });

    const losSource = new ol.source.Vector();
    const lLos = new ol.layer.Vector({
      source: losSource,
      style: new ol.style.Style({
        stroke: new ol.style.Stroke({
          color: "#dc2626",
          width: 3,
          lineDash: [8, 6]
        })
      }),
      zIndex: 8
    });

    const measSource = new ol.source.Vector();
    const lMeas = new ol.layer.Vector({
      source: measSource,
      style: (f) => {
        const type = f.getGeometry().getType();
        if (type === "Polygon") {
          return new ol.style.Style({
            fill: new ol.style.Fill({ color: "rgba(217, 119, 6, 0.2)" }),
            stroke: new ol.style.Stroke({ color: "#d97706", width: 2.5 })
          });
        }
        if (type === "LineString") {
          return new ol.style.Style({
            stroke: new ol.style.Stroke({ color: "#d97706", width: 2.5, lineDash: [6, 4] })
          });
        }
        return new ol.style.Style({
          image: new ol.style.Circle({
            radius: 5,
            fill: new ol.style.Fill({ color: "#d97706" }),
            stroke: new ol.style.Stroke({ color: "#ffffff", width: 2 })
          }),
          text: new ol.style.Text({
            text: f.get("label") || "",
            offsetY: -13,
            font: "700 11px system-ui",
            fill: new ol.style.Fill({ color: "#78350f" }),
            stroke: new ol.style.Stroke({ color: "#ffffff", width: 3 })
          })
        });
      },
      zIndex: 8
    });

    const kmlSource = new ol.source.Vector();
    let kmlColor = "#2563eb";
    const lKml = new ol.layer.Vector({
      source: kmlSource,
      style: () =>
        new ol.style.Style({
          fill: new ol.style.Fill({ color: `${kmlColor}33` }),
          stroke: new ol.style.Stroke({ color: kmlColor, width: 2.5 }),
          image: new ol.style.Circle({
            radius: 5,
            fill: new ol.style.Fill({ color: kmlColor }),
            stroke: new ol.style.Stroke({ color: "#ffffff", width: 2 })
          })
        }),
      zIndex: 6
    });

    const sunSource = new ol.source.Vector();
    const lSun = new ol.layer.Vector({
      source: sunSource,
      style: (f) => {
        if (f.getGeometry().getType() === "LineString") {
          return new ol.style.Style({
            stroke: new ol.style.Stroke({ color: "#f59e0b", width: 3.5, lineDash: [10, 5] })
          });
        }
        return new ol.style.Style({
          image: new ol.style.Circle({
            radius: 7,
            fill: new ol.style.Fill({ color: "#f59e0b" }),
            stroke: new ol.style.Stroke({ color: "#ffffff", width: 2 })
          }),
          text: new ol.style.Text({
            text: f.get("label") || "☀",
            offsetY: -16,
            font: "700 12px system-ui",
            fill: new ol.style.Fill({ color: "#92400e" }),
            stroke: new ol.style.Stroke({ color: "#ffffff", width: 3 })
          })
        });
      },
      zIndex: 8
    });

    const featSource = new ol.source.Vector();
    const lFeat = new ol.layer.Vector({
      source: featSource,
      style: (f) => {
        const kind = f.get("kind");
        if (kind === "contour") {
          const major = Boolean(f.get("major"));
          const elev = f.get("elevation");
          return new ol.style.Style({
            stroke: new ol.style.Stroke({
              color: major ? "#b45309" : "rgba(180, 83, 9, 0.55)",
              width: major ? 2 : 1
            }),
            text: major && elev != null
              ? new ol.style.Text({
                  text: `${elev}m`,
                  placement: "line",
                  font: "600 10px system-ui",
                  fill: new ol.style.Fill({ color: "#92400e" }),
                  stroke: new ol.style.Stroke({ color: "#ffffff", width: 2.5 })
                })
              : undefined
          });
        }
        if (f.getGeometry().getType() === "LineString") {
          return new ol.style.Style({
            stroke: new ol.style.Stroke({ color: "#475569", width: 2 })
          });
        }
        return new ol.style.Style({
          fill: new ol.style.Fill({ color: "rgba(14, 165, 233, 0.25)" }),
          stroke: new ol.style.Stroke({ color: "#0284c7", width: 1.5 })
        });
      },
      zIndex: 5
    });

    const previewSource = new ol.source.Vector();
    const lPreview = new ol.layer.Vector({
      source: previewSource,
      style: (f) => {
        const faded = Boolean(f.get("faded"));
        const isCircle = f.get("shape") === "circle";
        const lbl = f.get("label") || "";
        if (isCircle) {
          return [
            new ol.style.Style({
              stroke: new ol.style.Stroke({
                color: faded ? "rgba(255, 255, 255, 0.55)" : "rgba(255, 255, 255, 0.92)",
                width: faded ? 3.5 : 4.5
              })
            }),
            new ol.style.Style({
              stroke: new ol.style.Stroke({
                color: faded ? "rgba(11, 92, 74, 0.55)" : "#0b5c4a",
                width: faded ? 2 : 2.5,
                lineDash: [6, 4]
              })
            })
          ];
        }
        return new ol.style.Style({
          fill: new ol.style.Fill({
            color: faded ? "rgba(11, 92, 74, 0.04)" : "rgba(11, 92, 74, 0.10)"
          }),
          stroke: new ol.style.Stroke({
            color: faded ? "rgba(11, 92, 74, 0.45)" : "#0b5c4a",
            width: faded ? 1.5 : 2.2,
            lineDash: [8, 5]
          }),
          text: lbl
            ? new ol.style.Text({
                text: lbl,
                font: "700 11.5px system-ui",
                fill: new ol.style.Fill({ color: faded ? "rgba(11, 92, 74, 0.7)" : "#0b5c4a" }),
                stroke: new ol.style.Stroke({ color: "#ffffff", width: 3 })
              })
            : undefined
        });
      },
      zIndex: 7
    });

    const digSource = new ol.source.Vector();
    const lDig = new ol.layer.Vector({
      source: digSource,
      style: (f) => {
        const hex = f.get("color") || "#2563eb";
        const isDraft = Boolean(f.get("draft"));
        const isBuffer = Boolean(f.get("buffer"));
        const lbl = f.get("label") || "";
        const gType = f.getGeometry().getType();
        if (isBuffer) {
          return new ol.style.Style({
            fill: new ol.style.Fill({ color: `${hex}2e` }),
            stroke: new ol.style.Stroke({ color: hex, width: 1.4, lineDash: [5, 4] })
          });
        }
        if (gType === "Point") {
          return new ol.style.Style({
            image: new ol.style.Circle({
              radius: isDraft ? 5 : 6,
              fill: new ol.style.Fill({ color: hex }),
              stroke: new ol.style.Stroke({ color: "#ffffff", width: 2 })
            }),
            text: lbl
              ? new ol.style.Text({
                  text: lbl,
                  offsetY: -14,
                  font: "700 11px system-ui",
                  fill: new ol.style.Fill({ color: hex }),
                  stroke: new ol.style.Stroke({ color: "#ffffff", width: 3 })
                })
              : undefined
          });
        }
        return new ol.style.Style({
          fill: gType === "Polygon" ? new ol.style.Fill({ color: `${hex}33` }) : undefined,
          stroke: new ol.style.Stroke({
            color: hex,
            width: 2.5,
            lineDash: isDraft ? [6, 4] : undefined
          }),
          text: lbl && !isDraft
            ? new ol.style.Text({
                text: lbl,
                font: "700 11px system-ui",
                fill: new ol.style.Fill({ color: hex }),
                stroke: new ol.style.Stroke({ color: "#ffffff", width: 3 })
              })
            : undefined
        });
      },
      zIndex: 9
    });

    const map = new ol.Map({
      target: "map",
      layers: [lOSM, lSAT, lTER, lStates, lFeat, lPreview, lKml, lBulk, lTrav, lLos, lSun, lMeas, lDig, lPin],
      view: new ol.View({
        center: ol.proj.fromLonLat([109.5, 4.2]),
        zoom: Number.isFinite(initialZoom) ? initialZoom : 6,
        maxZoom: 20
      })
    });

    map.addControl(new ol.control.ScaleLine());
    map.addControl(
      new ol.control.MousePosition({
        coordinateFormat: ol.coordinate.createStringXY(5),
        projection: "EPSG:4326",
        className: "mpos"
      })
    );

    const translate = new ol.interaction.Translate({ features: new ol.Collection([pinFeature]) });
    translate.on("translateend", () => {
      const c = ol.proj.toLonLat(pinFeature.getGeometry().getCoordinates());
      onPickGeo?.(c[1], c[0], false);
    });
    map.addInteraction(translate);

    map.on("singleclick", (ev) => {
      const c = ol.proj.toLonLat(ev.coordinate);
      if (measureMode && onMeasurePick) {
        onMeasurePick(c[1], c[0]);
      } else if (drawSightlineMode && onSightlinePick) {
        onSightlinePick(c[1], c[0]);
      } else {
        onPickGeo?.(c[1], c[0], false);
      }
    });

    map.getView().on("change:resolution", () => {
      onViewChange?.({ zoom: Math.round(map.getView().getZoom() || 6), base: baseEl?.value || "osm" });
    });

    function applyBase(val) {
      lOSM.setVisible(val === "osm");
      lSAT.setVisible(val === "sat");
      lTER.setVisible(val === "ter");
    }

    baseEl?.addEventListener("change", () => {
      applyBase(baseEl.value);
      onViewChange?.({ zoom: Math.round(map.getView().getZoom() || 6), base: baseEl.value });
    });

    stvEl?.addEventListener("change", () => {
      lStates.setVisible(stvEl.checked);
    });

    window.addEventListener("resize", () => map.updateSize());
    setTimeout(() => map.updateSize(), 350);

    return {
      pin(g) {
        lPin.setVisible(true);
        pinFeature.getGeometry().setCoordinates(ol.proj.fromLonLat([g[1], g[0]]));
      },
      clearPin() {
        lPin.setVisible(false);
      },
      fit(g, targetZoom) {
        const z = targetZoom ?? Math.max(map.getView().getZoom() || 6, 13);
        map.getView().animate({
          center: ol.proj.fromLonLat([g[1], g[0]]),
          zoom: z,
          duration: 280
        });
      },
      setBase(b) {
        const val = ["osm", "sat", "ter"].includes(b) ? b : "osm";
        if (baseEl) baseEl.value = val;
        applyBase(val);
      },
      getBase() {
        return baseEl?.value || "osm";
      },
      getZoom() {
        return Math.round(map.getView().getZoom() || 6);
      },
      setZoom(z) {
        if (Number.isFinite(z)) {
          map.getView().setZoom(Math.min(Math.max(z, 2), 20));
        }
      },
      getCenter() {
        const c = ol.proj.toLonLat(map.getView().getCenter() || [0, 0]);
        return { lat: c[1], lon: c[0] };
      },
      bulkClear() {
        bulkSource.clear();
      },
      bulkAdd(g, label) {
        const f = new ol.Feature(new ol.geom.Point(ol.proj.fromLonLat([g[1], g[0]])));
        f.set("label", label);
        bulkSource.addFeature(f);
      },
      bulkFit() {
        if (bulkSource.getFeatures().length) {
          map.getView().fit(bulkSource.getExtent(), { padding: [60, 60, 60, 60], maxZoom: 15, duration: 300 });
        }
      },
      setTraverse(stations, fitView = true) {
        travSource.clear();
        if (!stations?.length) return;
        const coords = stations.map((s) => ol.proj.fromLonLat([s.lon, s.lat]));
        if (coords.length >= 2) {
          travSource.addFeature(new ol.Feature(new ol.geom.LineString(coords)));
        }
        stations.forEach((s, i) => {
          const f = new ol.Feature(new ol.geom.Point(coords[i]));
          f.set("label", s.id || `STN${i + 1}`);
          travSource.addFeature(f);
        });
        if (fitView) {
          map.getView().fit(travSource.getExtent(), { padding: [70, 70, 70, 70], maxZoom: 18, duration: 300 });
        }
      },
      clearTraverse() {
        travSource.clear();
      },
      setSightline(p1, p2) {
        losSource.clear();
        if (!p1 || !p2) return;
        const line = new ol.Feature(
          new ol.geom.LineString([
            ol.proj.fromLonLat([p1.lon, p1.lat]),
            ol.proj.fromLonLat([p2.lon, p2.lat])
          ])
        );
        losSource.addFeature(line);
      },
      clearSightline() {
        losSource.clear();
      },
      setDrawMode(enabled) {
        drawSightlineMode = Boolean(enabled);
        const mapEl = document.getElementById("map");
        if (mapEl) mapEl.style.cursor = drawSightlineMode || measureMode ? "crosshair" : "";
      },
      setMeasureMode(enabled) {
        measureMode = Boolean(enabled);
        translate.setActive(!measureMode);
        const mapEl = document.getElementById("map");
        if (mapEl) mapEl.style.cursor = drawSightlineMode || measureMode ? "crosshair" : "";
        const mapCol = document.getElementById("mapcol");
        if (mapCol) mapCol.classList.toggle("drawing-active", measureMode);
      },
      setMeasureGeometry(pts, mode) {
        measSource.clear();
        if (!pts?.length) return;
        const coords = pts.map((p) => ol.proj.fromLonLat([p.lon, p.lat]));
        if (mode === "area" && coords.length >= 3) {
          measSource.addFeature(new ol.Feature(new ol.geom.Polygon([[...coords, coords[0]]])));
        } else if (coords.length >= 2) {
          measSource.addFeature(new ol.Feature(new ol.geom.LineString(coords)));
        }
        pts.forEach((_, i) => {
          const f = new ol.Feature(new ol.geom.Point(coords[i]));
          f.set("label", mode === "area" ? `C${i + 1}` : `P${i + 1}`);
          measSource.addFeature(f);
        });
      },
      setSunRay(origin, target, label = "☀ Sun") {
        sunSource.clear();
        if (!origin || !target) return;
        const c1 = ol.proj.fromLonLat([origin.lon, origin.lat]);
        const c2 = ol.proj.fromLonLat([target.lon, target.lat]);
        sunSource.addFeature(new ol.Feature(new ol.geom.LineString([c1, c2])));
        const end = new ol.Feature(new ol.geom.Point(c2));
        end.set("label", label);
        sunSource.addFeature(end);
      },
      clearSunRay() {
        sunSource.clear();
      },
      loadKML(kmlText, color = "#2563eb") {
        kmlColor = color;
        kmlSource.clear();
        const fmt = new ol.format.KML({ extractStyles: false });
        const features = fmt.readFeatures(kmlText, {
          dataProjection: "EPSG:4326",
          featureProjection: "EPSG:3857"
        });
        if (features.length) {
          kmlSource.addFeatures(features);
          map.getView().fit(kmlSource.getExtent(), { padding: [60, 60, 60, 60], maxZoom: 18, duration: 300 });
        }
        return features.length;
      },
      clearKML() {
        kmlSource.clear();
      },
      setFeatures(geojson) {
        featSource.clear();
        if (!geojson?.features?.length) return;
        const fmt = new ol.format.GeoJSON();
        const features = fmt.readFeatures(geojson, {
          dataProjection: "EPSG:4326",
          featureProjection: "EPSG:3857"
        });
        if (features.length) {
          featSource.addFeatures(features);
          map.getView().fit(featSource.getExtent(), { padding: [50, 50, 50, 50], maxZoom: 18, duration: 300 });
        }
      },
      clearFeatures() {
        featSource.clear();
      },
      setExtractPreview(preview, { fit = true, faded = false } = {}) {
        previewSource.clear();
        if (!preview?.ring?.length) return;
        const boxCoords = preview.ring.map(([lon, lat]) => ol.proj.fromLonLat([lon, lat]));
        const boxFeat = new ol.Feature(new ol.geom.Polygon([boxCoords]));
        boxFeat.set("faded", faded);
        boxFeat.set("label", preview.label || "");
        previewSource.addFeature(boxFeat);

        if (preview.center && preview.radiusM > 0) {
          const center3857 = ol.proj.fromLonLat([preview.center.lon, preview.center.lat]);
          const cosLat = Math.max(Math.cos((preview.center.lat * Math.PI) / 180), 0.1);
          const circleFeat = new ol.Feature(new ol.geom.Circle(center3857, preview.radiusM / cosLat));
          circleFeat.set("shape", "circle");
          circleFeat.set("faded", faded);
          previewSource.addFeature(circleFeat);
        }

        if (fit) {
          map.getView().fit(boxFeat.getGeometry().getExtent(), {
            padding: [65, 65, 65, 65],
            maxZoom: 18,
            duration: 260
          });
        }
      },
      clearExtractPreview() {
        previewSource.clear();
      },
      getMetersPerPixel() {
        const res = map.getView().getResolution() || 1;
        const c = ol.proj.toLonLat(map.getView().getCenter() || [0, 0]);
        return res * Math.max(Math.cos((c[1] * Math.PI) / 180), 0.1);
      },
      setDigitized(features = [], draft = null) {
        digSource.clear();
        const buildCorridor3857 = (coords, halfM, latRef) => {
          if (coords.length < 2 || !(halfM > 0)) return null;
          const cosLat = Math.max(Math.cos((latRef * Math.PI) / 180), 0.1);
          const hw = halfM / cosLat;
          const left = [];
          const right = [];
          for (let i = 0; i < coords.length; i++) {
            const dx = i === 0
              ? coords[1][0] - coords[0][0]
              : i === coords.length - 1
                ? coords[i][0] - coords[i - 1][0]
                : coords[i + 1][0] - coords[i - 1][0];
            const dy = i === 0
              ? coords[1][1] - coords[0][1]
              : i === coords.length - 1
                ? coords[i][1] - coords[i - 1][1]
                : coords[i + 1][1] - coords[i - 1][1];
            const len = Math.hypot(dx, dy);
            if (len < 1e-6) continue;
            const nx = -dy / len;
            const ny = dx / len;
            left.push([coords[i][0] + nx * hw, coords[i][1] + ny * hw]);
            right.push([coords[i][0] - nx * hw, coords[i][1] - ny * hw]);
          }
          if (left.length < 2) return null;
          const ring = [...left, ...right.reverse(), left[0]];
          return new ol.geom.Polygon([ring]);
        };
        const addItem = (item, isDraft) => {
          const pts = item?.coords || [];
          if (!pts.length) return;
          const coords = pts.map((p) => ol.proj.fromLonLat([p.lon, p.lat]));
          if (item.type === "LineString" && item.bufferM > 0 && coords.length >= 2) {
            const bufGeom = buildCorridor3857(coords, item.bufferM, pts[0].lat);
            if (bufGeom) {
              const bf = new ol.Feature(bufGeom);
              bf.set("color", item.color || "#0891b2");
              bf.set("buffer", true);
              digSource.addFeature(bf);
            }
          }
          let geom = null;
          if (item.type === "Point") {
            geom = new ol.geom.Point(coords[0]);
          } else if (item.type === "Polygon" && coords.length >= 3) {
            geom = new ol.geom.Polygon([[...coords, coords[0]]]);
          } else if (coords.length >= 2) {
            geom = new ol.geom.LineString(coords);
          }
          if (geom) {
            const f = new ol.Feature(geom);
            f.set("color", item.color || "#2563eb");
            f.set("label", item.name || "");
            f.set("draft", isDraft);
            digSource.addFeature(f);
          }
          if (isDraft) {
            coords.forEach((c, idx) => {
              const vf = new ol.Feature(new ol.geom.Point(c));
              vf.set("color", item.color || "#2563eb");
              vf.set("label", `${idx + 1}`);
              vf.set("draft", true);
              digSource.addFeature(vf);
            });
          }
        };
        features.forEach((it) => addItem(it, false));
        if (draft) addItem(draft, true);
      },
      clearDigitized() {
        digSource.clear();
      },
      updateSize() {
        map.updateSize();
      }
    };
  } catch (err) {
    console.error("Map init error:", err);
    if (msgEl) {
      msgEl.textContent = `The map could not start: ${err.message}. Conversion still works.`;
      msgEl.hidden = false;
    }
    return noop;
  }
}
