// Web Crypto envelope format v1. All byte strings in persistent storage are Base64.
const utf8 = new TextEncoder();
const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' };
const aes = { name: 'AES-GCM', length: 256 };
const iterations = 600000;

function encode(bytes) {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < view.length; i += 8192) binary += String.fromCharCode(...view.subarray(i, i + 8192));
  return btoa(binary);
}
function decode(text) { return Uint8Array.from(atob(text), ch => ch.charCodeAt(0)); }
function gcm(iv, context) {
  return { name: 'AES-GCM', iv, additionalData: utf8.encode(JSON.stringify(['privacy-ledger', 1, ...context])), tagLength: 128 };
}

async function passwordKey(password, salt) {
  const material = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveBits']);
  return encode(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: decode(salt), iterations }, material, 256));
}
async function wrappingKey(secret) {
  return crypto.subtle.importKey('raw', decode(secret), aes, false, ['wrapKey', 'unwrapKey']);
}
async function protectPrivateKey(key, publicKey, password) {
  const salt = encode(crypto.getRandomValues(new Uint8Array(16)));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const secret = await passwordKey(password, salt);
  const wrapped = await crypto.subtle.wrapKey('pkcs8', key, await wrappingKey(secret), gcm(iv, ['private', publicKey]));
  return { keys: { version: 1, publicKey, salt, iv: encode(iv), wrapped: encode(wrapped) }, secret };
}
export async function createKeys(password) {
  const pair = await crypto.subtle.generateKey({ ...rsa, modulusLength: 3072, publicExponent: new Uint8Array([1,0,1]) },
    true, ['wrapKey','unwrapKey']);
  return protectPrivateKey(pair.privateKey, encode(await crypto.subtle.exportKey('spki', pair.publicKey)), password);
}
export async function privateKey(keys, secret, extractable = false) {
  if (keys.version !== 1) throw Error('Unsupported ledger encryption version.');
  return crypto.subtle.unwrapKey('pkcs8', decode(keys.wrapped), await wrappingKey(secret),
    gcm(decode(keys.iv), ['private', keys.publicKey]), rsa, extractable, ['unwrapKey']);
}
async function openWithPassword(keys, password, extractable = false) {
  if (typeof password !== 'string' || !password) throw Error('Enter your ledger password.');
  const secret = await passwordKey(password, keys.salt);
  try { return { secret, key: await privateKey(keys, secret, extractable) }; }
  catch { throw Error('Could not unlock the ledger. Check your password.'); }
}
export async function verifyPassword(keys, password) {
  return (await openWithPassword(keys, password)).secret;
}
export async function rewrapPrivateKey(keys, currentPassword, newPassword) {
  const { key } = await openWithPassword(keys, currentPassword, true);
  const replacement = await protectPrivateKey(key, keys.publicKey, newPassword);
  await privateKey(replacement.keys, replacement.secret);
  return replacement.keys;
}
export async function publicKey(keys) {
  if (keys.version !== 1) throw Error('Unsupported ledger encryption version.');
  return crypto.subtle.importKey('spki', decode(keys.publicKey), rsa, false, ['wrapKey']);
}
export async function seal(key, context, value) {
  const dataKey = await crypto.subtle.generateKey(aes, true, ['encrypt','decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const [wrapped, ciphertext] = await Promise.all([
    crypto.subtle.wrapKey('raw', dataKey, key, rsa),
    crypto.subtle.encrypt(gcm(iv, context), dataKey, utf8.encode(JSON.stringify(value)))
  ]);
  return { iv: encode(iv), key: encode(wrapped), data: encode(ciphertext) };
}
export async function unseal(key, context, envelope) {
  const dataKey = await crypto.subtle.unwrapKey('raw', decode(envelope.key), key, rsa, aes, false, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt(gcm(decode(envelope.iv), context), dataKey, decode(envelope.data));
  return JSON.parse(new TextDecoder().decode(plaintext));
}
