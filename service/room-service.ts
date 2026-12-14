import type { IncomingMessage, Room, RoomSession } from '../models/room.ts';
import type { Snapshot } from '../shared/protocol.d.ts';

export interface RoomService {
  snapshot(state: Room): Snapshot;
  join(message: IncomingMessage): Promise<RoomSession>;
  dispatch(session: RoomSession, message: IncomingMessage, renewed: number, now: number): Promise<Room | null>;
  read(code: string): Promise<Room | null>;
}
