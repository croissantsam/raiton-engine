// Shared parsing helpers for the minimal RTCPeerConnection.
import type { SessionDescription } from './sdp';

export const DIRECTIONS = new Set(['sendrecv', 'sendonly', 'recvonly', 'inactive']);

export interface IdentityProviderConfig {
  provider: string;
  protocol: string;
  usernameHint: string | null;
  peerIdentity: string | null;
}

export function readDescription(value: unknown, operation: string): SessionDescription {
  if (value === null || typeof value !== 'object') {
    throw new TypeError(
      `Failed to execute '${operation}' on 'RTCPeerConnection': the description is not a dictionary.`,
    );
  }
  const dict = value as Record<string, unknown>;
  const rawType = dict['type'];
  if (
    rawType !== 'offer' &&
    rawType !== 'answer' &&
    rawType !== 'pranswer' &&
    rawType !== 'rollback'
  ) {
    throw new TypeError(
      `Failed to execute '${operation}' on 'RTCPeerConnection': the description type is not valid.`,
    );
  }
  const rawSdp = dict['sdp'];
  const sdp = rawSdp === undefined ? '' : String(rawSdp);
  return { type: rawType, sdp };
}

export function readDictionary(value: unknown, member: string): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object') {
    throw new TypeError(
      `Failed to convert the '${member}' dictionary: the value is not a dictionary.`,
    );
  }
  return value as Record<string, unknown>;
}
