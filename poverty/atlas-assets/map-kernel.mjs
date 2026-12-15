export const kernelExtentKm = 60;

export function kernelOpacity(distance, bandwidth) {
  const fadeWidth = Math.max(1, kernelExtentKm - Math.max(45, bandwidth));
  const edge = Math.max(0, Math.min(1, (kernelExtentKm - distance) / fadeWidth));
  const fade = edge ** 2 * (3 - 2 * edge);
  return 0.85 * Math.exp(-0.5 * (distance / bandwidth) ** 2) * fade;
}
