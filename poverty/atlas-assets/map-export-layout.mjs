import { mapTextWidth } from "./map-font.mjs?v=20261214-15";

export const pageWidth = 224;
export const margin = 5;
export const ink = "#172b3c";
export const border = "#0b1020";
export const borderOpacity = 0.58;
export const borderWidth = 0.32;
export const parisLift = 3;

export function mapExportLayout({ areas, outlines, values, scale, map, language }) {
  if (areas.length !== values.length) throw new RangeError("Exported map values do not match the map geometry.");
  const swatches = [];
  const labels = [];
  const factor = (pageWidth - 2 * margin) / map.width;
  let shapeTop = Infinity;
  let shapeBottom = -Infinity;
  for (const { d, paris } of [...areas, ...outlines]) {
    for (const path of [d, paris]) {
      if (!path) continue;
      const coordinates = path.match(/-?\d+(?:\.\d+)?/g);
      for (let i = 1; i < coordinates.length; i += 2) {
        const y = Number(coordinates[i]);
        shapeTop = Math.min(shapeTop, y);
        shapeBottom = Math.max(shapeBottom, y);
      }
    }
  }
  const barTop = 1;
  const barHeight = 7;
  const barRight = 176;
  const barBottom = barTop + barHeight;
  const legendGap = 9;
  let mapTop = 21;
  if (scale.colors.length) {
    const size = 9.5;
    const widths = scale.labels.map((label) => mapTextWidth(label, size, true));
    const widest = Math.max(...widths);
    const angle = widest > 32 ? Math.PI / 3 : Math.PI / 4;
    const bins = scale.colors.length;
    const labelY = barBottom + 6;
    const left = widths.slice(0, bins).reduce((edge, width, i) => {
      const fraction = i / bins;
      const minimumX = margin + 4 + width * Math.cos(angle);
      return Math.max(edge, (minimumX - fraction * barRight) / (1 - fraction));
    }, 19);
    const binWidth = (barRight - left) / bins;
    for (const [i, color] of scale.colors.entries()) {
      swatches.push({ x: left + i * binWidth, y: barTop, width: binWidth, height: barHeight, color });
    }
    for (const [i, value] of scale.labels.entries()) {
      labels.push({ value, x: left + i * binWidth + 1.5, y: labelY, size, bold: true, align: "right", angle });
    }
    mapTop = Math.max(mapTop, Math.ceil(labelY + widest * Math.sin(angle) + legendGap - shapeTop * factor));
  }
  if (values.some((value) => !Number.isFinite(value))) {
    const x = barRight + 3;
    swatches.push({ x, y: barTop, width: 6, height: barHeight, color: scale.missingColor });
    const lines = language === "fr" ? ["Données", "manquantes"] : ["Missing", "data"];
    for (const [i, value] of lines.entries()) {
      labels.push({ value, x: x + 8, y: barBottom - 1 + 8 * i, size: 6.5, align: "left" });
    }
  }

  const height = mapTop + shapeBottom * factor + 2;
  if (areas.some((area) => area.paris)) {
    labels.push({ value: "Paris", x: margin + 574 * factor, y: mapTop + 43 * factor - parisLift, size: 7.8, bold: true });
  }
  return { height, mapTop, factor, swatches, labels, colors: values.map(scale.classify) };
}
