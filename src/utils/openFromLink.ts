// Open a diagram that another page hands over in the link:
//
//   https://skhella.github.io/bpmn2dexpi/#bpmn=<payload>
//
// <payload> is the BPMN XML, compressed with raw DEFLATE (RFC 1951) and
// written in base64url without padding. In Python:
//
//   base64.urlsafe_b64encode(zlib.compress(xml, 9, wbits=-15)).rstrip(b"=")
//
// The diagram travels in the fragment (after '#'), which the browser never
// sends to the server: the app stays client-side, as with a file import.
// The app removes the fragment once the diagram is loaded, so a reload does
// not import it again and the address bar no longer carries it.

export const LINK_PARAM = 'bpmn';

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** The fragment payload for a BPMN XML string (the inverse of {@link diagramFromHash}). */
export async function diagramToPayload(xml: string): Promise<string> {
  const packed = await pipe(new TextEncoder().encode(xml), new CompressionStream('deflate-raw'));
  return toBase64Url(packed);
}

/**
 * The BPMN XML a location hash carries, or null when it carries none.
 * Throws when the hash names a diagram that cannot be read.
 */
export async function diagramFromHash(hash: string): Promise<string | null> {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const payload = params.get(LINK_PARAM);
  if (!payload) return null;
  let xml: string;
  try {
    const bytes = await pipe(fromBase64Url(payload.trim()), new DecompressionStream('deflate-raw'));
    xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('the link does not hold a readable diagram (expected raw DEFLATE in base64url)');
  }
  if (!/<(\w+:)?definitions[\s>]/.test(xml)) {
    throw new Error('the link holds no BPMN definitions');
  }
  return xml;
}
