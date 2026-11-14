export interface Event {
  id: string;
  timestamp: string;
  service: string;
  level: string;
  message: string;
}
export function event(id = "evt-001", changes: Partial<Event> = {}): Event {
  return {
    id,
    timestamp: "2026-11-13T12:00:00Z",
    service: "checkout",
    level: "info",
    message: "Synthetic test event",
    ...changes,
  };
}
export const batch = (events: unknown[]) => JSON.stringify({ events });
export function exactBody(bytes: number, id = "boundary"): string {
  const body = batch([event(id)]);
  const padding = bytes - Buffer.byteLength(body);
  if (padding < 0) throw new Error("Body smaller than fixture");
  return body + " ".repeat(padding);
}
export const canonical = (e: Event) => ({
  ...e,
  timestamp: new Date(e.timestamp).toISOString(),
});
