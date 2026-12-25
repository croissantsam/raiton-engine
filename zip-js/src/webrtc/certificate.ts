// `RTCCertificate` and `RTCPeerConnection.generateCertificate()`.
//
// Raiton has no TLS stack on the peer connection yet, so a certificate is a
// deterministic handle: it carries an expiry and a synthetic SHA-256 shaped
// fingerprint that appears in the offer SDP. It is not a real private key.
// The limit is recorded in `docs/conformance/gaps.md`.

import { domError, installGlobal } from './support';

export interface RtpDtlsFingerprint {
  algorithm: string;
  value: string;
}

interface CertificateState {
  expires: number;
  fingerprints: RtpDtlsFingerprint[];
  der: Uint8Array;
}

const STATES = new WeakMap<object, CertificateState>();

export class RTCCertificate {
  constructor(state?: CertificateState) {
    if (state === undefined) {
      throw new TypeError('Illegal constructor');
    }
    STATES.set(this, state);
  }

  get expires(): number {
    return STATES.get(this)?.expires ?? 0;
  }

  getFingerprints(): RtpDtlsFingerprint[] {
    const fingerprints = STATES.get(this)?.fingerprints ?? [];
    return fingerprints.map((fingerprint) => ({
      algorithm: fingerprint.algorithm,
      value: fingerprint.value,
    }));
  }

  static getSupportedAlgorithms(): Array<Record<string, unknown>> {
    return [
      { name: 'ECDSA', namedCurve: 'P-256' },
      { name: 'ECDSA', namedCurve: 'P-384' },
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      {
        name: 'RSA-PSS',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
    ];
  }
}

export function isCertificate(value: unknown): value is RTCCertificate {
  return value !== null && typeof value === 'object' && STATES.has(value);
}

export function certificateExpires(certificate: RTCCertificate): number {
  return STATES.get(certificate)?.expires ?? 0;
}

export function certificateFingerprints(certificate: RTCCertificate): RtpDtlsFingerprint[] {
  return certificate.getFingerprints();
}

// Returns a copy of the synthetic DER bytes of one certificate.
export function certificateDerBytes(certificate: RTCCertificate): ArrayBuffer {
  const der = STATES.get(certificate)?.der ?? new Uint8Array(0);
  const copy = new Uint8Array(der.length);
  copy.set(der);
  return copy.buffer;
}

let certificateCounter = 0;

function syntheticFingerprint(): RtpDtlsFingerprint {
  const bytes: string[] = [];
  let seed = (certificateCounter * 2654435761 + Date.now()) >>> 0;
  for (let index = 0; index < 32; index += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const mix = Math.floor(Math.random() * 256) ^ (seed & 0xff);
    bytes.push((mix & 0xff).toString(16).padStart(2, '0'));
  }
  return { algorithm: 'sha-256', value: bytes.join(':') };
}

function randomDer(): Uint8Array {
  const der = new Uint8Array(64);
  for (let index = 0; index < der.length; index += 1) {
    der[index] = Math.floor(Math.random() * 256);
  }
  return der;
}

export function makeCertificate(
  expires: number,
  der: Uint8Array = randomDer(),
  fingerprints: RtpDtlsFingerprint[] = [syntheticFingerprint()],
): RTCCertificate {
  certificateCounter += 1;
  return new RTCCertificate({ expires, fingerprints, der });
}

const DEFAULT_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

export function makeDefaultCertificate(): RTCCertificate {
  return makeCertificate(Date.now() + DEFAULT_LIFETIME_MS);
}

function convertExpires(raw: unknown): number | null {
  if (raw === undefined) return null;
  let number: number;
  try {
    number = Number(raw);
  } catch {
    throw new TypeError("Failed to execute 'generateCertificate': expires is not a number.");
  }
  if (!Number.isFinite(number) || number < 0 || Math.floor(number) !== number) {
    throw new TypeError("Failed to execute 'generateCertificate': expires is out of range.");
  }
  return number;
}

function algorithmSupported(algorithm: unknown): boolean {
  let name: string;
  let dict: Record<string, unknown> | null = null;
  if (typeof algorithm === 'string') {
    name = algorithm;
  } else if (algorithm !== null && typeof algorithm === 'object') {
    dict = algorithm as Record<string, unknown>;
    const rawName = dict['name'];
    if (typeof rawName !== 'string') return false;
    name = rawName;
  } else {
    return false;
  }
  if (name === 'ECDSA') {
    if (dict === null) return true;
    const curve = dict['namedCurve'];
    if (curve === undefined) return true;
    return curve === 'P-256' || curve === 'P-384';
  }
  if (name === 'RSASSA-PKCS1-v1_5' || name === 'RSA-PSS') {
    if (dict === null) return true;
    const modulus = dict['modulusLength'];
    if (modulus !== undefined && modulus !== 1024 && modulus !== 2048) return false;
    const hash = dict['hash'];
    if (hash !== undefined && hash !== 'SHA-256') return false;
    return true;
  }
  return false;
}

export function generateCertificateFor(algorithm: unknown): Promise<RTCCertificate> {
  return new Promise((resolve, reject) => {
    let expiresOffset: number | null;
    try {
      const dict =
        algorithm !== null && typeof algorithm === 'object'
          ? (algorithm as Record<string, unknown>)
          : null;
      expiresOffset = convertExpires(dict === null ? undefined : dict['expires']);
    } catch (error) {
      reject(error);
      return;
    }
    if (!algorithmSupported(algorithm)) {
      reject(
        domError(
          'NotSupportedError',
          "Failed to execute 'generateCertificate': the algorithm is not supported.",
        ),
      );
      return;
    }
    const lifetime = expiresOffset === null ? DEFAULT_LIFETIME_MS : expiresOffset;
    const der = randomDer();
    const expires = Date.now() + lifetime;
    const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
    if (subtle !== undefined) {
      void subtle
        .digest('SHA-256', der.slice())
        .then((hash) => {
          const bytes = Array.from(new Uint8Array(hash))
            .map((byte) => byte.toString(16).padStart(2, '0'))
            .join(':');
          resolve(makeCertificate(expires, der, [{ algorithm: 'sha-256', value: bytes }]));
        })
        .catch(() => {
          resolve(makeCertificate(expires, der));
        });
    } else {
      resolve(makeCertificate(expires, der));
    }
  });
}

export function installCertificate(): void {
  installGlobal('RTCCertificate', RTCCertificate);
}
