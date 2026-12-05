// The controller's outputs as drawn on the card: which actuator output belongs to which room.

/** Channel numbers from an Outputs sensor state such as "#1, #3" ("none" when unassigned). */
export function parseOutputs(state: string | undefined): number[] {
  if (!state) return [];
  return [...state.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
}

export interface StripCell<T> {
  channel: number;
  /** The room wired to this output. */
  room: T;
}

/**
 * Lay the rooms of one controller out on a strip of outputs, in output order.
 *
 * Only outputs wired to a room are included. An unused output says nothing about the heating,
 * and the entities do not tell how many outputs the controller has.
 */
export function buildStrip<T>(rooms: { room: T; channels: number[] }[]): StripCell<T>[] {
  const byChannel = new Map<number, T>();
  for (const { room, channels } of rooms) {
    for (const channel of channels) byChannel.set(channel, room);
  }
  return [...byChannel]
    .sort(([a], [b]) => a - b)
    .map(([channel, room]) => ({ channel, room }));
}
