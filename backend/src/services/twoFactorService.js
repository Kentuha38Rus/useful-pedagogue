const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const redis = require('../config/redis');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;
const CHALLENGE_TTL_SECONDS = 300;
const MAX_ATTEMPTS = 5;
const ATTEMPT_TTL_SECONDS = 900;

const base32Encode = (buffer) => {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
};

const base32Decode = (input) => {
  const clean = String(input).toUpperCase().replace(/=+$/g, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error('Invalid base32 secret');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
};

const generateSecret = () => base32Encode(crypto.randomBytes(20));

const hotp = (secret, counter) => {
  const key = base32Decode(secret);
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buffer.writeUInt32BE(counter >>> 0, 4);
  const digest = crypto.createHmac('sha1', key).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
};

const generateTotp = (secret, time = Date.now()) => {
  const counter = Math.floor(time / 1000 / STEP_SECONDS);
  return hotp(secret, counter);
};

const safeEqual = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
};

const verifyTotp = (secret, token, window = 1) => {
  const normalized = String(token || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  const counter = Math.floor(Date.now() / 1000 / STEP_SECONDS);
  for (let offset = -window; offset <= window; offset += 1) {
    if (safeEqual(hotp(secret, counter + offset), normalized)) return true;
  }
  return false;
};

const getEncryptionKey = () => {
  const raw = process.env.TWO_FACTOR_ENCRYPTION_KEY;
  if (!raw) throw new Error('TWO_FACTOR_ENCRYPTION_KEY is not set');
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error('TWO_FACTOR_ENCRYPTION_KEY must be 32 bytes (base64)');
  return key;
};

const isEncryptionConfigured = () => {
  try {
    getEncryptionKey();
    return true;
  } catch (_) {
    return false;
  }
};

const encryptSecret = (secret) => {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(secret), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join(':');
};

const decryptSecret = (payload) => {
  const parts = String(payload || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Invalid encrypted 2FA secret');
  const key = getEncryptionKey();
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const encrypted = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
};

const keyUri = (secret, accountName) => {
  const issuer = 'Juurnal';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName || 'admin')}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
};

const generateRecoveryCodes = (count = 10) => {
  return Array.from({ length: count }, () => {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
};

const hashRecoveryCodes = async (codes) =>
  Promise.all(codes.map((code) => bcrypt.hash(normalizeRecoveryCode(code), 10)));

const normalizeRecoveryCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const verifyRecoveryCode = async (user, code) => {
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) return false;
  const hashes = Array.isArray(user.twoFactorRecoveryCodes) ? user.twoFactorRecoveryCodes : [];
  for (let index = 0; index < hashes.length; index += 1) {
    if (await bcrypt.compare(normalized, hashes[index])) {
      const remaining = hashes.slice(0, index).concat(hashes.slice(index + 1));
      await user.update({ twoFactorRecoveryCodes: remaining });
      return true;
    }
  }
  return false;
};

const challengeKey = (token) => `2fa:challenge:${token}`;

const createChallenge = async (data) => {
  const token = crypto.randomBytes(32).toString('hex');
  await redis.set(challengeKey(token), JSON.stringify(data), { EX: CHALLENGE_TTL_SECONDS });
  return token;
};

const getChallenge = async (token) => {
  if (!token) return null;
  const raw = await redis.get(challengeKey(token));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
};

const updateChallenge = async (token, data) => {
  await redis.set(challengeKey(token), JSON.stringify(data), { EX: CHALLENGE_TTL_SECONDS });
};

const deleteChallenge = async (token) => {
  if (token) await redis.del(challengeKey(token));
};

const attemptsKey = (userId) => `2fa:attempts:${userId}`;

const checkRateLimit = async (userId) => {
  const raw = await redis.get(attemptsKey(userId));
  return Number(raw || 0) < MAX_ATTEMPTS;
};

const incrementAttempts = async (userId) => {
  const key = attemptsKey(userId);
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, ATTEMPT_TTL_SECONDS);
  return count;
};

const resetAttempts = async (userId) => {
  await redis.del(attemptsKey(userId));
};

module.exports = {
  generateSecret,
  generateTotp,
  verifyTotp,
  keyUri,
  generateRecoveryCodes,
  hashRecoveryCodes,
  verifyRecoveryCode,
  encryptSecret,
  decryptSecret,
  isEncryptionConfigured,
  createChallenge,
  getChallenge,
  updateChallenge,
  deleteChallenge,
  checkRateLimit,
  incrementAttempts,
  resetAttempts,
};
