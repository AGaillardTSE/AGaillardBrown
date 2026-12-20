import { pairedObservations, logProblem, logPairs, fitLine, pdfScale } from "./statistiques.mjs";
import { indicatorNames, categoryNames, unitNames, sourceNames } from "./english-data.mjs?v=20261214-3";
import { interfaceText, departmentText } from "./interface.mjs?v=20261220-56";
import { annualLegend, createLazySeriesCatalog } from "./series.mjs?v=20261220-56";
import { parisZoomStroke, strokeParisZoom } from "./map-zoom.mjs?v=20261215-40";
import { kernelExtentKm, kernelOpacity } from "./map-kernel.mjs?v=20261215-47";

const element = (id) => document.getElementById(id);
const query = new URL(window.location.href).searchParams;
const departmentView = query.get("geo") === "department";
let language = query.get("lang") === "en" ? "en" : "fr";
let refreshLanguage;
const viewText = Object.fromEntries(Object.entries(interfaceText).map(([key, copy]) =>
  [key, departmentView ? { ...copy, ...departmentText[key] } : copy]));
const text = () => viewText[language];
const formats = Object.fromEntries(["fr", "en"].map((key) => [
  key,
  {
    number: new Intl.NumberFormat(key, { maximumFractionDigits: 2 }),
    detail: new Intl.NumberFormat(key, { maximumSignificantDigits: 6 }),
    legend: new Intl.NumberFormat(key, { maximumFractionDigits: 3 }),
    slope: new Intl.NumberFormat(key, { maximumSignificantDigits: 4, signDisplay: "exceptZero" }),
    rSquared: new Intl.NumberFormat(key, { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
  },
]));
const mapWidth = 640;
const mapHeight = 660;
const renderScale = 2;
const mapLabelFont = "600 14px system-ui, sans-serif";
const mapLabelColor = "#172b3c";
const indicatorGroups = {
  employment_sector: { label: "employmentSector", prefix: "sectorShare" },
  establishment_sector: { label: "establishmentSector", prefix: "establishmentShare" },
  jobseeker_age: { label: "jobseekerAge", prefix: "jobseekers" },
  caf_family: { label: "cafFamily", prefix: "cafFamily" },
  caf_age: { label: "cafAge", prefix: "cafAge" },
  caf_benefits: { label: "cafBenefits", prefix: "cafBenefits" },
};
const controls = ["a", "b"].map((key) => ({
  key,
  variable: element(`var-${key}`),
  detail: element(`detail-${key}`),
  period: element(`period-${key}`),
  start: element(`start-${key}`),
  year: element(`year-${key}`),
  bandwidth: element(`bandwidth-${key}`),
}));
const mapViews = ["a", "b", "overlay"].map((key) => ({
  canvas: element(`map-${key}`),
  focus: element(`focus-${key}`),
  wrapper: element(`map-${key}-wrap`),
}));
const scatter = element("scatter");
const opacity = element("opacity");
const hatchB = element("hatch-b");
const chartPanel = element("chart-panel");
const closeCorrelation = element("close-correlation");
const reopenCorrelation = element("show-correlation");
const departmentBordersToggle = element("department-borders-toggle");
const centersToggle = element("rdc-centers-toggle");
const fixedScaleToggle = element("fixed-scale-toggle");
const parisZoomToggle = element("paris-zoom-toggle");
const kernelToggle = element("map-kernel-toggle");
const cartogramToggle = element("map-cartogram-toggle");
const legendSpacing = element("legend-spacing");
const missingKey = element("map-export-missing-key");
const populationWeighting = element("population-weighting");
const logBoth = element("log-both");
const mapTooltip = element("map-tooltip");

function applyLanguage() {
  document.documentElement.lang = language;
  const copy = text();
  for (const node of document.querySelectorAll("[data-text]")) node.textContent = copy[node.dataset.text];
  for (const [dataKey, attribute] of [["aria", "aria-label"], ["title", "title"], ["placeholder", "placeholder"]]) {
    for (const node of document.querySelectorAll(`[data-${dataKey}]`)) node.setAttribute(attribute, copy[node.dataset[dataKey]]);
  }
  for (const button of document.querySelectorAll("[data-locale]")) {
    button.setAttribute("aria-pressed", String(button.dataset.locale === language));
  }
  showOpacity();
}

function showOpacity() {
  element("opacity-value").textContent = `${opacity.value}${language === "fr" ? " " : ""}%`;
}

async function readData(file) {
  const url = new URL(`./${file}`, import.meta.url);
  url.search = new URL(import.meta.url).search;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Impossible de charger ${file} (${response.status})`);
  return response.json();
}

function setMapPreference(key, value) {
  const url = new URL(window.location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  history.replaceState(null, "", url);
}

function cartogramExportAreas(circles) {
  const directions = Array.from({ length: 48 }, (_, index) => {
    const angle = 2 * Math.PI * index / 48;
    return [Math.cos(angle), Math.sin(angle)];
  });
  return circles.map(({ id, x, y, r }) => ({ id, d: `M${directions.map(([dx, dy]) =>
    `${(x + r * dx).toFixed(4)} ${(y + r * dy).toFixed(4)}`).join(" ")}Z` }));
}

async function start() {
  const [data, legends, basinPopulation, basinIndex, { d: franceOutline, paris: parisOutline, parisLocator }] = await Promise.all([
    departmentView ? "department-atlas.json" : "atlas-start.json", "legendes.json",
    departmentView ? null : "population.json",
    departmentView ? null : "series-index.json",
    "france-outline.json",
  ].map((file) => file ? readData(file) : null));
  const { areas, variables, periods, series, map } = data;
  const population = departmentView ? data.population : basinPopulation;
  const seriesIndex = departmentView ? data.index : basinIndex;
  const outlines = departmentView ? areas : map.departmentPaths;
  const defaults = departmentView ? ["poverty_rate_40", "poverty_rate_60"] : ["employment", "fuel"];
  if (!areas.length || variables.some(({ id, baseUnit }) => !seriesIndex[id] ||
    (!baseUnit && periods.some((period) => !series[period.id]?.[id] || !legends[period.id]?.[id]))) ||
    (!departmentView && defaults.some((id) => series.level2023[id].values?.length !== areas.length))) {
    throw new Error("Les cartes et les séries ne contiennent pas les mêmes territoires.");
  }
  if (map.width !== mapWidth || map.height !== mapHeight || !Number.isFinite(map.metersPerUnit) ||
      map.metersPerUnit <= 0 || outlines.length !== 96 ||
      ![franceOutline, parisOutline, parisLocator?.path].every((path) => typeof path === "string" && path.length) ||
      !["mainX", "mainY", "insetX", "insetY"].every((key) => Number.isFinite(parisLocator?.[key]))) {
    throw new Error("Le fond de carte est incomplet.");
  }
  if (population.areas.length !== areas.length || population.areas.some((area, index) =>
    area.id !== areas[index].id || !Number.isInteger(area.population) || area.population <= 0)) {
    throw new Error("Les poids de population ne correspondent pas au fond de carte.");
  }
  const weights = population.areas.map((area) => area.population);
  const catalog = createLazySeriesCatalog(data, legends, seriesIndex,
    (id) => readData(`${departmentView ? "department-data" : "series-data"}/${id}.json`));

  const variablesById = new Map(variables.map((variable) => [variable.id, variable]));
  const groupOptions = new Map();
  for (const { id, selectorId } of variables) {
    if (!selectorId) continue;
    if (!indicatorGroups[selectorId]) throw new Error(`Groupe d’indicateurs inconnu : ${selectorId}`);
    if (!groupOptions.has(selectorId)) groupOptions.set(selectorId, []);
    groupOptions.get(selectorId).push(id);
  }
  const geographicPaths = areas.map((area) => ({
    main: new Path2D(area.d),
    inset: area.paris ? new Path2D(area.paris) : null,
  }));
  let paths = geographicPaths;
  let cartogram;
  let cartogramActive = false;
  let centers = null;
  const centerAreas = new WeakMap();
  let centersEnabled = query.get("centers") === "2023";
  let centersStatus = "";
  let kernelEnabled = query.get("kernel") !== "off";
  const departmentOutlines = { main: new Path2D(), inset: new Path2D() };
  for (const department of outlines) {
    departmentOutlines.main.addPath(new Path2D(department.d));
    if (department.paris) departmentOutlines.inset.addPath(new Path2D(department.paris));
  }
  const nationalOutlines = { main: new Path2D(franceOutline), inset: new Path2D(parisOutline) };
  const parisConnector = new Path2D();
  parisConnector.moveTo(parisLocator.mainX, parisLocator.mainY);
  parisConnector.lineTo(parisLocator.insetX, parisLocator.insetY);
  const parisZoomPaths = { mainland: new Path2D(parisLocator.path), inset: nationalOutlines.inset, connector: parisConnector };
  const names = areas.map(({ id, name }) => `${name} (${id})`);
  const indexByName = new Map(names.map((name, index) => [name, index]));
  const indexByCode = new Map(areas.map(({ id }, index) => [String(id), index]));
  const layers = [null, null];
  let hatchedLayer = null;
  let selection = [null, null];
  let pairs = [];
  let plotted = [];
  let logReset = false;
  let chartPoints = [];
  let fit = null;
  let markerWeights;
  let maxMarkerWeight = 1;
  let pinned = null;
  let searchNotFound = false;
  let hovered = null;
  let tooltipIndex = null;
  let layout = "compare";
  let frame = 0;
  let seriesRequest = 0;
  const selections = defaults.map((fallback, index) => {
    const [indicator, mode, start, year, bandwidth] = (query.get("ab"[index]) ?? "").split(",");
    const variable = variablesById.has(indicator) ? indicator : fallback;
    const selector = variablesById.get(variable).selectorId;
    return { variable, details: selector ? { [selector]: variable } : {},
      mode: mode === "change" ? mode : "level", bandwidth: bandwidth ? Number(bandwidth) : 20,
      start: Number(start) || 2020, year: Number(year) || (departmentView ? 2021 : 2023) };
  });
  const currentGeography = departmentView ? "department" : "basin";
  for (const button of document.querySelectorAll("[data-geography]")) {
    const geography = button.dataset.geography;
    button.setAttribute("aria-pressed", String(geography === currentGeography));
    button.addEventListener("click", () => {
      if (geography === currentGeography) return;
      const url = new URL(window.location.href);
      if (geography === "department") url.searchParams.set("geo", "department");
      else url.searchParams.delete("geo");
      url.searchParams.set("lang", language);
      selections.forEach(({ variable, mode, start, year, bandwidth }, i) => {
        url.searchParams.set("ab"[i], [variable, mode, start, year, bandwidth].join(","));
      });
      window.location.assign(url);
    });
  }

  controls.forEach((control, index) => {
    for (const category of new Set(variables.map((variable) => variable.category))) {
      const group = document.createElement("optgroup");
      group.dataset.category = category;
      group.label = category;
      for (const variable of variables.filter((item) => item.category === category)) {
        if (!variable.selectorId) {
          group.append(new Option(variable.label, variable.id));
        } else if (variable.id === groupOptions.get(variable.selectorId)[0]) {
          group.append(new Option(text()[indicatorGroups[variable.selectorId].label], variable.selectorId));
        }
      }
      control.variable.append(group);
    }
    control.variable.addEventListener("change", () => {
      const state = selections[index];
      if (!catalog.bandwidths(state.variable).some((width) => width > 0)) state.bandwidth = 20;
      const chosen = control.variable.value;
      const choices = groupOptions.get(chosen);
      state.variable = choices ? state.details[chosen] ?? choices[0] : chosen;
      updateSeries();
    });
    control.detail.addEventListener("change", () => {
      const state = selections[index];
      const id = control.detail.value;
      const { selectorId } = variablesById.get(id);
      state.details[selectorId] = id;
      state.variable = id;
      updateSeries();
    });
    control.period.addEventListener("change", () => {
      selections[index].mode = control.period.value;
      updateSeries();
    });
    for (const field of ["start", "year", "bandwidth"]) {
      control[field].addEventListener("change", () => {
        selections[index][field] = Number(control[field].value);
        updateSeries();
      });
    }
  });

  function localizeOptions() {
    for (const control of controls) {
      for (const group of control.variable.querySelectorAll("optgroup")) {
        group.label = language === "en" ? categoryNames[group.dataset.category] : group.dataset.category;
      }
    }
  }

  function setOptions(select, values, label, current) {
    const previous = [...select.options];
    if (previous.length !== values.length || values.some((value, index) =>
      previous[index].value !== String(value) || previous[index].text !== label(value))) {
      select.replaceChildren(...values.map((value) => new Option(label(value), value)));
    }
    select.value = current;
  }

  function nearestYear(years, requested) {
    return years.reduce((closest, year) => Math.abs(year - requested) < Math.abs(closest - requested) ? year : closest);
  }

  function variableLabel(id) {
    const { label, labelEn } = variablesById.get(id);
    return language === "en" ? labelEn ?? indicatorNames[id] ?? label : label;
  }

  function indicatorLabel(id) {
    const label = variableLabel(id);
    const group = indicatorGroups[variablesById.get(id).selectorId];
    return group ? `${text()[group.prefix]} · ${label}` : label;
  }

  const suggestions = document.createDocumentFragment();
  for (const name of names) suggestions.append(new Option("", name));
  element("area-list").append(suggestions);

  const picking = makeMapSurface();
  const picker = picking.getContext("2d", { willReadFrequently: true });
  picker.scale(renderScale, renderScale);
  function drawPicker() {
    picker.clearRect(0, 0, mapWidth, mapHeight);
    for (const part of ["main", "inset"]) {
      for (const [index, path] of paths.entries()) {
        if (!path[part]) continue;
        const key = index + 1;
        picker.fillStyle = `rgb(${(key & 15) * 16 + 8}, ${((key >> 4) & 15) * 16 + 8}, ${((key >> 8) & 15) * 16 + 8})`;
        picker.fill(path[part], "evenodd");
      }
    }
  }
  drawPicker();

  function renderMapLayers() {
    hatchedLayer = null;
    selection.forEach((item, index) => { layers[index] = drawLayer(paths, item, false, cartogramActive); });
    hovered = null;
    hideTooltip();
  }

  function activeCenters() {
    return centersEnabled && !cartogramActive ? centers : null;
  }

  function updateCenterControls() {
    centersToggle.checked = centersEnabled && !cartogramActive;
    centersToggle.disabled = cartogramActive || centersStatus === "rdcLoading";
    element("rdc-control").title = cartogramActive ? text().rdcUnavailable : "";
    element("rdc-key").hidden = element("rdc-note").hidden = !activeCenters();
    const status = element("rdc-status");
    status.textContent = centersStatus ? text()[centersStatus] : "";
    status.hidden = !centersStatus || cartogramActive;
  }

  async function changeCenters(enabled) {
    centersEnabled = enabled;
    centersStatus = "";
    if (enabled && !centers) {
      centersStatus = "rdcLoading";
      updateCenterControls();
      try {
        const sites = await readData("rdc-centers.json");
        for (const points of [sites.main, sites.inset]) {
          if (!Array.isArray(points) || !points.length || !points.every(([x, y, count]) =>
            Number.isFinite(x) && x >= 0 && x <= mapWidth && Number.isFinite(y) && y >= 0 && y <= mapHeight &&
            Number.isInteger(count) && count > 0)) throw new Error("Invalid RdC locations");
        }
        centers = sites;
        centersStatus = "";
      } catch (error) {
        console.error(error);
        centersEnabled = false;
        centersStatus = "rdcError";
      }
    }
    setMapPreference("centers", centersEnabled ? "2023" : "");
    hideTooltip();
    updateCenterControls();
    scheduleDraw();
  }

  function updateMapDesign() {
    updateCenterControls();
    const kernelAvailable = !cartogramActive && selection.some((item) => item?.bandwidth);
    departmentBordersToggle.disabled = parisZoomToggle.disabled = cartogramActive;
    kernelToggle.disabled = !kernelAvailable;
    kernelToggle.checked = kernelAvailable && kernelEnabled;
    element("kernel-note").hidden = !kernelToggle.checked;
    element("map-boundary-note").hidden = cartogramActive;
    const note = element("map-cartogram-note");
    note.hidden = !cartogramActive;
    note.textContent = cartogramActive ? text().mapCartogramNote(cartogram.year) : "";
  }

  async function changeCartogram() {
    const status = element("map-cartogram-status");
    status.hidden = true;
    if (cartogramToggle.checked && !cartogram) {
      status.textContent = text().mapCartogramLoading;
      status.hidden = false;
      cartogramToggle.disabled = true;
      try {
        const data = await readData("ircom-cartogram.json");
        if (!Number.isInteger(data.year) || data.areas?.length !== areas.length || data.areas.some((area, index) =>
          area.id !== areas[index].id || !Number.isInteger(area.taxHouseholds) || area.taxHouseholds <= 0 ||
          ![area.x, area.y, area.r].every(Number.isFinite) || area.r <= 0 ||
          area.x - area.r < 0 || area.x + area.r > mapWidth || area.y - area.r < 0 || area.y + area.r > mapHeight)) {
          throw new Error("Invalid IRCOM map geometry or tax-household counts.");
        }
        cartogram = { ...data, paths: data.areas.map(({ x, y, r }) => {
          const main = new Path2D();
          main.arc(x, y, r, 0, 2 * Math.PI);
          main.closePath();
          return { main };
        }) };
        status.hidden = true;
      } catch (error) {
        console.error(error);
        cartogramToggle.checked = false;
        status.textContent = text().mapCartogramError;
        status.hidden = false;
      } finally {
        cartogramToggle.disabled = false;
      }
    }
    cartogramActive = cartogramToggle.checked;
    paths = cartogramActive ? cartogram.paths : geographicPaths;
    setMapPreference("ircom-cartogram", cartogramActive ? "on" : "");
    drawPicker();
    updateMapDesign();
    renderMapLayers();
    scheduleDraw();
  }

  function seriesStatus(status) {
    element("series-status").hidden = !status;
    element("series-message").textContent = status ? text()[status] : "";
    element("series-retry").hidden = status !== "seriesError";
    element("dashboard").toggleAttribute("aria-busy", status === "seriesLoading");
    if (status === "seriesLoading") element("dashboard").setAttribute("aria-busy", "true");
  }

  async function updateSeries(initial = false) {
    const request = ++seriesRequest;
    const copy = text();
    const requested = controls.map(({ key, variable, detail, period, start, year, bandwidth }, index) => {
      const state = selections[index];
      const { selectorId } = variablesById.get(state.variable);
      variable.value = selectorId ?? state.variable;
      element(`detail-wrap-${key}`).hidden = !selectorId;
      if (selectorId) {
        setOptions(detail, groupOptions.get(selectorId), variableLabel, state.variable);
        element(`detail-selected-${key}`).textContent = detail.selectedOptions[0].text;
        detail.title = detail.selectedOptions[0].text;
      }
      const bands = catalog.bandwidths(state.variable);
      const entries = bands.map((width) => ({
        width, levels: catalog.levelYears(state.variable, width), changes: catalog.yearPairs(state.variable, width),
      }));
      const modes = ["level", "change"].filter((mode) => entries.some((entry) =>
        mode === "level" ? entry.levels.length : entry.changes.size));
      if (!modes.includes(state.mode)) state.mode = modes[0];
      setOptions(period, modes, (mode) => copy[mode], state.mode);
      const change = state.mode === "change";
      const choices = entries.filter(({ levels, changes }) => change ? changes.size : levels.length);
      const available = choices.map(({ width }) => width);
      const selectedWidth = available.includes(state.bandwidth) ? state.bandwidth :
        available.includes(20) ? 20 : available[0];
      if (bands.some((width) => width > 0)) state.bandwidth = selectedWidth;
      element(`bandwidth-wrap-${key}`).hidden = !bands.some((width) => width > 0);
      element(`bandwidth-wrap-${key}`).classList.toggle("department-option", available.includes(0));
      setOptions(bandwidth, available, (width) => width === 0 ? copy.departmentSeries : `${width} km`, selectedWidth);
      const choice = choices.find(({ width }) => width === selectedWidth);
      let years = choice.levels;
      element(`start-wrap-${key}`).hidden = !change;
      element(`year-label-${key}`).textContent = change ? copy.endYear : copy.year;
      year.setAttribute("aria-label", copy[`${change ? "end" : "year"}${key.toUpperCase()}`]);
      if (change) {
        const starts = [...choice.changes.keys()].sort((a, b) => a - b);
        state.start = nearestYear(starts, state.start);
        setOptions(start, starts, String, state.start);
        years = choice.changes.get(state.start);
      }
      state.year = nearestYear(years, state.year);
      setOptions(year, years, String, state.year);
      for (const option of variable.options) {
        if (groupOptions.has(option.value)) {
          option.text = copy[indicatorGroups[option.value].label];
          continue;
        }
        const metadata = series.level2023?.[option.value] ?? variablesById.get(option.value);
        option.text = `${indicatorLabel(option.value)} (${baseUnitLabel(metadata.baseUnit, metadata.baseUnitEn)})`;
      }
      element(`selected-${key}`).textContent = variable.selectedOptions[0].text;
      variable.title = variable.selectedOptions[0].text;
      return { ...state, selectedWidth, selectorId };
    });
    if (!initial) seriesStatus("seriesLoading");
    const spacing = legendSpacing.value;
    const fixed = fixedScaleToggle.checked;
    let entries, fixedLegends;
    try {
      [entries, fixedLegends] = await Promise.all([
        Promise.all(requested.map(({ variable, selectedWidth, mode, start, year }) =>
          catalog.get(variable, selectedWidth, mode, start, year))),
        fixed ? Promise.all(requested.map(({ variable, selectedWidth, mode, year }) =>
          catalog.fixedLegend(variable, selectedWidth, mode, year, language, spacing))) : [],
      ]);
    } catch (error) {
      if (request !== seriesRequest) return;
      if (initial) throw error;
      console.error(error);
      seriesStatus("seriesError");
      return;
    }
    if (request !== seriesRequest) return;
    element("fixed-scale-note").hidden = !fixed;
    const scaleStatus = element("scale-status");
    const [a, b] = requested;
    scaleStatus.hidden = !fixed || a.variable !== b.variable || fixedLegends[0] === fixedLegends[1];
    if (!scaleStatus.hidden) {
      scaleStatus.textContent = a.mode !== b.mode ? copy.separateModes :
        a.selectedWidth !== b.selectedWidth ? copy.separateKernels :
        entries[0].baseUnit !== entries[1].baseUnit ? copy.separateUnits : copy.separateSeries;
    }
    const next = entries.map((entry, index) => {
      const { key, variable } = controls[index];
      const state = requested[index];
      const change = state.mode === "change";
      const periodLabel = change ? copy.changePeriod(state.start, state.year) : copy.levelPeriod(state.year);
      const palette = legends.level2023[state.variable]?.colors;
      const legend = fixedLegends[index] ?? (spacing === "original" && entry.legend
        ? entry.legend : annualLegend(entry.values, change, palette, language, spacing));
      const tickValues = [legend.min, ...legend.breaks, legend.max];
      let labels = legend.labels.map((label, index) => formatLegendTick(label, tickValues[index]));
      if ((fixed || spacing !== "original") && legend.min !== legend.max && new Set(labels).size < labels.length) {
        const scientific = new Intl.NumberFormat(language, { notation: "scientific", maximumFractionDigits: 3 });
        labels = labels.map((label, index) => tickValues[index] && labels.indexOf(label) !== labels.lastIndexOf(label)
          ? scientific.format(tickValues[index]) : label);
      }
      const scale = pdfScale({ ...legend, labels });
      const unit = baseUnitLabel(entry.baseUnit,
        entry.baseUnitEn ?? (entry.unit === entry.baseUnit ? entry.unitEn : null));
      const mapLabel = `${indicatorLabel(state.variable)} (${unit})`;
      if (!state.selectorId) {
        variable.selectedOptions[0].text = mapLabel;
        element(`selected-${key}`).textContent = mapLabel;
        variable.title = mapLabel;
      }
      const legendUnit = !change || entry.unit === entry.baseUnit ? "" : shortUnit(entry.unit, entry.unitEn);
      const axisLabel = legendUnit ? `${indicatorLabel(state.variable)} (${legendUnit})` : mapLabel;
      element(`label-${key}`).textContent = axisLabel;
      element(`map-${key}`).setAttribute("aria-label",
        [axisLabel, periodLabel, entry.bandwidth && copy.kernelAria(entry.bandwidth)].filter(Boolean).join(". "));
      const source = typeof entry.source === "object"
        ? entry.source?.[language]
        : language === "en" ? sourceNames[entry.source] : entry.source;
      element(`source-${key}`).textContent = [`${key.toUpperCase()} · ${indicatorLabel(state.variable)}.`,
        change && `${periodLabel}.`, source,
        entry.bandwidth ? copy.kernelSource(entry.bandwidth) : null].filter(Boolean).join(" ");
      drawLegend(element(`legend-${key}`), scale);
      drawLegend(element(`overlay-legend-${key}`), scale, legendUnit, `${key.toUpperCase()} · ${mapLabel}`);

      const years = change ? `${state.start}-${state.year}` : state.year;
      const geography = departmentView ? "department" : "bva";
      const width = entry.bandwidth ? `-${entry.bandwidth}km` : "";
      const legendSuffix = spacing === "original" ? "" : `-${spacing}`;
      const exportName = `map-${state.variable}-${geography}-${years}${width}${legendSuffix}${fixed ? "-fixed-scale" : ""}`;
      return { ...entry, axisLabel, exportName, scale, language };
    });
    selection = next;
    updateHatching();
    updateMapDesign();
    pairs = pairedObservations(next[0].values, next[1].values);
    renderMapLayers();
    seriesStatus();
    updateChart();
  }

  function updateChart() {
    const copy = text();
    const { number } = formats[language];
    const logIssue = logProblem(pairs);
    logBoth.disabled = logIssue !== null;
    if (logIssue) {
      logReset ||= logBoth.checked;
      logBoth.checked = false;
    } else {
      logReset = false;
    }
    const logStatus = element("log-status");
    logStatus.textContent = logIssue ? copy.logStatus(copy.logReasons[logIssue], logReset) : "";
    logStatus.hidden = !logIssue;
    const labels = selection.map(({ axisLabel }) => logBoth.checked ? `ln(${axisLabel})` : axisLabel);
    element("chart-x").textContent = labels[0];
    element("chart-y").textContent = labels[1];
    plotted = logBoth.checked ? logPairs(pairs) : pairs;
    const weighted = populationWeighting.checked;
    markerWeights = weighted ? weights : undefined;
    maxMarkerWeight = weighted && plotted.length ? Math.max(...plotted.map((point) => weights[point.index])) : 1;
    fit = fitLine(plotted, markerWeights);
    element("common-count").textContent = copy.matches(number.format(fit.n));
    const omitted = areas.length - fit.n;
    const incomplete = omitted ? copy.omitted(number.format(omitted)) : "";
    const source = weighted ? (language === "en" ? population.sourceEn : population.sourceFr) : "";
    const note = fit.n === 0 ? copy.noPairs : fit.slope === null ? copy.undefinedSlope :
      weighted ? copy.weighted : copy.unweighted;
    const values = fit.n && (logBoth.checked ? copy.logChartValues : copy.originalChartValues);
    element("chart-note").textContent = [values, note, source, fit.n && incomplete].filter(Boolean).join(" ");
    const label = copy.scatter(labels[0], labels[1], number.format(fit.n));
    const { slope, rSquared } = formatFit(fit);
    const slopeSummary = fit.slope === null ? copy.undefinedSlope : `${copy.slope(slope)}.`;
    const rSquaredSummary = fit.rSquared === null ? copy.undefinedRSquared : `${copy.rSquared(rSquared)}.`;
    scatter.setAttribute("aria-label", `${label} ${slopeSummary} ${rSquaredSummary}`);
    scheduleDraw();
  }

  function chooseLayout(mode) {
    layout = mode;
    const showOverlay = layout === "overlay";
    element("maps").hidden = showOverlay;
    element("overlay-view").hidden = !showOverlay;
    for (const choice of ["compare", "overlay"]) {
      element(choice).setAttribute("aria-pressed", String(choice === layout));
    }
    updateHatching();
    showCorrelation(showOverlay || !chartPanel.hidden);
    hovered = null;
    hideTooltip();
    scheduleDraw();
  }

  function updateHatching() {
    const active = hatchB.checked;
    element("overlay-legend-b").classList.toggle("hatched", active);
    mapViews[2].canvas.setAttribute("aria-label", active ? text().overlayHatched : text().overlayMaps);
    element("missing-b-hatch").hidden = layout !== "overlay" || !active;
  }

  function showCorrelation(visible) {
    chartPanel.hidden = !visible;
    reopenCorrelation.hidden = visible;
    element("dashboard").classList.toggle("split", visible);
    if (!visible) chartPoints = [];
  }

  function mapIndex(event, view) {
    const rect = view.canvas.getBoundingClientRect();
    const transform = fitMap(rect.width, rect.height);
    const mx = (event.clientX - rect.left - transform.left) / transform.scale;
    const my = (event.clientY - rect.top - transform.top) / transform.scale;
    const sites = activeCenters();
    let nearest = null;
    if (sites) {
      let distance = Math.max(2.5, 3.5 / transform.scale) ** 2;
      for (const points of [sites.main, sites.inset]) {
        for (const point of points) {
          const d = (point[0] - mx) ** 2 + (point[1] - my) ** 2;
          if (d < distance) {
            nearest = point;
            distance = d;
          }
        }
      }
    }
    const centerLabel = element("area-center");
    centerLabel.hidden = !nearest;
    if (nearest) {
      const label = text().rdcCount(nearest[2]);
      if (centerLabel.textContent !== label) centerLabel.textContent = label;
      if (centerAreas.has(nearest)) return centerAreas.get(nearest);
    }
    const x = Math.floor((nearest ? nearest[0] : mx) * renderScale);
    const y = Math.floor((nearest ? nearest[1] : my) * renderScale);
    if (x < 0 || y < 0 || x >= picking.width || y >= picking.height) return null;
    const [r, g, b, a] = picker.getImageData(x, y, 1, 1).data;
    const index = (r >> 4) + ((g >> 4) << 4) + ((b >> 4) << 8) - 1;
    if (nearest) {
      // Check the precise marker position when a picker pixel straddles a boundary.
      const contains = ({ main, inset }) =>
        picker.isPointInPath(main, nearest[0] * renderScale, nearest[1] * renderScale, "evenodd") ||
        (inset && picker.isPointInPath(inset, nearest[0] * renderScale, nearest[1] * renderScale, "evenodd"));
      const hit = paths[index] && contains(paths[index]) ? index : paths.findIndex(contains);
      if (hit >= 0) {
        centerAreas.set(nearest, hit);
        return hit;
      }
    }
    if (a < 230) return null;
    const path = paths[index];
    if (path && (picker.isPointInPath(path.main, x, y, "evenodd") ||
        (path.inset && picker.isPointInPath(path.inset, x, y, "evenodd")))) return index;
    return null;
  }

  function pointIndex(event) {
    const rect = scatter.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let nearest = null;
    let maxDistance = 11 ** 2;
    for (const point of chartPoints) {
      const d = (x - point.x) ** 2 + (y - point.y) ** 2;
      if (d < maxDistance) {
        maxDistance = d;
        nearest = point.index;
      }
    }
    return nearest;
  }

  function setPinned(index) {
    pinned = index;
    searchNotFound = false;
    hovered = null;
    element("area-search").value = index === null ? "" : names[index];
    element("clear").disabled = index === null;
    scheduleFocus();
  }

  function hideTooltip() {
    mapTooltip.hidden = true;
    tooltipIndex = null;
  }

  function showTooltip(index, event) {
    if (index === null) {
      hideTooltip();
      return;
    }
    if (tooltipIndex !== index) {
      tooltipIndex = index;
      element("area-name").textContent = names[index];
      const taxHouseholds = element("area-tax-households");
      taxHouseholds.hidden = !cartogramActive;
      if (cartogramActive) taxHouseholds.textContent = text().mapTaxHouseholds(
        formats[language].number.format(cartogram.areas[index].taxHouseholds), cartogram.year);
      ["a", "b"].forEach((key, position) => {
        const { values, unit, unitEn, rateMethods, coverage } = selection[position];
        const methodsByYear = Object.entries(rateMethods ?? {});
        const details = methodsByYear.flatMap(([year, methods]) => {
          const method = text().rateMethod[methods[index]];
          if (!method) return [];
          const share = coverage?.[year]?.[index];
          const label = Number.isFinite(share)
            ? `${method} (${text().coverage(formatValue(share, "%"), methods[index])})` : method;
          return [methodsByYear.length > 1 ? `${year} · ${label}` : label];
        });
        element(`area-${key}`).textContent = [formatValue(values[index], unit, unitEn),
          details.join(" / ")].filter(Boolean).join(" · ");
      });
    }
    mapTooltip.hidden = false;
    const gap = 12;
    const maxX = window.innerWidth - mapTooltip.offsetWidth - gap;
    const fitsBelow = event.clientY + gap + mapTooltip.offsetHeight <= window.innerHeight;
    const top = fitsBelow ? event.clientY + gap : event.clientY - gap - mapTooltip.offsetHeight;
    mapTooltip.style.left = `${Math.max(gap, Math.min(event.clientX + gap, maxX))}px`;
    mapTooltip.style.top = `${Math.max(gap, top)}px`;
  }

  function inspect(canvas, locate, isMap = false) {
    canvas.addEventListener("pointermove", (event) => {
      const index = locate(event);
      if (isMap) showTooltip(index, event);
      if (index === hovered) return;
      hovered = index;
      scheduleFocus();
    });
    canvas.addEventListener("pointerleave", () => {
      if (isMap) hideTooltip();
      hovered = null;
      scheduleFocus();
    });
    canvas.addEventListener("click", (event) => {
      const index = locate(event);
      if (index !== null) setPinned(index === pinned ? null : index);
      if (isMap) showTooltip(index, event);
    });
  }

  function renderFocus(index) {
    for (const view of mapViews) {
      if (!view.canvas.offsetWidth) continue;
      const { ctx, width, height } = prepareCanvas(view.focus);
      if (index === null) continue;
      const transform = fitMap(width, height);
      ctx.translate(transform.left, transform.top);
      ctx.scale(transform.scale, transform.scale);
      const path = paths[index];
      for (const shape of [path.main, path.inset]) {
        if (!shape) continue;
        ctx.lineJoin = "round";
        ctx.strokeStyle = "#0b1020";
        ctx.lineWidth = 2.1 / transform.scale;
        ctx.stroke(shape);
      }
    }
    element("area-status").textContent = searchNotFound ? text().notFound : "";
    element("area-status").hidden = !searchNotFound;
  }

  function renderScatter(index) {
    if (!chartPanel.hidden) chartPoints = drawScatter(scatter, plotted, fit, index, markerWeights, maxMarkerWeight);
  }

  function drawAll() {
    frame = 0;
    const index = hovered ?? pinned;
    const displayedOutlines = cartogramActive ? null : departmentBordersToggle.checked ? departmentOutlines : nationalOutlines;
    const locator = !cartogramActive && parisZoomToggle.checked ? parisZoomPaths : null;
    const showKernel = kernelToggle.checked && !kernelToggle.disabled;
    if (layout === "overlay") {
      const weight = Number(opacity.value) / 100;
      const hatching = hatchB.checked;
      if (hatching && weight > 0) hatchedLayer ??= drawLayer(paths, selection[1], true, cartogramActive);
      const shownKernels = showKernel ? selection.flatMap((item, index) => item.bandwidth &&
        (index === 0 ? hatching || weight < 1 : weight > 0)
        ? [{ bandwidth: item.bandwidth, label: "AB"[index] }] : []) : [];
      const second = hatching ? hatchedLayer : layers[1];
      drawMap(mapViews[2].canvas, displayedOutlines, map, locator, shownKernels, activeCenters(), layers[0], second, weight);
    } else {
      for (let index = 0; index < 2; index += 1) {
        const { bandwidth } = selection[index];
        drawMap(mapViews[index].canvas, displayedOutlines, map, locator, showKernel && bandwidth ? [{ bandwidth }] : [], activeCenters(), layers[index]);
      }
    }
    renderScatter(index);
    renderFocus(index);
  }

  function scheduleDraw() {
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(drawAll);
  }

  function scheduleFocus() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const index = hovered ?? pinned;
      renderScatter(index);
      renderFocus(index);
    });
  }

  mapViews.forEach((view) => inspect(view.canvas, (event) => mapIndex(event, view), true));
  inspect(scatter, pointIndex);
  window.addEventListener("scroll", hideTooltip, { passive: true });
  const downloads = element("map-downloads");
  const downloadTrigger = downloads.querySelector("summary");
  const exportButtons = downloads.querySelectorAll("[data-map-export]");
  const exportStatus = element("map-export-status");
  function dismissDownloads(event) {
    if (!downloads.contains(event.target)) downloads.open = false;
  }
  document.addEventListener("click", dismissDownloads);
  document.addEventListener("focusin", dismissDownloads);
  downloads.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && downloads.open) {
      event.preventDefault();
      downloads.open = false;
      downloadTrigger.focus();
    }
  });
  for (const button of exportButtons) {
    button.addEventListener("click", async () => {
      const entry = selection[Number(button.dataset.mapExport)];
      if (!entry || !element("series-status").hidden) return;
      const { format } = button.dataset;
      const useCartogram = cartogramActive;
      const exportOutlines = !useCartogram && departmentBordersToggle.checked ? outlines : [];
      const exportLocator = !useCartogram && parisZoomToggle.checked ? parisLocator : null;
      const kernelBandwidth = !useCartogram && kernelToggle.checked ? entry.bandwidth : null;
      downloads.open = false;
      downloadTrigger.focus();
      for (const control of exportButtons) control.disabled = true;
      exportStatus.hidden = false;
      exportStatus.textContent = text().mapExportPreparing(format.toUpperCase());
      try {
        const includeCenters = !useCartogram && centersEnabled;
        if (includeCenters && centersStatus === "rdcLoading") await centersReady;
        if (includeCenters && !centers) throw new Error("RdC locations unavailable");
        const input = { areas: useCartogram ? cartogramExportAreas(cartogram.areas) : areas,
          centers: includeCenters ? centers : null,
          franceOutline: useCartogram ? null : franceOutline, parisOutline: useCartogram ? null : parisOutline,
          parisLocator: exportLocator, departmentOutlines: exportOutlines, kernelBandwidth, map,
          missingKey: missingKey.value, cartogramYear: useCartogram ? cartogram.year : null,
          values: entry.values, scale: entry.scale, language: entry.language };
        let file;
        if (format === "png") {
          const { createMapPng } = await import("./map-png.mjs?v=20261219-54");
          file = await createMapPng(input);
        } else {
          const { createMapPdf } = await import("./map-pdf.mjs?v=20261219-54");
          file = new Blob([await createMapPdf(input)], { type: "application/pdf" });
        }
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.href = url;
        const designSuffix = useCartogram ? "-ircom-cartogram" : exportLocator ? "-paris-zoom" : "";
        link.download = `${entry.exportName}${designSuffix}${input.centers ? "-rdc" : ""}.${format}`;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        exportStatus.hidden = true;
        exportStatus.textContent = "";
      } catch (error) {
        console.error(error);
        exportStatus.textContent = text().mapExportError(format.toUpperCase());
      } finally {
        for (const control of exportButtons) control.disabled = false;
      }
    });
  }
  for (const mode of ["compare", "overlay"]) {
    element(mode).addEventListener("click", () => chooseLayout(mode));
  }
  const savedSpacing = query.get("legend");
  fixedScaleToggle.checked = query.get("scale") === "fixed";
  fixedScaleToggle.addEventListener("change", () => {
    setMapPreference("scale", fixedScaleToggle.checked ? "fixed" : "");
    updateSeries();
  });
  legendSpacing.value = ["quantiles", "upper-tail"].includes(savedSpacing) ? savedSpacing : "original";
  legendSpacing.addEventListener("change", () => {
    setMapPreference("legend", legendSpacing.value === "original" ? "" : legendSpacing.value);
    updateSeries();
  });
  departmentBordersToggle.checked = query.get("borders") !== "off";
  let centersReady;
  centersToggle.addEventListener("change", () => {
    centersReady = changeCenters(centersToggle.checked);
  });
  departmentBordersToggle.addEventListener("change", () => {
    setMapPreference("borders", departmentBordersToggle.checked ? "" : "off");
    scheduleDraw();
  });
  parisZoomToggle.checked = query.get("paris-zoom") === "on";
  parisZoomToggle.addEventListener("change", () => {
    setMapPreference("paris-zoom", parisZoomToggle.checked ? "on" : "");
    scheduleDraw();
  });
  kernelToggle.addEventListener("change", () => {
    kernelEnabled = kernelToggle.checked;
    setMapPreference("kernel", kernelEnabled ? "" : "off");
    updateMapDesign();
    scheduleDraw();
  });
  const missingPosition = query.get("missing-key");
  missingKey.value = ["right", "bottom-left"].includes(missingPosition) ? missingPosition : "off";
  missingKey.addEventListener("change", () => setMapPreference("missing-key", missingKey.value === "off" ? "" : missingKey.value));
  element("map-cartogram-control").hidden = departmentView;
  cartogramToggle.checked = !departmentView && query.get("ircom-cartogram") === "on";
  cartogramToggle.addEventListener("change", changeCartogram);
  closeCorrelation.addEventListener("click", () => {
    showCorrelation(false);
    scheduleDraw();
    reopenCorrelation.focus({ preventScroll: true });
  });
  reopenCorrelation.addEventListener("click", () => {
    showCorrelation(true);
    scheduleDraw();
    if (chartPanel.getBoundingClientRect().top >= window.innerHeight) {
      chartPanel.scrollIntoView({ block: "start" });
    }
    closeCorrelation.focus({ preventScroll: true });
  });
  populationWeighting.addEventListener("change", updateChart);
  logBoth.addEventListener("change", updateChart);
  opacity.addEventListener("input", () => {
    showOpacity();
    scheduleDraw();
  });
  hatchB.addEventListener("change", () => {
    updateHatching();
    scheduleDraw();
  });
  element("swap").addEventListener("click", () => {
    [selections[0], selections[1]] = [selections[1], selections[0]];
    updateSeries();
  });
  element("series-retry").addEventListener("click", () => updateSeries());
  element("clear").addEventListener("click", () => setPinned(null));
  element("area-search").addEventListener("change", (event) => {
    const query = event.target.value.trim();
    const index = indexByName.get(query) ?? indexByCode.get(query);
    if (index !== undefined || !query) setPinned(index ?? null);
  });
  element("area-search").addEventListener("keydown", (event) => {
    if (event.key === "Escape") setPinned(null);
    if (event.key !== "Enter") return;
    const query = event.target.value.trim().toLocaleLowerCase("fr");
    if (!query) return;
    const index = indexByName.get(event.target.value.trim()) ?? indexByCode.get(query) ??
      names.findIndex((name) => name.toLocaleLowerCase("fr").startsWith(query));
    if (index >= 0) setPinned(index);
    else {
      pinned = null;
      hovered = null;
      searchNotFound = true;
      element("clear").disabled = false;
      scheduleFocus();
    }
  });

  localizeOptions();
  await updateSeries(true);
  if (cartogramToggle.checked) await changeCartogram();
  if (centersEnabled) centersReady = changeCenters(true);
  refreshLanguage = () => {
    localizeOptions();
    updateSeries();
  };
  element("atlas").hidden = false;
  element("load-status").hidden = true;
  const observer = new ResizeObserver(scheduleDraw);
  for (const view of mapViews) observer.observe(view.wrapper);
  observer.observe(scatter);
}

function shortUnit(unit, unitEn) {
  if (unit.startsWith("personnes inscrites aux Restos")) unit = "pour 1 000 foyers fiscaux";
  if (unit === "points de pourcentage" && language === "fr") return "points de %";
  return language === "en" ? unitEn ?? unitNames[unit] ?? unit : unit;
}

function baseUnitLabel(unit, unitEn) {
  const repeated = /^(?:(?:emplois salariés privés|fermetures|offres mensuelles) (?=pour )|(?:private salaried jobs|closures|monthly offers) (?=per ))/u;
  return shortUnit(unit, unitEn).replace(repeated, "");
}

function formatValue(value, unit, unitEn) {
  return Number.isFinite(value) ? `${formats[language].detail.format(value)} ${shortUnit(unit, unitEn)}` : text().missing;
}

function formatLegendTick(label, value) {
  if (!/[.,]\d{4,}$/u.test(label) || !Number.isFinite(value)) return label;
  return formats[language].legend.format(Math.abs(value) < 0.0005 ? 0 : value);
}

function drawLegend(container, scale, unit, label) {
  const caption = scale.count ? unit : text().noSeries;
  container.replaceChildren();
  if (label || caption) {
    const heading = document.createElement("div");
    heading.className = "scale-heading";
    if (label) {
      const name = document.createElement("strong");
      name.textContent = label;
      heading.append(name);
    }
    if (caption) {
      const detail = document.createElement("span");
      detail.textContent = caption;
      heading.append(detail);
    }
    container.append(heading);
  }
  if (!scale.count) return;
  const plot = document.createElement("div");
  plot.className = "scale-plot";
  const colors = document.createElement("div");
  colors.className = "scale-colors";
  const ticks = document.createElement("div");
  ticks.className = "ticks";
  ticks.style.setProperty("--tick-length", Math.max(...scale.labels.map((label) => label.length)));
  scale.colors.forEach((color, index) => {
    const swatch = document.createElement("span");
    swatch.style.setProperty("--swatch-color", color);
    swatch.style.setProperty("--hatch-spacing", `${hatchSpacing(index, scale.colors.length) * 0.56}px`);
    swatch.title = text().range(scale.labels[index], scale.labels[index + 1]);
    colors.append(swatch);
  });
  scale.labels.forEach((label, index) => {
    const tick = document.createElement("span");
    tick.textContent = label;
    tick.style.left = `${100 * index / scale.colors.length}%`;
    ticks.append(tick);
  });
  plot.append(colors, ticks);
  container.append(plot);
}

function makeMapSurface() {
  const canvas = document.createElement("canvas");
  canvas.width = mapWidth * renderScale;
  canvas.height = mapHeight * renderScale;
  return canvas;
}

function hatchSpacing(index, bins) {
  return Math.round(24 * (5 / 24) ** (index / Math.max(1, bins - 1)) * 2) / 2;
}

function hatchPattern(ctx, spacing, missing = false) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = spacing * renderScale;
  const ink = tile.getContext("2d");
  ink.scale(renderScale, renderScale);
  ink.beginPath();
  for (let offset = -spacing; offset <= spacing; offset += spacing) {
    ink.moveTo(offset - 2, spacing + 2);
    ink.lineTo(offset + spacing + 2, -2);
    if (missing) {
      ink.moveTo(offset - 2, -2);
      ink.lineTo(offset + spacing + 2, spacing + 2);
    }
  }
  ink.lineWidth = 1.6;
  ink.strokeStyle = "#000";
  ink.stroke();
  const pattern = ctx.createPattern(tile, "repeat");
  pattern.setTransform(new DOMMatrix().scale(1 / renderScale));
  return pattern;
}

function drawLayer(paths, series, hatched = false, cartogram = false) {
  const canvas = makeMapSurface();
  const ctx = canvas.getContext("2d");
  ctx.scale(renderScale, renderScale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = 1.2;
  const { scale, values } = series;
  const patterns = hatched
    ? scale.colors.map((_, index) => hatchPattern(ctx, hatchSpacing(index, scale.colors.length)))
    : [];
  const missing = hatched ? hatchPattern(ctx, 15, true) : null;
  const styles = values.map((value) => hatched ? patterns[scale.bin(value)] ?? missing : scale.classify(value));
  for (const part of ["main", "inset"]) {
    for (let index = 0; index < paths.length; index += 1) {
      const path = paths[index][part];
      if (!path) continue;
      ctx.fillStyle = styles[index];
      ctx.fill(path, "evenodd");
      if (hatched || cartogram) continue;
      ctx.strokeStyle = styles[index];
      ctx.stroke(path);
    }
  }
  if (!hatched && !cartogram) {
    ctx.fillStyle = mapLabelColor;
    ctx.font = mapLabelFont;
    ctx.textAlign = "right";
    ctx.fillText(text().parisInset, 615, 36);
  }
  return canvas;
}

function prepareCanvas(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2.5);
  const w = Math.round(width * pixelRatio);
  const h = Math.round(height * pixelRatio);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function fitMap(width, height) {
  const scale = Math.min(width / mapWidth, height / mapHeight);
  return { scale, left: (width - mapWidth * scale) / 2, top: (height - mapHeight * scale) / 2 };
}

function drawMap(canvas, outlines, map, locator, kernels, centers, first, second, alpha) {
  const { ctx, width, height } = prepareCanvas(canvas);
  const { scale, left, top } = fitMap(width, height);
  if (!scale) return;
  const bounds = [left, top, mapWidth * scale, mapHeight * scale];
  ctx.drawImage(first, ...bounds);
  if (second) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(second, ...bounds);
    ctx.globalAlpha = 1;
  }
  ctx.translate(left, top);
  ctx.scale(scale, scale);
  ctx.strokeStyle = "rgba(11,16,32,.58)";
  ctx.lineWidth = 0.85 / scale;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (outlines?.main) ctx.stroke(outlines.main);
  if (outlines?.inset) ctx.stroke(outlines.inset);
  if (locator) {
    const unitsPerPoint = 2.2 / scale;
    strokeParisZoom(ctx, locator.connector, parisZoomStroke.connector, unitsPerPoint);
    strokeParisZoom(ctx, locator.mainland, parisZoomStroke.mainland, unitsPerPoint);
    strokeParisZoom(ctx, locator.inset, parisZoomStroke.inset, unitsPerPoint);
  }
  if (kernels.length) drawKernel(ctx, map, kernels, scale);
  if (centers) {
    ctx.fillStyle = "#102b42";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = Math.max(0.65, 0.55 / scale);
    for (const [points, radius] of [[centers.main, 1.85], [centers.inset, 1.55]]) {
      const r = Math.max(radius, 0.95 / scale) + ctx.lineWidth / 2;
      for (const [x, y] of points) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      }
    }
  }
}

function drawKernel(ctx, map, kernels, scale) {
  ctx.save();
  const { x, y } = map.kernelCenter;
  const outerRadius = kernelExtentKm * 1000 / map.metersPerUnit;
  const split = kernels.length === 2 && kernels[0].bandwidth !== kernels[1].bandwidth;
  const label = kernels[0].label ? `Kernel · ${kernels.map(({ label }) => label).join(" + ")}` : "Kernel";
  for (const [index, kernel] of (split ? kernels : kernels.slice(0, 1)).entries()) {
    const bandwidthKm = kernel.bandwidth;
    const innerRadius = bandwidthKm * 1000 / map.metersPerUnit;
    const begin = split ? Math.PI * (0.5 + index) : 0;
    const end = split ? begin + Math.PI : 2 * Math.PI;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, outerRadius);
    for (let km = 0; km <= kernelExtentKm; km += 1) {
      gradient.addColorStop(km / kernelExtentKm, `rgba(0,0,0,${kernelOpacity(km, bandwidthKm)})`);
    }
    ctx.beginPath();
    ctx.arc(x, y, outerRadius, begin, end);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, innerRadius, begin, end);
    ctx.setLineDash([3.8, 3.1]);
    ctx.strokeStyle = "#f7f7f7";
    ctx.lineWidth = 0.85 / scale;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.fillStyle = mapLabelColor;
  ctx.textAlign = "center";
  ctx.font = mapLabelFont;
  ctx.fillText(label, x, y - outerRadius - 12);
  ctx.font = "600 12px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  if (split) {
    ctx.fillText(`A  h = ${kernels[0].bandwidth} km · B  h = ${kernels[1].bandwidth} km`, x, y + outerRadius + 17);
  } else {
    ctx.fillText(`h = ${kernels[0].bandwidth} km`, x, y - outerRadius * 0.55);
  }
  ctx.restore();
}

function axisLimits(values) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const extra = (max - min) * .045 || Math.max(.01, Math.abs(max) * .07);
  const rough = (max - min + 2 * extra) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((n) => n >= rough / power) ?? 10) * power;
  const lower = Math.floor((min - extra) / step) * step;
  const upper = Math.ceil((max + extra) / step) * step;
  const ticks = Array.from({ length: Math.round((upper - lower) / step) + 1 }, (_, index) => lower + index * step);
  return { lower, upper, ticks };
}

function formatFit(fit) {
  const format = formats[language];
  return {
    slope: fit.slope === null ? "—" : format.slope.format(fit.slope),
    rSquared: fit.rSquared === null ? "—" : format.rSquared.format(fit.rSquared),
  };
}

function drawScatter(canvas, points, fit, activeIndex, weights, maxWeight) {
  const { ctx, width, height } = prepareCanvas(canvas);
  const { slope, rSquared } = formatFit(fit);
  const copy = text();
  ctx.font = "650 12px system-ui, sans-serif";
  ctx.fillStyle = "#b80849";
  ctx.textAlign = "right";
  ctx.fillText(`${copy.slope(slope)} · R² ${rSquared}`, width - 8, 16, Math.max(1, width - 16));
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillStyle = "#27304a";
  if (!points.length) {
    ctx.textAlign = "center";
    ctx.fillText(copy.emptyPlot, width / 2, height / 2, Math.max(1, width - 16));
    return [];
  }
  const xAxis = axisLimits(points.map((point) => point.x));
  const yAxis = axisLimits(points.map((point) => point.y));
  const { number, detail } = formats[language];
  const tick = (value) => Math.abs(value) > 0 && Math.abs(value) < .01 ?
    detail.format(value) : number.format(Math.abs(value) < 1e-12 ? 0 : value);
  const left = Math.ceil(Math.max(...yAxis.ticks.map((value) => ctx.measureText(tick(value)).width))) + 12;
  const right = width - Math.max(16, ctx.measureText(tick(xAxis.upper)).width / 2 + 3);
  const top = 29;
  const bottom = height - 24;
  const x = (value) => left + (value - xAxis.lower) / (xAxis.upper - xAxis.lower) * (right - left);
  const y = (value) => bottom - (value - yAxis.lower) / (yAxis.upper - yAxis.lower) * (bottom - top);
  ctx.beginPath();
  ctx.strokeStyle = "#d8deea";
  ctx.textAlign = "center";
  for (const value of xAxis.ticks) {
    ctx.moveTo(x(value), top);
    ctx.lineTo(x(value), bottom);
    ctx.fillText(tick(value), x(value), height - 7);
  }
  ctx.textAlign = "right";
  for (const value of yAxis.ticks) {
    ctx.moveTo(left, y(value));
    ctx.lineTo(right, y(value));
    ctx.fillText(tick(value), left - 6, y(value) + 4);
  }
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();
  const projected = points.map((point) => ({ index: point.index, x: x(point.x), y: y(point.y) }));
  ctx.fillStyle = "#17697e76";
  for (const point of projected) {
    ctx.beginPath();
    const radius = weights ? 1.4 + 4.8 * Math.sqrt(weights[point.index] / maxWeight) : 2.1;
    ctx.arc(point.x, point.y, radius, 0, 2 * Math.PI);
    ctx.fill();
  }
  if (fit.slope !== null) {
    const trend = (x) => fit.meanY + fit.slope * (x - fit.meanX);
    ctx.beginPath();
    ctx.strokeStyle = "#b80849";
    ctx.lineWidth = 1.85;
    ctx.setLineDash([5, 4]);
    ctx.moveTo(left, y(trend(xAxis.lower)));
    ctx.lineTo(right, y(trend(xAxis.upper)));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const active = projected.find((point) => point.index === activeIndex);
  if (active) {
    ctx.beginPath();
    ctx.arc(active.x, active.y, 5.75, 0, 2 * Math.PI);
    ctx.fillStyle = "#b80849";
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
  return projected;
}

applyLanguage();
for (const button of document.querySelectorAll("[data-locale]")) {
  button.addEventListener("click", () => {
    if (language === button.dataset.locale) return;
    language = button.dataset.locale;
    const url = new URL(window.location.href);
    url.searchParams.set("lang", language);
    history.replaceState(null, "", url);
    applyLanguage();
    refreshLanguage?.();
  });
}
start().catch((error) => {
  console.error(error);
  element("atlas").hidden = true;
  element("load-status").hidden = false;
  element("load-status").textContent = text().loadError;
});
