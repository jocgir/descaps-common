// A software authenticator for the tests: it makes passkeys and answers challenges as a phone would, or wrongly on
// demand (another origin or rp.id, nobody verified, a counter that goes back…).
import type { PasskeyCreation, PasskeyRequest } from '../accounts/index.ts';

type Bytes = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder();
export const b64u = (u: Uint8Array | ArrayBuffer): string => Buffer.from(u as Uint8Array).toString('base64url');
export const unb64u = (s: string): Bytes => new Uint8Array(Buffer.from(s, 'base64url'));
const join = (...p: Uint8Array[]): Bytes => new Uint8Array(Buffer.concat(p));
const sha = async (u: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest('SHA-256', u));

type Cbor = number | string | Uint8Array | Map<number | string, Cbor> | Cbor[];
/** Just enough CBOR to write an attestation. */
function cbor(x: Cbor): Bytes {
  const head = (major: number, n: number): Uint8Array =>
    n < 24
      ? Uint8Array.of((major << 5) | n)
      : n < 256
        ? Uint8Array.of((major << 5) | 24, n)
        : Uint8Array.of((major << 5) | 25, n >> 8, n & 255);
  if (typeof x === 'number') return join(x < 0 ? head(1, -1 - x) : head(0, x));
  if (typeof x === 'string') return join(head(3, enc.encode(x).length), enc.encode(x));
  if (x instanceof Uint8Array) return join(head(2, x.length), x);
  if (Array.isArray(x)) return join(head(4, x.length), ...x.map(cbor));
  return join(head(5, x.size), ...[...x].flatMap(([k, v]) => [cbor(k), cbor(v)]));
}
/** An ECDSA signature as authenticators write it (DER), from WebCrypto's (r then s). */
function der(raw: Uint8Array): Bytes {
  const int = (n: Uint8Array): Uint8Array => {
    let i = 0;
    while (i < n.length - 1 && !n[i]) i++;
    const v = n[i] & 128 ? join(Uint8Array.of(0), n.slice(i)) : n.slice(i);
    return join(Uint8Array.of(2, v.length), v);
  };
  const body = join(int(raw.slice(0, 32)), int(raw.slice(32)));
  return join(Uint8Array.of(48, body.length), body);
}

/** What an answer may get wrong. */
export interface Twist {
  origin?: string;
  rpId?: string;
  challenge?: string;
  type?: string;
  verified?: boolean;
  present?: boolean;
  crossOrigin?: boolean;
  counter?: number;
  userHandle?: string;
  /** Another passkey's id, with this one's signature. */
  id?: string;
  /** It can be synced; it is synced; the model it says it is. */
  syncable?: boolean;
  synced?: boolean;
  aaguid?: string;
  /** Where it says it is: this very device, or another (a security key, a phone). */
  attachment?: 'platform' | 'cross-platform';
  fmt?: string;
  attStmt?: Map<string, Cbor>;
}
export interface Passkey {
  id: string;
  user: string;
  keys: CryptoKeyPair;
  counter: number;
}

export class Authenticator {
  passkeys: Passkey[] = [];
  origin: string;
  /** Counts its signatures (a security key), or always says 0 (a synced passkey). */
  counts: boolean;
  constructor(origin: string, counts = false) {
    this.origin = origin;
    this.counts = counts;
  }
  private client(type: string, challenge: string, t: Twist): Bytes {
    return enc.encode(
      JSON.stringify({
        type: t.type ?? type,
        challenge: t.challenge ?? challenge,
        origin: t.origin ?? this.origin,
        crossOrigin: t.crossOrigin ?? false,
      }),
    );
  }
  private async data(rpId: string, counter: number, t: Twist, more: Uint8Array = new Uint8Array()): Promise<Bytes> {
    const flags =
      (t.present === false ? 0 : 1) | (t.verified === false ? 0 : 4) | (t.syncable ? 8 : 0) | (t.synced ? 16 : 0) | (more.length ? 64 : 0);
    const n = Buffer.alloc(4);
    n.writeUInt32BE(counter);
    return join(await sha(enc.encode(t.rpId ?? rpId)), Uint8Array.of(flags), n, more);
  }
  async create(o: PasskeyCreation, t: Twist = {}) {
    const keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const id = crypto.getRandomValues(new Uint8Array(20)),
      raw = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer);
    const cose = cbor(
      new Map<number, Cbor>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, raw.slice(1, 33)],
        [-3, raw.slice(33)],
      ]),
    );
    const key: Passkey = { id: t.id ?? b64u(id), user: o.user.id, keys, counter: this.counts ? 1 : 0 };
    const idBytes = unb64u(key.id);
    const authData = await this.data(
      o.rp.id,
      key.counter,
      t,
      join(
        new Uint8Array(Buffer.from((t.aaguid ?? '0'.repeat(32)).replaceAll('-', ''), 'hex')),
        Uint8Array.of(idBytes.length >> 8, idBytes.length & 255),
        idBytes,
        cose,
      ),
    );
    const attestation = cbor(
      new Map<string, Cbor>([
        ['fmt', t.fmt ?? 'none'],
        ['attStmt', t.attStmt ?? new Map()],
        ['authData', authData],
      ]),
    );
    this.passkeys.push(key);
    return {
      id: key.id,
      rawId: key.id,
      type: 'public-key',
      clientExtensionResults: {},
      authenticatorAttachment: t.attachment ?? ('platform' as const),
      response: {
        clientDataJSON: b64u(this.client('webauthn.create', o.challenge, t)),
        attestationObject: b64u(attestation),
        transports: ['internal', 'hybrid'],
      },
    };
  }
  async get(o: PasskeyRequest, t: Twist = {}, key: Passkey = this.passkeys[0]) {
    if (this.counts) key.counter++;
    const client = this.client('webauthn.get', o.challenge, t),
      authData = await this.data(o.rpId, t.counter ?? key.counter, t);
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.keys.privateKey, join(authData, await sha(client)));
    const id = t.id ?? key.id;
    return {
      id,
      rawId: id,
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64u(client),
        authenticatorData: b64u(authData),
        signature: b64u(der(new Uint8Array(signature))),
        userHandle: t.userHandle ?? key.user,
      },
    };
  }
}
