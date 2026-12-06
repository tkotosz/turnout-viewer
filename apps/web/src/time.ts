/** A run's time, as people read it. */
export function when(at: string): string {
  const date = new Date(at);

  return Number.isNaN(date.getTime()) ? at : date.toLocaleTimeString();
}
