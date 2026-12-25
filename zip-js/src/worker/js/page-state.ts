// The per-realm worker, timer and shared-client maps.
import type { SharedWorkerPortRecord, WorkerRecord, WorkerTimer } from './page-types';

export var workers = new Map<unknown, WorkerRecord>();
export var timers = new Map<unknown, WorkerTimer>();
export var sharedClients = new Map<number, SharedWorkerPortRecord>();

export function workerTarget(worker: WorkerRecord): WorkerRecord | SharedWorkerPortRecord {
  return worker.__zipPort !== undefined ? worker.__zipPort : worker;
}
