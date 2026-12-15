import { normalizeMapText } from "./map-font.mjs?v=20261214-15";
import { departmentBorder, ink, mapExportLayout, pageWidth, perimeterWidth, sideMargin, zoomStroke } from "./map-export-layout.mjs?v=20261215-39";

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
  const { areas, departmentOutlines = [] } = input;
  const { height, frames, colors, swatches, labels, zoomLocator } = mapExportLayout(input);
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
      ctx.stroke(path);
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
    const locator = new Path2D(path);
    locator.moveTo(mainX, mainY);
    locator.lineTo(insetX, insetY);
    ctx.save();
    ctx.translate(left, top);
    ctx.scale(factor, factor);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = zoomStroke.haloWidth / factor;
    ctx.stroke(locator);
    ctx.strokeStyle = ink;
    ctx.lineWidth = zoomStroke.width / factor;
    ctx.stroke(locator);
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
