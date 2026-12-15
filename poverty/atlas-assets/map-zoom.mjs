export const parisZoomColor = "#007888";
export const parisZoomStroke = {
  mainland: { width: 0.85, halo: 1.8 },
  inset: { width: 0.7, halo: 1.6 },
  connector: { width: 0.37, halo: 0.92, dash: [1.75, 1.4] },
};

export function strokeParisZoom(ctx, path, { width, halo, dash }, unitsPerPoint) {
  ctx.save();
  if (dash) ctx.setLineDash(dash.map((length) => length * unitsPerPoint));
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = halo * unitsPerPoint;
  ctx.stroke(path);
  ctx.strokeStyle = parisZoomColor;
  ctx.lineWidth = width * unitsPerPoint;
  ctx.stroke(path);
  ctx.restore();
}
