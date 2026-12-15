import { mapFonts, mapTextCodes, mapTextWidth } from "./map-font.mjs?v=20261214-15";
import { departmentBorder, ink, mapExportLayout, pageWidth, perimeterWidth, sideMargin, zoomStroke } from "./map-export-layout.mjs?v=20261215-39";

const encoder = new TextEncoder();
const number = (value) => String(Number(value.toFixed(4)));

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

async function makePdf(height, commands, fonts, drawDepartmentBorders) {
  const raw = encoder.encode(commands.join("\n"));
  const compressed = typeof CompressionStream === "function";
  const stream = compressed
    ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer())
    : raw;
  const borderState = drawDepartmentBorders ? ` /ExtGState << /DeptBorder ${5 + 3 * fonts.length} 0 R >>` : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${number(height)}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 8 0 R >>${borderState} >> >>`,
    { bytes: stream, attributes: compressed ? " /Filter /FlateDecode" : "" },
  ];
  for (const { name, widths, bbox, ascent, descent, capHeight, stemV, bytes, lengths } of fonts) {
    const descriptor = objects.length + 2;
    objects.push(
      `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [${widths.join(" ")}] /FontDescriptor ${descriptor} 0 R >>`,
      `<< /Type /FontDescriptor /FontName /${name} /Flags 34 /FontBBox [${bbox.join(" ")}] /Ascent ${ascent} /Descent ${descent} /CapHeight ${capHeight} /StemV ${stemV} /ItalicAngle 0 /FontFile ${descriptor + 1} 0 R >>`,
      { bytes, attributes: ` /Length1 ${lengths[0]} /Length2 ${lengths[1]} /Length3 ${lengths[2]}` },
    );
  }
  if (drawDepartmentBorders) objects.push(`<< /Type /ExtGState /CA ${departmentBorder.opacity} >>`);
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
    append(`${index + 1} 0 obj\n`);
    if (typeof object === "string") {
      append(object);
    } else {
      append(`<< /Length ${object.bytes.length}${object.attributes} >>\nstream\n`);
      append(object.bytes);
      append("\nendstream");
    }
    append("\nendobj\n");
  }
  const xref = size;
  const objectCount = objects.length + 1;
  append(`xref\n0 ${objectCount}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}` +
    `trailer\n<< /Size ${objectCount} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const pdf = new Uint8Array(size);
  let position = 0;
  for (const chunk of chunks) {
    pdf.set(chunk, position);
    position += chunk.length;
  }
  return pdf;
}

export async function createMapPdf(input) {
  const { areas, departmentOutlines = [] } = input;
  const { height, frames, colors, swatches, labels, zoomLocator } = mapExportLayout(input);
  const fonts = await mapFonts();
  const commands = [`1 g 0 0 ${pageWidth} ${number(height)} re f`, `q 1 0 0 1 ${sideMargin} 0 cm`];
  const pdfColors = colors.map(rgb);
  for (const { key, left, top, factor, outline } of frames) {
    commands.push(`q ${number(factor)} 0 0 ${number(-factor)} ${number(left)} ${number(height - top)} cm`,
      "1 J 1 j 0.65 w");
    for (const [i, area] of areas.entries()) {
      if (area[key]) commands.push(`${pdfColors[i]} rg ${pdfColors[i]} RG`, polygon(area[key]), "B*");
    }
    if (departmentOutlines.length) {
      commands.push(`q /DeptBorder gs ${rgb(departmentBorder.color)} RG ${number(departmentBorder.width / factor)} w`);
      for (const area of departmentOutlines) {
        if (area[key]) commands.push(polygon(area[key]));
      }
      commands.push("S Q");
    }
    if (outline) {
      commands.push(`${rgb(ink)} RG ${number(perimeterWidth / factor)} w`, polygon(outline), "S");
    }
    commands.push("Q");
  }
  if (zoomLocator) {
    const { left, top, factor } = frames[0];
    const { path, mainX, mainY, insetX, insetY } = zoomLocator;
    const locator = `${polygon(path)}\n${number(mainX)} ${number(mainY)} m ${number(insetX)} ${number(insetY)} l`;
    commands.push(`q ${number(factor)} 0 0 ${number(-factor)} ${number(left)} ${number(height - top)} cm`,
      `1 J 1 j 1 G ${number(zoomStroke.haloWidth / factor)} w`, locator, "S",
      `${rgb(ink)} RG ${number(zoomStroke.width / factor)} w`, locator, "S Q");
  }
  for (const { x, y, width, height: barHeight, color } of swatches) {
    commands.push(`${rgb(color)} rg ${number(x)} ${number(height - y - barHeight)} ${number(width)} ${barHeight} re f`);
  }
  for (const { value, x, y, size, bold = false, align = "center", angle = 0 } of labels) {
    const width = mapTextWidth(value, size, bold);
    const offset = align === "right" ? width : align === "center" ? width / 2 : 0;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const hex = mapTextCodes(value).map((code) => code.toString(16).padStart(2, "0")).join("");
    const matrix = [cos, sin, -sin, cos, x - offset * cos, height - y - offset * sin].map(number).join(" ");
    const drawText = `/F${bold ? 2 : 1} ${number(size)} Tf ${matrix} Tm <${hex}> Tj`;
    commands.push(`${rgb(ink)} rg BT ${drawText} ET`);
  }
  commands.push("Q");
  return makePdf(height, commands, fonts, departmentOutlines.length > 0);
}
