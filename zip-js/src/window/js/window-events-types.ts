export interface ListenerObject {
  handleEvent?: (event: unknown) => void;
}
export interface WindowProxyState {
  __zipWindowId?: number;
  __zipPopupReferrer?: string;
  __zipPopupPolicy?: string;
  __zipWindowName?: unknown;
  __zipWindowOpener?: unknown;
  __zipDocument?: unknown;
  __zipOnMessage?: unknown;
  __zipOnload?: unknown;
  __zipClosed?: boolean;
  closed?: boolean;
  document?: Document | null;
  [key: string]: unknown;
}
