// WinAnsi metrics from the original TeX Gyre Pagella Type 1 fonts.
// See fonts/pagella-license.txt for the fonts and their source.
const faces = [
  {
    file: "qplr.pfb",
    name: "TeXGyrePagella-Regular",
    bbox: [-851, -419, 1512, 1212],
    ascent: 726,
    descent: -283,
    capHeight: 692,
    stemV: 78,
    widths: [
      250, 278, 371, 500, 500, 840, 778, 208, 456, 456, 390, 760, 250, 333, 250, 486,
      500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 250, 250, 767, 760, 767, 444,
      747, 778, 611, 709, 774, 611, 556, 763, 832, 337, 333, 726, 611, 946, 831, 786,
      604, 786, 668, 525, 613, 778, 722, 1000, 667, 667, 667, 428, 486, 428, 606, 500,
      333, 500, 553, 444, 611, 479, 333, 556, 582, 287, 234, 556, 291, 883, 582, 546,
      601, 560, 395, 424, 326, 603, 565, 834, 516, 556, 500, 441, 208, 441, 606, 560,
      500, 560, 278, 500, 500, 860, 500, 500, 333, 1000, 525, 331, 998, 560, 667, 560,
      560, 278, 278, 500, 500, 560, 500, 1000, 333, 979, 424, 331, 827, 560, 500, 667,
      250, 278, 500, 500, 500, 500, 606, 500, 333, 747, 333, 500, 790, 333, 747, 333,
      400, 760, 300, 300, 333, 626, 628, 280, 333, 300, 333, 500, 750, 750, 750, 444,
      778, 778, 778, 778, 778, 778, 944, 709, 611, 611, 611, 611, 337, 337, 337, 337,
      774, 831, 786, 786, 786, 786, 786, 627, 833, 778, 778, 778, 778, 667, 604, 556,
      500, 500, 500, 500, 500, 500, 758, 444, 479, 479, 479, 479, 287, 287, 287, 287,
      546, 582, 546, 546, 546, 546, 546, 760, 556, 603, 603, 603, 603, 556, 601, 556,
    ],
  },
  {
    file: "qplb.pfb",
    name: "TeXGyrePagella-Bold",
    bbox: [-840, -398, 1656, 1212],
    ascent: 726,
    descent: -271,
    capHeight: 681,
    stemV: 125,
    widths: [
      250, 278, 402, 500, 500, 889, 833, 227, 490, 490, 421, 760, 250, 333, 250, 511,
      500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 250, 250, 769, 760, 769, 444,
      747, 778, 667, 722, 833, 611, 556, 833, 833, 389, 389, 778, 611, 1000, 833, 833,
      611, 833, 722, 611, 667, 778, 778, 1000, 667, 667, 667, 457, 511, 457, 606, 500,
      333, 500, 611, 444, 611, 500, 389, 556, 611, 333, 333, 611, 333, 889, 611, 556,
      611, 611, 389, 444, 333, 611, 556, 833, 500, 556, 500, 472, 232, 472, 606, 600,
      500, 600, 333, 500, 500, 860, 500, 500, 333, 1000, 611, 389, 1000, 600, 667, 600,
      600, 278, 278, 500, 500, 600, 500, 1000, 333, 998, 444, 389, 833, 600, 500, 667,
      250, 278, 500, 500, 500, 500, 606, 500, 333, 747, 438, 500, 805, 333, 747, 333,
      400, 760, 300, 300, 333, 608, 641, 320, 333, 300, 488, 500, 750, 750, 750, 444,
      778, 778, 778, 778, 778, 778, 1000, 722, 611, 611, 611, 611, 389, 389, 389, 389,
      833, 833, 833, 833, 833, 833, 833, 648, 833, 778, 778, 778, 778, 667, 611, 611,
      500, 500, 500, 500, 500, 500, 778, 444, 500, 500, 500, 500, 333, 333, 333, 333,
      556, 611, 556, 556, 556, 556, 556, 760, 556, 611, 611, 611, 611, 556, 611, 556,
    ],
  },
];

const winAnsi = { "€": 128, "’": 146, "“": 147, "”": 148, "–": 150, "—": 151, "‰": 137, "œ": 156, "Œ": 140 };

export function normalizeMapText(value) {
  return value.replace(/\s/gu, " ").replaceAll("−", "-");
}

export function mapTextCodes(value) {
  return Array.from(normalizeMapText(value), (character) => {
    const code = character.charCodeAt(0);
    return winAnsi[character] ?? (code >= 32 && code <= 255 ? code : 63);
  });
}

export function mapTextWidth(value, size, bold) {
  const { widths } = faces[bold ? 1 : 0];
  return size * mapTextCodes(value).reduce((sum, code) => sum + widths[code - 32], 0) / 1000;
}

async function loadFace({ file, ...face }) {
  const response = await fetch(new URL(`./fonts/${file}`, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${face.name} (${response.status}).`);
  const pfb = await response.arrayBuffer();
  const records = new DataView(pfb);
  const chunks = [];
  let offset = 0;
  // A PFB has three records: cleartext, encrypted font data, and a cleartext trailer.
  for (const type of [1, 2, 1]) {
    if (records.getUint8(offset) !== 0x80 || records.getUint8(offset + 1) !== type) {
      throw new Error(`Invalid PFB record in ${face.name}.`);
    }
    const length = records.getUint32(offset + 2, true);
    chunks.push(new Uint8Array(pfb, offset + 6, length));
    offset += 6 + length;
  }
  if (offset + 2 !== pfb.byteLength || records.getUint16(offset) !== 0x8003) {
    throw new Error(`Invalid PFB trailer in ${face.name}.`);
  }
  const lengths = chunks.map((chunk) => chunk.byteLength);
  const bytes = new Uint8Array(pfb.byteLength - 20);
  offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ...face, bytes, lengths };
}

export function mapFonts() {
  return Promise.all(faces.map(loadFace));
}
