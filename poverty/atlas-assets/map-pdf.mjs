const pageWidth = 224;
const margin = 5;
const ink = "#172b3c";
const encoder = new TextEncoder();
const number = (value) => String(Number(value.toFixed(4)));
const winAnsi = { "€": 128, "’": 146, "“": 147, "”": 148, "–": 150, "—": 151, "‰": 137, "œ": 156, "Œ": 140 };

function pdfText(value) {
  const text = value.replace(/\s/gu, " ").replaceAll("−", "-");
  return Array.from(text, (character) => {
    const code = character.charCodeAt(0);
    return (winAnsi[character] ?? (code <= 255 ? code : 63)).toString(16).padStart(2, "0");
  }).join("");
}

function textWidth(value, size, bold) {
  // Helvetica has tabular digits. The remaining factors estimate widths for wrapping.
  const widths = Array.from(value.normalize("NFD").replace(/\p{Mark}/gu, ""), (letter) => {
    if (/\s|[.,:;!ilI'’]/u.test(letter)) return .278;
    if (/[0-9]/u.test(letter)) return .556;
    if (/[MWmw@%œŒ]/u.test(letter)) return .89;
    if (/[A-Z]/u.test(letter)) return .72;
    if (/[-−()]/u.test(letter)) return .333;
    return bold ? .59 : .55;
  });
  return size * widths.reduce((sum, width) => sum + width, 0);
}

function rgb(hex) {
  return [1, 3, 5].map((position) => number(parseInt(hex.slice(position, position + 2), 16) / 255)).join(" ");
}

// The atlas builder emits closed polygon rings as M x y x y ... Z.
function polygon(path) {
  return Array.from(path.matchAll(/M([^Z]+)Z/g), ([, ring]) => {
    const points = ring.trim().split(/\s+/u);
    const commands = [`${points[0]} ${points[1]} m`];
    for (let i = 2; i < points.length; i += 2) commands.push(`${points[i]} ${points[i + 1]} l`);
    return `${commands.join("\n")}\nh`;
  }).join("\n");
}

function circle(x, y, r) {
  const k = r * .5522847498;
  const point = (a, b) => `${number(x + a)} ${number(y + b)}`;
  return `${point(r, 0)} m\n${point(r, k)} ${point(k, r)} ${point(0, r)} c\n` +
    `${point(-k, r)} ${point(-r, k)} ${point(-r, 0)} c\n` +
    `${point(-r, -k)} ${point(-k, -r)} ${point(0, -r)} c\n` +
    `${point(k, -r)} ${point(r, -k)} ${point(r, 0)} c\nh`;
}

async function makePdf(height, commands) {
  const raw = encoder.encode(commands.join("\n"));
  const compressed = typeof CompressionStream === "function";
  const stream = compressed
    ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer())
    : raw;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${number(height)}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    `<< /Length ${stream.length}${compressed ? " /Filter /FlateDecode" : ""} >>\nstream\n`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  const chunks = [];
  const offsets = [];
  let size = 0;
  function append(value) {
    const bytes = typeof value === "string" ? encoder.encode(value) : value;
    chunks.push(bytes);
    size += bytes.length;
  }
  append("%PDF-1.4\n");
  append(new Uint8Array([37, 226, 227, 207, 211, 10]));
  for (const [index, object] of objects.entries()) {
    offsets.push(size);
    append(`${index + 1} 0 obj\n${object}`);
    if (index === 3) {
      append(stream);
      append("\nendstream");
    }
    append("\nendobj\n");
  }
  const xref = size;
  append(`xref\n0 7\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}` +
    `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const pdf = new Uint8Array(size);
  let position = 0;
  for (const chunk of chunks) {
    pdf.set(chunk, position);
    position += chunk.length;
  }
  return pdf;
}

export async function createMapPdf({ areas, outlines, values, scale, map, title, subtitle, bandwidth, language }) {
  if (areas.length !== values.length) throw new RangeError("PDF map values do not match the map geometry.");
  const french = language === "fr";
  const decoration = [];
  // Store text and legend coordinates from the top edge while laying out the page.
  function text(value, x, y, size, { bold = false, centered = true, halo = false } = {}) {
    const left = centered ? x - textWidth(value, size, bold) / 2 : x;
    decoration.push((height) => {
      const drawText = `/F${bold ? 2 : 1} ${size} Tf ${number(left)} ${number(height - y)} Td <${pdfText(value)}> Tj`;
      const outline = halo ? `q 1 G 0.75 w BT 1 Tr ${drawText} ET Q\n` : "";
      return `${outline}${rgb(ink)} rg BT ${drawText} ET`;
    });
  }
  function rectangle(x, y, width, height, color) {
    decoration.push((pageHeight) => `${rgb(color)} rg ${number(x)} ${number(pageHeight - y - height)} ${number(width)} ${height} re f`);
  }

  let y = 13;
  const detail = [subtitle, bandwidth > 0 ? `Kernel ${bandwidth} km` : ""].filter(Boolean).join(" · ");
  for (const [value, size, bold] of [[title, 10.5, true], [detail, 8.3, false]]) {
    if (!value) continue;
    let line = "";
    for (const word of value.split(/\s+/u)) {
      const combined = [line, word].filter(Boolean).join(" ");
      if (line && textWidth(combined, size, bold) > pageWidth - 2 * margin) {
        text(line, pageWidth / 2, y, size, { bold });
        y += size + 2;
        line = word;
      } else line = combined;
    }
    text(line, pageWidth / 2, y, size, { bold });
    y += size + 2;
  }

  if (scale.colors.length) {
    const size = 8;
    const widths = scale.labels.map((label) => textWidth(label, size, false));
    const left = margin + widths[0] / 2;
    const right = pageWidth - margin - widths[widths.length - 1] / 2;
    const binWidth = (right - left) / scale.colors.length;
    const barTop = y - 3;
    const barHeight = 5;
    const rowEnds = [];
    for (const [i, color] of scale.colors.entries()) rectangle(left + i * binWidth, barTop, binWidth, barHeight, color);
    for (const [i, label] of scale.labels.entries()) {
      const x = left + i * binWidth;
      let row = rowEnds.findIndex((end) => end + 3 <= x - widths[i] / 2);
      if (row < 0) row = rowEnds.length;
      rowEnds[row] = x + widths[i] / 2;
      const tickHeight = 2 + 2 * row;
      const barBottom = barTop + barHeight;
      decoration.push((height) => `${rgb(ink)} RG 0.35 w ${number(x)} ${number(height - barBottom)} m ${number(x)} ${number(height - barBottom - tickHeight)} l S`);
      text(label, x, barBottom + 10 + 9 * row, size);
    }
    y = barTop + barHeight + 9 * rowEnds.length + 5;
  }
  if (values.some((value) => !Number.isFinite(value))) {
    const label = french ? "Données manquantes" : "Missing data";
    const x = (pageWidth - textWidth(label, 8, false) - 12) / 2;
    rectangle(x, y - 2, 8, 6, scale.missingColor);
    text(label, x + 12, y + 4, 8, { centered: false });
    y += 9;
  }

  const factor = (pageWidth - 2 * margin) / map.width;
  const mapTop = Math.max(83, y);
  const height = mapTop + map.height * factor + margin;
  const commands = [`1 g 0 0 ${pageWidth} ${number(height)} re f`,
    `q ${number(factor)} 0 0 ${number(-factor)} ${margin} ${number(height - mapTop)} cm`, "1 J 1 j 0.65 w"];
  const colors = values.map((value) => rgb(scale.classify(value)));
  for (const key of ["d", "paris"]) {
    for (const [i, area] of areas.entries()) {
      if (area[key]) commands.push(`${colors[i]} rg ${colors[i]} RG`, polygon(area[key]), "B*");
    }
  }
  commands.push(`${rgb("#64717b")} RG ${number(.43 / factor)} w`);
  for (const key of ["d", "paris"]) {
    for (const area of outlines) {
      if (area[key]) commands.push(polygon(area[key]), "S");
    }
  }
  if (areas.some((area) => area.paris)) text("Paris", margin + 574 * factor, mapTop + 43 * factor, 7.8, { bold: true });
  if (bandwidth > 0) {
    const { x, y: centerY } = map.kernelCenter;
    const extent = 60;
    const radius = extent * 1000 / map.metersPerUnit;
    for (let km = extent; km > 0; km -= 3) {
      const gray = number(1 - .85 * Math.exp(-.5 * ((km - 1.5) / bandwidth) ** 2));
      commands.push(`${gray} g`, circle(x, centerY, km * 1000 / map.metersPerUnit), "f");
    }
    commands.push("0.6 G 1.1 w", circle(x, centerY, radius), "S",
      "[3.8 3.1] 0 d 0.99 G", circle(x, centerY, bandwidth * 1000 / map.metersPerUnit), "S");
    const centerX = margin + x * factor;
    text("Kernel", centerX, mapTop + (centerY - radius - 10) * factor, 7.8, { bold: true });
    text(`${bandwidth} km`, centerX, mapTop + (centerY - radius * .4) * factor + 2, 6.1, { halo: true });
    text(`${extent} km`, centerX, mapTop + (centerY + radius + 20) * factor, 7.4);
  }
  commands.push("Q", ...decoration.map((draw) => draw(height)));
  return makePdf(height, commands);
}
