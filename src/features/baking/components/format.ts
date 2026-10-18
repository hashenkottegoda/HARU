/** Oven time as typed in the editor: "1 h 30 min", "45 min", "0 min". */
export function formatOvenTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
