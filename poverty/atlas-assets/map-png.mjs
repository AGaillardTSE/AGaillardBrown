import { normalizeMapText } from "./map-font.mjs?v=20261214-15";
import { departmentBorder, ink, mapExportLayout, pageWidth, perimeterWidth, sideMargin } from "./map-export-layout.mjs?v=20261215-51";
import { parisZoomStroke, strokeParisZoom } from "./map-zoom.mjs?v=20261215-40";

const pixelsPerPoint = 6;
const fontFamily = "Atlas Pagella";

let loadedFonts;
function loadFonts() {
  loadedFonts ??= Promise.all([["regular", "400"], ["bold", "700"]].map(([style, weight]) => {
    const url = new URL(`./fonts/texgyrepagella-${style}.otf`, import.meta.url);
    return new FontFace(fontFamily, `url("${url.href}")`, { weight }).load();
  })).then((fonts) => {
    for (const font of fonts) document.fonts.add(font);
  }).catch((error) => {
    loadedFonts = undefined;
    throw error;
  });
  return loadedFonts;
}

export async function createMapPng(input) {
  const { areas, departmentOutlines = [], cartogramYear, centers } = input;
  const { height, frames, colors, swatches, labels, zoomLocator, kernel } = mapExportLayout(input);
  await loadFonts();

  const canvas = document.createElement("canvas");
  canvas.width = pageWidth * pixelsPerPoint;
  canvas.height = Math.ceil(height * pixelsPerPoint);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("The browser could not create the PNG drawing surface.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(pixelsPerPoint, pixelsPerPoint);
  ctx.translate(sideMargin, 0);

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const cartogram = Number.isInteger(cartogramYear);
  for (const { key, left, top, factor, outline } of frames) {
    ctx.save();
    ctx.translate(left, top);
    ctx.scale(factor, factor);
    ctx.lineWidth = 0.65;
    for (const [i, area] of areas.entries()) {
      if (!area[key]) continue;
      const path = new Path2D(area[key]);
      ctx.fillStyle = ctx.strokeStyle = colors[i];
      ctx.fill(path, "evenodd");
      if (!cartogram) ctx.stroke(path);
    }
    if (departmentOutlines.length) {
      const departmentPaths = new Path2D();
      for (const area of departmentOutlines) {
        if (area[key]) departmentPaths.addPath(new Path2D(area[key]));
      }
      ctx.save();
      ctx.globalAlpha = departmentBorder.opacity;
      ctx.strokeStyle = departmentBorder.color;
      ctx.lineWidth = departmentBorder.width / factor;
      ctx.stroke(departmentPaths);
      ctx.restore();
    }
    if (outline) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = perimeterWidth / factor;
      ctx.stroke(new Path2D(outline));
    }
    ctx.restore();
  }
  if (zoomLocator) {
    const { left, top, factor } = frames[0];
    const { path, mainX, mainY, insetX, insetY } = zoomLocator;
    const connector = new Path2D();
    connector.moveTo(mainX, mainY);
    connector.lineTo(insetX, insetY);
    ctx.save();
    ctx.translate(left, top);
    ctx.scale(factor, factor);
    strokeParisZoom(ctx, connector, parisZoomStroke.connector, 1 / factor);
    strokeParisZoom(ctx, new Path2D(path), parisZoomStroke.mainland, 1 / factor);
    ctx.restore();
    const inset = frames.find(({ key }) => key === "paris");
    if (inset?.outline) {
      ctx.save();
      ctx.translate(inset.left, inset.top);
      ctx.scale(inset.factor, inset.factor);
      strokeParisZoom(ctx, new Path2D(inset.outline), parisZoomStroke.inset, 1 / inset.factor);
      ctx.restore();
    }
  }

  if (centers && !cartogram) {
    for (const { key, left, top, factor } of frames) {
      const points = key === "d" ? centers.main : centers.inset;
      const radius = key === "d" ? 1.85 : 1.55;
      ctx.save();
      ctx.translate(left, top);
      ctx.scale(factor, factor);
      ctx.fillStyle = "#102b42";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 0.65;
      for (const [x, y] of points) {
        ctx.beginPath();
        ctx.arc(x, y, radius + ctx.lineWidth / 2, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  if (kernel) {
    const { x, y, radius, bandwidthRadius, grays } = kernel;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    for (const [index, gray] of grays.entries()) {
      gradient.addColorStop(index / (grays.length - 1), `rgb(${gray},${gray},${gray})`);
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, bandwidthRadius, 0, 2 * Math.PI);
    ctx.setLineDash([1.35, 1.1]);
    ctx.strokeStyle = "#f7f7f7";
    ctx.lineWidth = 0.35;
    ctx.stroke();
    ctx.restore();
  }
  for (const { x, y, width, height: barHeight, color } of swatches) {
    const left = Math.round(x * pixelsPerPoint) / pixelsPerPoint;
    const right = Math.round((x + width) * pixelsPerPoint) / pixelsPerPoint;
    ctx.fillStyle = color;
    ctx.fillRect(left, y, right - left, barHeight);
  }
  ctx.fillStyle = ink;
  ctx.textBaseline = "alphabetic";
  ctx.fontKerning = "none";
  for (const { value, x, y, size, bold = false, align = "center", angle = 0 } of labels) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-angle);
    ctx.font = `${bold ? 700 : 400} ${size}px "${fontFamily}"`;
    ctx.textAlign = align;
    ctx.fillText(normalizeMapText(value), 0, 0);
    ctx.restore();
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The browser could not encode the PNG."));
    }, "image/png");
  });
}
