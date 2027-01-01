export function deviations(values: number[]): number[] {
  return values.map((x) => x - 40).map((x) => Math.abs(x));
}
export function energy(values: number[]): number {
  return values
    .map((x) => x - 40)
    .map((x) => x * x)
    .reduce((a, b) => a + b, 0);
}
