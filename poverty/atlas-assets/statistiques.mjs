export function pairedObservations(x, y) {
  if (x.length !== y.length) {
    throw new RangeError("Les séries doivent couvrir les mêmes bassins de vie.");
  }

  const observations = [];
  for (let index = 0; index < x.length; index += 1) {
    if (Number.isFinite(x[index]) && Number.isFinite(y[index])) {
      observations.push({ index, x: x[index], y: y[index] });
    }
  }
  return observations;
}

export function logProblem(points) {
  if (!points.length) return "noPairs";
  const invalid = points.some(({ x, y }) => !Number.isFinite(x) || x <= 0 || !Number.isFinite(y) || y <= 0);
  return invalid ? "nonpositive" : null;
}

export function logPairs(points) {
  if (logProblem(points)) {
    throw new RangeError("Le logarithme demande des paires complètes avec des valeurs strictement positives sur les deux axes.");
  }
  return points.map(({ index, x, y }) => ({
    index,
    x: Math.log(x),
    y: Math.log(y),
  }));
}

export function fitLine(points, weights) {
  const n = points.length;
  if (!n) return { slope: null, intercept: null, rSquared: null, n, meanX: null, meanY: null };

  let scaleX = 0;
  let scaleY = 0;
  let scaleWeight = 0;
  const pointWeights = points.map(({ index, x, y }) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError("Les valeurs utilisées pour l’ajustement doivent être finies.");
    }
    const weight = weights === undefined ? 1 : weights?.[index];
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new RangeError(`Poids manquant, non fini ou non positif pour le bassin d’indice ${index}.`);
    }
    scaleX = Math.max(scaleX, Math.abs(x));
    scaleY = Math.max(scaleY, Math.abs(y));
    scaleWeight = Math.max(scaleWeight, weight);
    return weight;
  });

  scaleX ||= 1;
  scaleY ||= 1;
  let totalWeight = 0;
  let centerX = 0;
  let centerY = 0;
  let squaresX = 0;
  let squaresY = 0;
  let crossProduct = 0;
  for (const [position, { index, x, y }] of points.entries()) {
    const weight = pointWeights[position] / scaleWeight;
    if (!weight) throw new RangeError(`Poids trop faible pour le bassin d’indice ${index}.`);
    const deltaX = x / scaleX - centerX;
    const deltaY = y / scaleY - centerY;
    const nextWeight = totalWeight + weight;
    const contribution = weight * (totalWeight / nextWeight);
    squaresX += contribution * deltaX * deltaX;
    squaresY += contribution * deltaY * deltaY;
    crossProduct += contribution * deltaX * deltaY;
    centerX += (weight / nextWeight) * deltaX;
    centerY += (weight / nextWeight) * deltaY;
    totalWeight = nextWeight;
  }

  const meanX = centerX * scaleX;
  const meanY = centerY * scaleY;
  if (n < 2 || !squaresX) return { slope: null, intercept: null, rSquared: null, n, meanX, meanY };

  const slope = crossProduct === 0 ? 0 : (crossProduct / squaresX) * (scaleY / scaleX);
  const intercept = meanY - slope * meanX;
  if (!Number.isFinite(slope) || !Number.isFinite(intercept)) {
    throw new RangeError("La pente ou la constante dépasse la précision numérique disponible.");
  }
  // For a straight line with an intercept, R² is the square of the weighted correlation.
  const rSquared = squaresY ? Math.min(1, (crossProduct / Math.sqrt(squaresX) / Math.sqrt(squaresY)) ** 2) : null;
  return { slope, intercept, rSquared, n, meanX, meanY };
}

export function pdfScale(legend) {
  const { breaks, colors, labels, count, missingColor } = legend;
  if (count && (colors.length !== breaks.length + 1 || labels.length !== colors.length + 1)) {
    throw new RangeError("La légende ne correspond pas aux classes du PDF.");
  }

  function bin(value) {
    if (!Number.isFinite(value) || !count) return -1;
    const boundary = breaks.findIndex((limit) => value <= limit);
    return boundary < 0 ? colors.length - 1 : boundary;
  }

  return { ...legend, bin, classify: (value) => colors[bin(value)] ?? missingColor };
}
