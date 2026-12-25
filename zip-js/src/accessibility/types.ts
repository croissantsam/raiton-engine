// Shared types for the computed-role and accessible-name helpers.

import type { El, ElList } from '../shared/dom-types';

export type { El, ElList };

export interface Relocations {
  map: Map<El, El[]>;
  relocated: El[];
}

export interface NameCtx {
  referenced: boolean;
  visited: El[];
  chain: El[];
  content: boolean;
  skip?: El | null | undefined;
  includeHidden?: boolean | undefined;
  excludeActions?: El[] | undefined;
  relocations?: Relocations | undefined;
  relocated?: El[] | undefined;
}
