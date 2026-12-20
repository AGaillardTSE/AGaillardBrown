const ranking = [0, .08, .17, .26, .35, .44, .53, .62, .71, .80, .89, .96, 1];
const missingColor = "#cbd1dc";
const levels = ["#f7e6d7", "#f3b58d", "#ed756f", "#b63a70", "#3a1748"];
const declines = ["#285a9f", "#4f7fba", "#8ab3dc", "#c6d9ed", "#e8f0f7"];
const increases = ["#fde8e0", "#f7c2ad", "#ef8b7b", "#d95270", "#bd2357"];
const orderedYears = (record) => Object.keys(record).map(Number).sort((a, b) => a - b);

function closestCut(cumulative, from, to, target) {
  let best = from;
  for (let candidate = from + 1; candidate <= to; candidate += 1) {
    if (Math.abs(cumulative[candidate] - target) < Math.abs(cumulative[best] - target)) best = candidate;
  }
  return best;
}

function binsBetween(values, bins, spacing) {
  const frequencies = new Map();
  for (const value of values) frequencies.set(value, (frequencies.get(value) ?? 0) + 1);
  const unique = [...frequencies.keys()].sort((a, b) => a - b);
  const cuts = Math.min(bins - 1, unique.length - 1);
  if (cuts < 1) return [];
  let running = 0;
  const cumulative = unique.map((value) => (running += frequencies.get(value)) / values.length);
  if (spacing === "quantiles" || spacing === "upper-tail") {
    const tail = spacing === "upper-tail" ? [.9, .95, .975, .99] : [];
    const body = bins - 1 - tail.length;
    const targets = [...Array.from({ length: body }, (_, index) =>
      (index + 1) * (tail[0] ?? 1) / (body + 1)), ...tail];
    // Use gaps between observed values so ties stay together and classes have observations.
    const indices = new Set(targets.map((target) => closestCut(cumulative, 0, unique.length - 2, target)));
    return [...indices].map((index) => {
      const midpoint = unique[index] / 2 + unique[index + 1] / 2;
      return midpoint < unique[index + 1] ? midpoint : unique[index];
    });
  }
  const breaks = [];
  let previous = -1;
  for (let cut = 1; cut <= cuts; cut += 1) {
    const pos = cut * (ranking.length - 1) / (cuts + 1);
    const lo = Math.floor(pos);
    const target = ranking[lo] + (pos - lo) * (ranking[lo + 1] - ranking[lo]);
    const best = closestCut(cumulative, previous + 1, unique.length - 2 - (cuts - cut), target);
    breaks.push(unique[best] + (unique[best + 1] - unique[best]) / 2);
    previous = best;
  }
  return breaks;
}

function ramp(palette, count) {
  return Array.from({ length: count }, (_, index) => {
    const pos = (count === 1 ? .5 : index / (count - 1)) * (palette.length - 1);
    const lo = Math.floor(pos);
    const start = palette[lo];
    const end = palette[Math.min(lo + 1, palette.length - 1)];
    const rgb = [1, 3, 5].map((offset) => {
      const a = parseInt(start.slice(offset, offset + 2), 16);
      const b = parseInt(end.slice(offset, offset + 2), 16);
      return Math.round(a + (pos - lo) * (b - a)).toString(16).padStart(2, "0");
    });
    return `#${rgb.join("")}`;
  });
}

export function annualLegend(values, change, palette = levels, language, spacing = "original") {
  const observed = values.filter(Number.isFinite);
  const digits = (numbers) => {
    for (let precision = 3; precision <= 16; precision += 1) {
      const formatter = new Intl.NumberFormat(language, { maximumSignificantDigits: precision });
      const labels = numbers.map((number) => formatter.format(number));
      if (new Set(labels).size === numbers.length) return labels;
    }
    return numbers.map(String);
  };
  const count = observed.length;
  if (!count) return { breaks: [], colors: [], labels: [], count, missingColor };
  const min = change ? Math.min(...observed) : Math.min(0, ...observed);
  const max = Math.max(...observed);
  if (min === max) {
    const label = new Intl.NumberFormat(language, { maximumSignificantDigits: 4 }).format(min);
    return { breaks: [], colors: [palette[Math.floor(palette.length / 2)]],
      labels: [label, label], min, max, count, missingColor };
  }
  let breaks;
  let colors;
  const negative = observed.filter((value) => value < 0);
  const positive = observed.filter((value) => value >= 0);
  if (change && negative.length && positive.length) {
    // A midpoint between the last negative and first nonnegative separates the colors at zero.
    const signBoundary = (Math.max(...negative) + Math.min(...positive)) / 2;
    if (spacing === "quantiles" || spacing === "upper-tail") {
      breaks = [...new Set([...binsBetween(observed, 11, spacing), signBoundary])].sort((a, b) => a - b);
    } else {
      const leftCount = Math.min(8, Math.max(4, Math.round(12 * negative.length / count)));
      breaks = [...binsBetween(negative, leftCount), signBoundary, ...binsBetween(positive, 12 - leftCount)];
    }
    const negativeBins = breaks.indexOf(signBoundary) + 1;
    colors = [...ramp(declines, negativeBins), ...ramp(increases, breaks.length + 1 - negativeBins)];
  } else {
    breaks = binsBetween(observed, 12, spacing);
    colors = ramp(change ? (negative.length ? declines : increases) : palette, breaks.length + 1);
  }
  return { breaks, colors, labels: digits([min, ...breaks, max]), min, max, count, missingColor };
}

function comparisonValues(entry) {
  return entry.comparisonValues ?? entry.values;
}

function changeValue(before, after, method) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return null;
  if (method === "difference") return after - before;
  if (method === "percent" && before > 0) return 100 * (after / before - 1);
  if (method === "log" && before > 0 && after > 0) return 100 * (Math.log(after) - Math.log(before));
  return null;
}

const referenceYears = { change2020: 2020, change2018: 2018 };

function referencePeriod(mode, from, to) {
  if (to !== 2023) return null;
  return mode === "level" ? "level2023" :
    Object.keys(referenceYears).find((period) => referenceYears[period] === from);
}

export function createSeriesCatalog(data, legends, ...parts) {
  const reference = data.series;
  const variables = new Map(data.variables.map((variable) => [variable.id, variable]));
  const ids = data.areas.map(({ id }) => id);
  const annual = {};
  for (const part of parts) {
    if (part.areas.length !== ids.length || part.areas.some((id, i) => id !== ids[i])) {
      throw new Error("Les séries annuelles ne correspondent pas au fond de carte.");
    }
    for (const [variable, bands] of Object.entries(part.series)) {
      if (!variables.has(variable) || annual[variable]) throw new Error(`Indicateur en double ou inconnu : ${variable}`);
      annual[variable] = bands;
      for (const band of Object.values(bands)) {
        if (!["percent", "difference", "log"].includes(band.change)) throw new Error(`Évolution inconnue : ${variable}`);
        for (const entry of Object.values(band.years)) {
          for (const values of [entry.values, comparisonValues(entry)]) {
            if (values.length !== ids.length || values.some((value) => value !== null && !Number.isFinite(value))) {
              throw new Error(`Série annuelle invalide : ${variable}`);
            }
          }
          if (entry.coverage && (entry.coverage.length !== ids.length || entry.coverage.some((value) =>
            value !== null && (!Number.isFinite(value) || value < 0 || value > 100)))) {
            throw new Error(`Couverture annuelle invalide : ${variable}`);
          }
          if (entry.rateMethods && (entry.rateMethods.length !== ids.length ||
            entry.rateMethods.some((method) => method !== null && typeof method !== "string"))) {
            throw new Error(`Méthode annuelle invalide : ${variable}`);
          }
        }
      }
    }
  }

  function bandwidths(id) {
    const widths = Object.keys(annual[id] ?? {}).map(Number);
    const original = reference.level2023?.[id];
    if (original) widths.push(original.kernel ? 20 : 0);
    return [...new Set(widths)].sort((a, b) => a - b);
  }

  function published(id, bandwidth, period) {
    const entry = reference[period]?.[id];
    const legend = legends[period]?.[id];
    if (!entry || !legend?.count) return null;
    const actual = entry.kernel ? 20 : 0;
    if (actual !== bandwidth) return null;
    return { ...entry, bandwidth, legend, published: true };
  }

  function levelYears(id, bandwidth) {
    const years = annual[id]?.[bandwidth]?.years ?? {};
    const available = orderedYears(years).filter((year) => years[year].values.some(Number.isFinite));
    if (published(id, bandwidth, "level2023") && !available.includes(2023)) available.push(2023);
    return available.sort((a, b) => a - b);
  }

  function yearPairs(id, bandwidth) {
    const band = annual[id]?.[bandwidth];
    const years = band ? orderedYears(band.years) : [];
    const pairs = new Map();
    for (const from of years) {
      for (const to of years) {
        if (to <= from) continue;
        const start = band.years[from];
        const end = band.years[to];
        if ((start.group ?? "") !== (end.group ?? "")) continue;
        const a = comparisonValues(start);
        const b = comparisonValues(end);
        if (!a.some((value, i) => Number.isFinite(changeValue(value, b[i], band.change)))) continue;
        if (!pairs.has(from)) pairs.set(from, []);
        pairs.get(from).push(to);
      }
    }
    for (const [period, from] of Object.entries(referenceYears)) {
      if (!published(id, bandwidth, period)) continue;
      const ends = pairs.get(from) ?? [];
      if (!ends.includes(2023)) ends.push(2023);
      pairs.set(from, ends.sort((a, b) => a - b));
    }
    return pairs;
  }

  function get(id, bandwidth, mode, from, to) {
    const band = annual[id]?.[bandwidth];
    const end = band?.years[to];
    const original = reference.level2023?.[id] ?? variables.get(id);
    const baseUnit = end?.unit ?? original.baseUnit;
    const baseUnitEn = end?.unitEn ?? (baseUnit === original.baseUnit ? original.baseUnitEn : undefined);
    if (mode === "level") {
      const saved = to === 2023 ? published(id, bandwidth, "level2023") : null;
      if (saved) return { ...saved, source: end?.source ?? saved.source };
      return { values: end.values, unit: baseUnit, baseUnit, unitEn: baseUnitEn, bandwidth, source: end.source,
        ...(end.coverage && { coverage: { [to]: end.coverage } }),
        ...(end.rateMethods && { rateMethods: { [to]: end.rateMethods } }) };
    }
    const period = referencePeriod(mode, from, to);
    const saved = period ? published(id, bandwidth, period) : null;
    if (saved) return saved;
    const start = band.years[from];
    const before = comparisonValues(start);
    const after = comparisonValues(end);
    const values = before.map((value, index) => changeValue(value, after[index], band.change));
    const unit = band.change === "percent" ? "%" : band.change === "log" ? "points logarithmiques" :
      baseUnit.startsWith("%") ? "points de pourcentage" : baseUnit;
    return {
      values, unit, unitEn: unit === baseUnit ? baseUnitEn : undefined,
      baseUnit: band.comparisonUnit ?? baseUnit,
      baseUnitEn: band.comparisonUnit ? band.comparisonUnitEn : baseUnitEn,
      bandwidth, source: band.changeSource ?? end.source,
      ...(start.coverage && end.coverage && { coverage: { [from]: start.coverage, [to]: end.coverage } }),
      ...(start.rateMethods && end.rateMethods && { rateMethods: { [from]: start.rateMethods, [to]: end.rateMethods } }),
    };
  }

  // Build one legend from the same series used for the maps, including the
  // published reference periods. The two selected years never define its range.
  const fixedLegends = new Map();
  function fixedLegend(id, bandwidth, mode, to, language, spacing) {
    const band = annual[id][bandwidth];
    const change = mode === "change";
    const group = (year) => band.years[year].group ?? "";
    const unit = (year) => change ? band.comparisonUnit ?? band.change :
      band.years[year].unit ?? variables.get(id).baseUnit;
    const compatible = (year) => group(year) === group(to) && unit(year) === unit(to);
    const key = JSON.stringify([id, bandwidth, mode, group(to), unit(to), language, spacing]);
    if (fixedLegends.has(key)) return fixedLegends.get(key);

    const values = [];
    if (change) {
      for (const [from, ends] of yearPairs(id, bandwidth)) {
        for (const end of ends) {
          if (compatible(end)) values.push(...get(id, bandwidth, mode, from, end).values);
        }
      }
    } else {
      for (const year of levelYears(id, bandwidth)) {
        if (compatible(year)) values.push(...get(id, bandwidth, mode, null, year).values);
      }
    }
    const legend = annualLegend(values, change, legends.level2023[id]?.colors, language, spacing);
    if (!legend.count) throw new Error(`Échelle fixe indisponible pour ${id}`);
    fixedLegends.set(key, legend);
    return legend;
  }

  return { bandwidths, levelYears, yearPairs, get, fixedLegend };
}

export function createLazySeriesCatalog(data, legends, index, loadPart) {
  const startup = createSeriesCatalog(data, legends);
  const loads = new Map();

  function loadCatalog(id) {
    if (!loads.has(id)) {
      const load = Promise.resolve().then(() => loadPart(id)).then((part) => {
        if (Object.keys(part.series).length !== 1 || !part.series[id] ||
          data.periods.some(({ id: periodId }) =>
            data.series[periodId]?.[id] &&
              part.reference?.[periodId]?.[id]?.values?.length !== data.areas.length)) {
          throw new Error(`Carte incomplète : ${id}`);
        }
        return createSeriesCatalog({ ...data, series: part.reference ?? {} }, legends, part);
      }).catch((error) => {
        loads.delete(id);
        throw error;
      });
      loads.set(id, load);
    }
    return loads.get(id);
  }

  async function get(id, bandwidth, mode, from, to) {
    const period = referencePeriod(mode, from, to);
    const saved = data.series[period]?.[id];
    if (saved?.values && (saved.kernel ? 20 : 0) === bandwidth && legends[period][id].count) {
      const entry = startup.get(id, bandwidth, mode, from, to);
      const source = mode === "level" ? index[id][bandwidth].level2023Source : undefined;
      return { ...entry, source: source ?? entry.source };
    }
    const catalog = await loadCatalog(id);
    return catalog.get(id, bandwidth, mode, from, to);
  }

  return {
    bandwidths: (id) => Object.keys(index[id]).map(Number).sort((a, b) => a - b),
    levelYears: (id, bandwidth) => index[id][bandwidth].levels,
    yearPairs: (id, bandwidth) => new Map(index[id][bandwidth].changes),
    fixedLegend: async (id, ...args) => (await loadCatalog(id)).fixedLegend(id, ...args),
    get,
  };
}
