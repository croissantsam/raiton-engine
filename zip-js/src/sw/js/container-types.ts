// Shared data types of the ServiceWorkerContainer module.

export interface PreloadState {
  enabled: boolean;
  headerValue: string;
}
export interface WorkerData {
  key: number;
  realmId: number;
  scriptURL: string;
  state: string;
  scope: string;
  skipWaiting: boolean;
  record: RegistrationData;
  skipWaiters: Array<() => void>;
  pendingSend?: number;
}
export interface RegistrationData {
  scope: string;
  scriptURL: string;
  updateViaCache: string;
  installing: WorkerData | null;
  waiting: WorkerData | null;
  active: WorkerData | null;
  preloadState: PreloadState;
  unregistered: boolean;
  hadActive: boolean;
}
export interface RealmHook {
  isDocument: boolean;
  documentUrl: string;
  clientMessage: (message: unknown, ports: unknown[], senderKey?: number) => void;
  workerState: (data: WorkerData, oldState: string) => void;
  updateFound: (record: RegistrationData) => void;
  registrationActivated: (record: RegistrationData, data: WorkerData) => void;
  readyActive: (record: RegistrationData, data: WorkerData) => void;
  claim: (data: WorkerData, record: RegistrationData) => void;
  controllerSwap: (record: RegistrationData, previous: WorkerData, next: WorkerData) => void;
  hasControllee?: (scope: string) => boolean;
}
export interface RegistryData {
  records: Record<string, RegistrationData>;
  scopes: string[];
  workers: Record<string, WorkerData>;
  realmKeys: Record<string, number>;
  nextKey: number;
  nextClient: number;
  realms: RealmHook[];
  clientHooks: Record<string, RealmHook>;
  postToWorker?: (
    id: number,
    data: unknown,
    transfer: unknown,
    ports: unknown[],
    client: number,
  ) => void;
  scheduleTask?: (callback: () => void, delay: number) => unknown;
}
export interface SwHost {
  __zipSwRegistry?: RegistryData;
  __zipSwCreate?: (
    url: string,
    pageHref: string,
    scopeHref: string,
    key: number,
    topLevel: boolean,
  ) => number;
  __zipWorkerTopLevel?: boolean;
  __zipSwDispatch?: (id: number, kind: string) => boolean;
  __zipSwPending?: (id: number) => number;
  __zipSwAllowedScope?: (url: string, referrer: string) => string | null;
  __zipWorkerPostToWorker?: (
    id: number,
    data: unknown,
    transfer: unknown,
    ports: unknown[],
    client: number,
  ) => void;
  __zipWorkerService?: boolean;
  __zipWorkerUrl?: string;
  __zipSwScope?: string;
  __zipSwWorkerId?: number;
  __zipSwWorkerKey?: number;
  __zipSwInternal?: unknown;
}
