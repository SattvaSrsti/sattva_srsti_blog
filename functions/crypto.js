const crypto = require('crypto');
const admin = require('firebase-admin');

let cachedOpenAiKey = null;

function ensureAdmin() {
  if (!admin.apps.length) {
    admin.initializeApp();
  }
}

function firestore() {
  ensureAdmin();
  return admin.firestore();
}

/** Matches Flutter Encrypt + main app functions — AES-256-CBC, base64 key/iv/ciphertext. */
function decryptAes256Cbc(cipherBase64, base64Key, base64Iv) {
  if (!cipherBase64) {
    return '';
  }
  const key = Buffer.from(base64Key, 'base64');
  const iv = Buffer.from(base64Iv, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  let plain = decipher.update(cipherBase64, 'base64', 'utf8');
  plain += decipher.final('utf8');
  return plain;
}

/**
 * OpenAI API key: admin_secrets/keys.oKey (admin-only in rules), falling back
 * to the legacy admin/dummy.oKey. Encrypted with b + iv; admin_secrets/keys
 * may carry its own b and iv, else those from admin/dummy are used.
 * admin/dummy is readable by every signed-in app user, so secrets move out.
 */
async function getOpenAiApiKeyFromFirestore() {
  if (cachedOpenAiKey) {
    return cachedOpenAiKey;
  }

  const db = firestore();
  const [legacySnap, secretsSnap] = await Promise.all([
    db.collection('admin').doc('dummy').get(),
    db.collection('admin_secrets').doc('keys').get(),
  ]);
  const data = {
    ...(legacySnap.exists ? legacySnap.data() : {}),
    ...(secretsSnap.exists ? secretsSnap.data() : {}),
  };
  const baseKey = data.b;
  const ivKey = data.iv;
  const encryptedOpenAiKey = data.oKey;

  if (!baseKey || !ivKey || !encryptedOpenAiKey) {
    throw new Error('admin_secrets/keys (or admin/dummy) must contain b, iv, and oKey');
  }

  const apiKey = decryptAes256Cbc(encryptedOpenAiKey, baseKey, ivKey);
  if (!apiKey) {
    throw new Error('Could not decrypt oKey');
  }

  cachedOpenAiKey = apiKey;
  return cachedOpenAiKey;
}

module.exports = {
  decryptAes256Cbc,
  getOpenAiApiKeyFromFirestore,
};
