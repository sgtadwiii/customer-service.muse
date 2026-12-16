// Enkripsi end-to-end untuk chat pribadi (@username).
//
// Cara kerja: tiap username membuat pasangan kunci ECDH P-256 di
// browser ini. Kunci PRIVAT tidak pernah meninggalkan browser
// (localStorage), kunci PUBLIK diterbitkan di cs_profiles.public_key.
// Dua peserta menurunkan kunci bersama yang sama (ECDH), lalu isi
// pesan dienkripsi AES-GCM 256 di browser pengirim sebelum dikirim
// ke Supabase. Server dan admin hanya melihat ciphertext, jadi admin
// TIDAK bisa membaca chat pribadi terenkripsi. Itu memang sifat
// enkripsi end-to-end sejati; tidak ada pintu belakang.
//
// Batas jujur:
// - Room grup dan chat anonymous TIDAK terenkripsi end-to-end agar
//   admin bisa memoderasi; keterangan ini ditampilkan ke pengguna.
// - Metadata (siapa chat dengan siapa, jam, tanda dibaca, reaksi)
//   tetap terlihat server.
// - Kunci privat terikat browser ini. Pindah browser/HP atau hapus
//   data browser = pesan lama tidak bisa dibuka lagi.
// - Profil username saat ini klaim demo tanpa kata sandi, jadi kunci
//   publik bisa diganti orang yang mengklaim username sama. Untuk
//   produksi gunakan Supabase Auth + verifikasi kunci.

const PREFIX = "e2e:v1:";

function privateKeyStorageKey(username: string) {
  return `muse-e2e-private-${username}`;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function subtle(): SubtleCrypto {
  if (!crypto?.subtle) {
    throw new Error("Browser ini tidak mendukung enkripsi (butuh HTTPS).");
  }
  return crypto.subtle;
}

export function isEncryptedValue(value: string | null | undefined): boolean {
  return Boolean(value && value.startsWith(PREFIX));
}

/**
 * Pastikan username ini punya pasangan kunci di browser ini.
 * Mengembalikan kunci publik (JSON JWK) untuk diterbitkan ke profil.
 */
export async function ensureE2EKeyPair(username: string): Promise<string> {
  const stored = localStorage.getItem(privateKeyStorageKey(username));
  if (stored) {
    const parsed = JSON.parse(stored) as { privateJwk: JsonWebKey; publicJwk: JsonWebKey };
    return JSON.stringify(parsed.publicJwk);
  }
  const pair = await subtle().generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey"],
  );
  const privateJwk = await subtle().exportKey("jwk", pair.privateKey);
  const publicJwk = await subtle().exportKey("jwk", pair.publicKey);
  localStorage.setItem(
    privateKeyStorageKey(username),
    JSON.stringify({ privateJwk, publicJwk }),
  );
  return JSON.stringify(publicJwk);
}

async function sharedAesKey(
  myUsername: string,
  peerPublicKeyJson: string,
): Promise<CryptoKey> {
  const stored = localStorage.getItem(privateKeyStorageKey(myUsername));
  if (!stored) throw new Error("Kunci enkripsi di browser ini belum dibuat.");
  const { privateJwk } = JSON.parse(stored) as { privateJwk: JsonWebKey };
  const privateKey = await subtle().importKey(
    "jwk",
    privateJwk,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    ["deriveKey"],
  );
  const peerPublicKey = await subtle().importKey(
    "jwk",
    JSON.parse(peerPublicKeyJson) as JsonWebKey,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  return subtle().deriveKey(
    { name: "ECDH", public: peerPublicKey },
    privateKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Enkripsi teks/data URL untuk lawan chat pribadi. */
export async function encryptForPeer(
  myUsername: string,
  peerPublicKeyJson: string,
  plaintext: string,
): Promise<string> {
  const key = await sharedAesKey(myUsername, peerPublicKeyJson);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await subtle().encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `${PREFIX}${bytesToBase64Url(iv)}:${bytesToBase64Url(new Uint8Array(cipher))}`;
}

/** Dekripsi nilai hasil encryptForPeer. Nilai biasa dikembalikan apa adanya. */
export async function decryptFromPeer(
  myUsername: string,
  peerPublicKeyJson: string,
  value: string,
): Promise<string> {
  if (!isEncryptedValue(value)) return value;
  const [, , ivPart, cipherPart] = value.split(":");
  const key = await sharedAesKey(myUsername, peerPublicKeyJson);
  const plain = await subtle().decrypt(
    { name: "AES-GCM", iv: base64UrlToBytes(ivPart) as BufferSource },
    key,
    base64UrlToBytes(cipherPart) as BufferSource,
  );
  return new TextDecoder().decode(plain);
}
