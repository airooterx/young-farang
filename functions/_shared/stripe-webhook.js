const SIGNATURE_TOLERANCE_SECONDS = 300;
const encoder = new TextEncoder();

function decodeHex(value) {
  if (!/^[\da-f]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left[index] ^ right[index];
  }
  return mismatch === 0;
}

export async function verifyStripeSignature(payload, signatureHeader, secret) {
  if (!signatureHeader) return false;

  let timestamp;
  const signatures = [];
  for (const component of signatureHeader.split(",")) {
    const [key, value] = component.split("=", 2);
    if (key === "t" && timestamp === undefined) timestamp = value;
    if (key === "v1" && value) signatures.push(value);
  }

  const timestampSeconds = Number(timestamp);
  if (
    !timestamp ||
    !Number.isSafeInteger(timestampSeconds) ||
    Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds) > SIGNATURE_TOLERANCE_SECONDS ||
    signatures.length === 0
  ) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${payload}`)),
  );

  return signatures.some((signature) => {
    const candidate = decodeHex(signature);
    return candidate !== null && constantTimeEqual(expected, candidate);
  });
}
