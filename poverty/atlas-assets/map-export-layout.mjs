import { mapTextWidth } from "./map-font.mjs?v=20261214-15";
import { interfaceText } from "./interface.mjs?v=20261214-31";

const contentWidth = 224;
export const sideMargin = 4;
export const pageWidth = contentWidth + 2 * sideMargin;
export const ink = "#172b3c";
export const perimeterWidth = 0.35;
export const departmentBorder = { color: "#0b1020", width: 0.32, opacity: 0.58 };
export const zoomStroke = { width: 0.48, haloWidth: 1.12 };
const sidePadding = 1.5;
const parisZoom = 1.1;
const parisCenter = 574;

function extendBounds(extent, path) {
  const coordinates = path.match(/-?\d+(?:\.\d+)?/g);
  for (let i = 0; i < coordinates.length; i += 2) {
    const x = Number(coordinates[i]);
    const y = Number(coordinates[i + 1]);
    extent.left = Math.min(extent.left, x);
    extent.right = Math.max(extent.right, x);
    extent.top = Math.min(extent.top, y);
    extent.bottom = Math.max(extent.bottom, y);
  }
}

export function mapExportLayout({ areas, franceOutline, parisOutline, parisLocator, values, scale, language }) {
  if (areas.length !== values.length) throw new RangeError("Exported map values do not match the map geometry.");
  const swatches = [];
  const labels = [];
  const bounds = {};
  for (const key of ["d", "paris"]) {
    const extent = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const area of areas) {
      if (area[key]) extendBounds(extent, area[key]);
    }
    bounds[key] = extent;
  }
  extendBounds(bounds.d, franceOutline);
  const hasParis = Number.isFinite(bounds.paris.top);
  if (hasParis && parisOutline) extendBounds(bounds.paris, parisOutline);
  const west = hasParis ? Math.min(bounds.d.left, parisCenter + (bounds.paris.left - parisCenter) * parisZoom) : bounds.d.left;
  const east = hasParis ? Math.max(bounds.d.right, parisCenter + (bounds.paris.right - parisCenter) * parisZoom) : bounds.d.right;
  const factor = (contentWidth - 2 * sidePadding) / (east - west);
  const mapLeft = sidePadding - west * factor;
  const hasMissing = values.some((value) => !Number.isFinite(value));
  const barTop = 1;
  const barHeight = 7;
  const barBottom = barTop + barHeight;
  const legendSize = 9.5;
  const annotationSize = 8;
  const missingLines = hasMissing ? (language === "fr" ? ["Données", "manquantes"] : ["Missing", "data"]) : [];
  const missingTextWidth = Math.max(0, ...missingLines.map((line) => mapTextWidth(line, annotationSize, false)));
  const missingTextLeft = contentWidth - sidePadding - missingTextWidth;
  const missingSwatchLeft = missingTextLeft - 8;
  const barRight = hasMissing ? Math.min(176, missingSwatchLeft - 3) : 176;
  const legendGap = 9;
  let mapTop = 23;
  if (scale.colors.length) {
    const size = legendSize;
    const widths = scale.labels.map((label) => mapTextWidth(label, size, true));
    const widest = Math.max(...widths);
    const angle = widest > 32 ? Math.PI / 3 : Math.PI / 4;
    const bins = scale.colors.length;
    const labelY = barBottom + 6;
    const left = widths.slice(0, bins).reduce((edge, width, i) => {
      const fraction = i / bins;
      const minimumX = 9 + width * Math.cos(angle);
      return Math.max(edge, (minimumX - fraction * barRight) / (1 - fraction));
    }, 19);
    const binWidth = (barRight - left) / bins;
    for (const [i, color] of scale.colors.entries()) {
      swatches.push({ x: left + i * binWidth, y: barTop, width: binWidth, height: barHeight, color });
    }
    for (const [i, value] of scale.labels.entries()) {
      labels.push({ value, x: left + i * binWidth + 1.5, y: labelY, size, bold: true, align: "right", angle });
    }
    mapTop = Math.max(mapTop, Math.ceil(labelY + widest * Math.sin(angle) + legendGap - bounds.d.top * factor));
  }
  if (hasMissing) {
    swatches.push({ x: missingSwatchLeft, y: barTop, width: 6, height: barHeight, color: scale.missingColor });
    const missingBaseline = barTop + 0.7 * annotationSize;
    for (const [i, value] of missingLines.entries()) {
      labels.push({ value, x: missingTextLeft, y: missingBaseline + (annotationSize + 1) * i, size: annotationSize, align: "left" });
    }
  }

  const frames = [{ key: "d", left: mapLeft, top: mapTop, factor, outline: franceOutline }];
  let zoomLocator = null;
  if (hasParis) {
    // Enlarge the inset around its horizontal center and top edge.
    const insetFactor = factor * parisZoom;
    const insetTop = mapTop + 1 + bounds.paris.top * factor;
    const insetLeft = mapLeft + parisCenter * (factor - insetFactor);
    const inset = { key: "paris", left: Math.min(insetLeft + 2, contentWidth - 0.5 - bounds.paris.right * insetFactor),
      top: insetTop - bounds.paris.top * insetFactor, factor: insetFactor, outline: parisOutline };
    frames.push(inset);
    labels.push({ value: interfaceText[language === "fr" ? "fr" : "en"].parisInset,
      x: inset.left + bounds.paris.right * inset.factor,
      y: insetTop - 2.8, size: annotationSize, bold: true, align: "right" });
    if (parisLocator) {
      // Place the inset anchor in the main map's coordinates for the connector.
      zoomLocator = {
        ...parisLocator,
        insetX: (inset.left + parisLocator.insetX * inset.factor - mapLeft) / factor,
        insetY: (inset.top + parisLocator.insetY * inset.factor - mapTop) / factor,
      };
    }
  }
  const height = Math.max(...frames.map(({ key, top, factor }) => top + bounds[key].bottom * factor)) + 2;
  return { height, frames, swatches, labels, zoomLocator, colors: values.map(scale.classify) };
}
