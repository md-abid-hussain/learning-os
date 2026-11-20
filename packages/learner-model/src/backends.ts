import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { openDexieStorage } from "./dexie";
import { MemoryEventStore, MemorySnapshotStore } from "./memory";
import type { EventStore, SnapshotStore } from "./storage";

export interface Backend {
  name: string;
  create(): { events: EventStore; snapshots: SnapshotStore };
}

let dbCounter = 0;

/** Both storage implementations, so every storage test runs against memory and against IndexedDB. */
export const backends: Backend[] = [
  {
    name: "in-memory",
    create: () => ({ events: new MemoryEventStore(), snapshots: new MemorySnapshotStore() }),
  },
  {
    name: "IndexedDB (Dexie)",
    create: () => {
      dbCounter += 1;
      const { events, snapshots } = openDexieStorage(`test-db-${dbCounter}`, {
        indexedDB: new IDBFactory(),
        IDBKeyRange,
      });
      return { events, snapshots };
    },
  },
];
