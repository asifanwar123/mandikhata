import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  connectMongoDB,
  getMongoDb,
  getMongoStatus,
  isMongoConfigured,
  sanitizeForMongo,
} from './db/mongodb.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distPath = path.join(rootDir, 'dist');
const indexHtmlPath = path.join(distPath, 'index.html');

let cachedDbSessionSecret = null;
let ephemeralSessionSecret = null;
let sessionSecretPromise = null;

async function getSessionSecret() {
  const envSecret = process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim();
  if (envSecret) {
    return envSecret;
  }
  if (cachedDbSessionSecret) {
    return cachedDbSessionSecret;
  }
  if (sessionSecretPromise) {
    return sessionSecretPromise;
  }

  sessionSecretPromise = (async () => {
    try {
      const db = await getMongoDb();
      if (db) {
        const col = db.collection('app_config');
        const existing = await col.findOne({ key: 'session_secret' });
        if (existing && typeof existing.secret === 'string' && existing.secret.length >= 32) {
          cachedDbSessionSecret = existing.secret;
          return cachedDbSessionSecret;
        }
        const generated = crypto.randomBytes(32).toString('hex');
        try {
          await col.insertOne({
            key: 'session_secret',
            secret: generated,
            createdAt: new Date(),
          });
          cachedDbSessionSecret = generated;
          return cachedDbSessionSecret;
        } catch (err) {
          if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
            const raced = await col.findOne({ key: 'session_secret' });
            if (raced && typeof raced.secret === 'string' && raced.secret.length >= 32) {
              cachedDbSessionSecret = raced.secret;
              return cachedDbSessionSecret;
            }
          }
        }
      }
    } catch (err) {
      console.error('Failed to load/persist session secret:', err);
    }

    if (!ephemeralSessionSecret) {
      ephemeralSessionSecret = crypto.randomBytes(32).toString('hex');
    }
    return ephemeralSessionSecret;
  })();

  try {
    return await sessionSecretPromise;
  } finally {
    sessionSecretPromise = null;
  }
}

let claimedAdminCredential = null;

function hashSecret(secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(secret, storedHash) {
  if (typeof secret !== 'string' || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(secret, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function verifyPlainTimingSafe(input, expected) {
  if (typeof input !== 'string' || typeof expected !== 'string') return false;
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

async function signSessionToken(payload) {
  const secret = await getSessionSecret();
  const fullPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7, // 7 days
  };
  const data = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

async function verifySessionToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) {
    return null;
  }
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const secret = await getSessionSecret();
  const expectedSig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getEnvAdminUsername() {
  return (process.env.ADMIN_USERNAME || 'Admin').trim() || 'Admin';
}

function getEnvAdminPasscode() {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function getEnvMasterPin() {
  return (process.env.MASTER_PIN || '').trim();
}

async function getAdminConfig() {
  const db = await getMongoDb();
  if (db) {
    const doc = await db.collection('app_config').findOne({ key: 'admin_credential' });
    if (doc && typeof doc.passwordHash === 'string') {
      claimedAdminCredential = {
        username: typeof doc.username === 'string' && doc.username.trim() ? doc.username.trim() : getEnvAdminUsername(),
        usernameLower: (typeof doc.username === 'string' && doc.username.trim() ? doc.username.trim() : getEnvAdminUsername()).toLowerCase(),
        passwordHash: doc.passwordHash,
        masterPinHash: typeof doc.masterPinHash === 'string' ? doc.masterPinHash : doc.passwordHash,
      };
      return {
        configured: true,
        source: 'mongodb',
        ...claimedAdminCredential,
      };
    }
  }

  if (claimedAdminCredential) {
    return {
      configured: true,
      source: 'memory',
      ...claimedAdminCredential,
    };
  }

  const envPass = getEnvAdminPasscode();
  const envMasterPin = getEnvMasterPin();
  if (envPass || envMasterPin) {
    const username = getEnvAdminUsername();
    return {
      configured: true,
      source: 'env',
      username,
      usernameLower: username.toLowerCase(),
      passwordHash: null,
      masterPinHash: null,
    };
  }

  return {
    configured: false,
    source: 'none',
    username: getEnvAdminUsername(),
    usernameLower: getEnvAdminUsername().toLowerCase(),
    passwordHash: null,
    masterPinHash: null,
  };
}

function isAdminUsernameMatch(cleanUser, cfg) {
  const lower = cleanUser.toLowerCase();
  if (lower === cfg.usernameLower) return true;
  if (cfg.usernameLower === 'admin' && cleanUser === 'ایڈمن') return true;
  return false;
}

async function verifyAdminPasscode(passcode, existingCfg = null) {
  if (typeof passcode !== 'string' || !passcode.trim()) return false;
  const clean = passcode.trim();
  const cfg = existingCfg || (await getAdminConfig());

  if (cfg.passwordHash) {
    return verifySecret(clean, cfg.passwordHash);
  }

  const envPass = getEnvAdminPasscode();
  if (envPass) {
    return verifyPlainTimingSafe(clean, envPass);
  }
  return false;
}

async function verifyMasterPin(pin, existingCfg = null) {
  if (typeof pin !== 'string' || !pin.trim()) return false;
  const clean = pin.trim();
  const cfg = existingCfg || (await getAdminConfig());

  if (cfg.masterPinHash) {
    if (verifySecret(clean, cfg.masterPinHash)) return true;
  }

  const envPin = getEnvMasterPin();
  if (envPin) {
    if (verifyPlainTimingSafe(clean, envPin)) return true;
  }

  // Fallback to admin login passcode if no distinct Master PIN was set
  return verifyAdminPasscode(clean, cfg);
}

/** @param {any} req @param {any} res @param {any} next */
async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const token = authHeader.slice(7).trim();
    const decoded = await verifySessionToken(token);
    if (!decoded) {
      return res.status(401).json({ error: 'Invalid or expired session token' });
    }
    req.auth = decoded;
    return next();
  } catch (err) {
    console.error('Auth verification error:', err);
    return res.status(500).json({ error: 'Session verification failed' });
  }
}

const TENANT_KEY_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const ALLOWED_STATE_KEYS = [
  'accounts',
  'invoices',
  'purchases',
  'receipts',
  'payments',
  'expenses',
  'journals',
  'reminders',
  'settings',
];

function isAuthorizedForTenantKey(auth, tenantKey) {
  if (!auth) return false;
  if (auth.role === 'superadmin') return true;
  if (auth.role === 'tenant' && typeof auth.tenantId === 'string' && auth.tenantId.length > 0) {
    return tenantKey === `tenant_${auth.tenantId}`;
  }
  return false;
}

async function ensureFrontendBuild() {
  if (fs.existsSync(indexHtmlPath)) {
    return;
  }
  console.log('dist/index.html not found. Building frontend with Vite...');
  const { build } = await import('vite');
  await build({
    root: rootDir,
    configFile: path.join(rootDir, 'vite.config.ts'),
  });
}

async function startServer() {
  if (isMongoConfigured()) {
    connectMongoDB()
      .then(() => getSessionSecret())
      .catch((err) => {
        console.error('Initial MongoDB connection attempt failed:', err);
      });
  }

  const useViteDev = process.env.USE_VITE_DEV === 'true';
  if (!useViteDev) {
    try {
      await ensureFrontendBuild();
    } catch (err) {
      console.error('Frontend build check failed:', err);
    }
  }

  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '5mb' }));

  const PORT = Number(process.env.PORT) || 3000;

  // Prevent CDN or browser caching of dynamic API auth/database endpoints
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Health & MongoDB connectivity check (never exposes MONGODB_URI)
  app.get('/api/health', async (_req, res) => {
    const mongo = await getMongoStatus();
    return res.status(200).json({
      ok: true,
      ...mongo,
    });
  });

  // Auth bootstrap status
  app.get('/api/auth/status', async (_req, res) => {
    const [adminCfg, mongo] = await Promise.all([getAdminConfig(), getMongoStatus()]);
    return res.status(200).json({
      adminConfigured: adminCfg.configured,
      envPasscodeConfigured: Boolean(getEnvAdminPasscode()),
      envMasterPinConfigured: Boolean(getEnvMasterPin()),
      mongoConfigured: mongo.configured,
      mongoConnected: mongo.connected,
      dbName: mongo.dbName,
    });
  });

  // First-run one-time admin passcode setup (locked once claimed or env var set)
  app.post('/api/auth/claim-admin', async (req, res) => {
    const { username, passcode, masterPin } = req.body || {};
    if (typeof passcode !== 'string' || passcode.trim().length < 4 || passcode.trim().length > 128) {
      return res.status(400).json({ error: 'Passcode must be between 4 and 128 characters.' });
    }

    const cfg = await getAdminConfig();
    if (cfg.configured) {
      return res.status(409).json({ error: 'Admin passcode is already configured.' });
    }

    const cleanUsername =
      typeof username === 'string' && username.trim().length >= 2 && username.trim().length <= 64
        ? username.trim()
        : getEnvAdminUsername();
    const cleanPass = passcode.trim();
    const cleanMasterPin =
      typeof masterPin === 'string' && masterPin.trim().length >= 4 && masterPin.trim().length <= 128
        ? masterPin.trim()
        : cleanPass;

    const passwordHash = hashSecret(cleanPass);
    const masterPinHash = hashSecret(cleanMasterPin);

    const db = await getMongoDb();
    if (db) {
      try {
        await db.collection('app_config').insertOne({
          key: 'admin_credential',
          username: cleanUsername,
          usernameLower: cleanUsername.toLowerCase(),
          passwordHash,
          masterPinHash,
          claimedAt: new Date(),
          updatedAt: new Date(),
        });
      } catch (err) {
        if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
          return res.status(409).json({ error: 'Admin passcode is already configured.' });
        }
        throw err;
      }
    }

    claimedAdminCredential = {
      username: cleanUsername,
      usernameLower: cleanUsername.toLowerCase(),
      passwordHash,
      masterPinHash,
    };
    const token = await signSessionToken({ role: 'superadmin', tenantId: '', username: cleanUsername });
    return res.status(200).json({
      ok: true,
      token,
      role: 'superadmin',
      tenantId: '',
      displayName: cleanUsername,
    });
  });

  // Update Admin Username, Password, and/or Master PIN (superadmin authenticated only)
  app.post('/api/auth/update-admin', requireAuth, async (req, res) => {
    if (req.auth?.role !== 'superadmin') {
      return res.status(403).json({ error: 'Superadmin access required.' });
    }

    const { currentSecret, newUsername, newPassword, newMasterPin } = req.body || {};
    if (typeof currentSecret !== 'string' || !currentSecret.trim()) {
      return res.status(400).json({ error: 'Current password or Master PIN is required.' });
    }

    const cfg = await getAdminConfig();
    if (!cfg.configured) {
      return res.status(403).json({ error: 'Admin credentials are not configured yet.', needsSetup: true });
    }

    const verified =
      (await verifyAdminPasscode(currentSecret, cfg)) ||
      (await verifyMasterPin(currentSecret, cfg));
    if (!verified) {
      return res.status(401).json({ error: 'Current password or Master PIN is incorrect.' });
    }

    const updatedUsername =
      typeof newUsername === 'string' && newUsername.trim().length >= 2 && newUsername.trim().length <= 64
        ? newUsername.trim()
        : cfg.username;

    let updatedPasswordHash = cfg.passwordHash;
    if (typeof newPassword === 'string' && newPassword.trim().length > 0) {
      if (newPassword.trim().length < 4 || newPassword.trim().length > 128) {
        return res.status(400).json({ error: 'New password must be between 4 and 128 characters.' });
      }
      updatedPasswordHash = hashSecret(newPassword.trim());
    } else if (!updatedPasswordHash) {
      const envPass = getEnvAdminPasscode();
      if (envPass) {
        updatedPasswordHash = hashSecret(envPass);
      } else {
        updatedPasswordHash = hashSecret(currentSecret.trim());
      }
    }

    let updatedMasterPinHash = cfg.masterPinHash;
    if (typeof newMasterPin === 'string' && newMasterPin.trim().length > 0) {
      if (newMasterPin.trim().length < 4 || newMasterPin.trim().length > 128) {
        return res.status(400).json({ error: 'New Master PIN must be between 4 and 128 characters.' });
      }
      updatedMasterPinHash = hashSecret(newMasterPin.trim());
    } else if (!updatedMasterPinHash) {
      const envPin = getEnvMasterPin();
      updatedMasterPinHash = envPin ? hashSecret(envPin) : updatedPasswordHash;
    }

    const db = await getMongoDb();
    if (db) {
      await db.collection('app_config').updateOne(
        { key: 'admin_credential' },
        {
          $set: {
            key: 'admin_credential',
            username: updatedUsername,
            usernameLower: updatedUsername.toLowerCase(),
            passwordHash: updatedPasswordHash,
            masterPinHash: updatedMasterPinHash,
            updatedAt: new Date(),
          },
        },
        { upsert: true }
      );
    }

    claimedAdminCredential = {
      username: updatedUsername,
      usernameLower: updatedUsername.toLowerCase(),
      passwordHash: updatedPasswordHash,
      masterPinHash: updatedMasterPinHash,
    };

    const token = await signSessionToken({ role: 'superadmin', tenantId: '', username: updatedUsername });
    return res.status(200).json({
      ok: true,
      token,
      username: updatedUsername,
    });
  });

  // Server-side login for Admin and MongoDB-backed tenants
  app.post('/api/auth/login', async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const cleanUser = username.trim();
    const cleanPass = password.trim();
    if (!cleanUser || !cleanPass) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const adminCfg = await getAdminConfig();
    if (isAdminUsernameMatch(cleanUser, adminCfg)) {
      if (!adminCfg.configured) {
        return res.status(403).json({
          error: 'Admin passcode not yet configured. Complete first-run setup.',
          needsSetup: true,
        });
      }
      const valid = await verifyAdminPasscode(cleanPass, adminCfg);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid admin credentials.' });
      }
      const token = await signSessionToken({
        role: 'superadmin',
        tenantId: '',
        username: adminCfg.username,
      });
      return res.status(200).json({
        ok: true,
        token,
        role: 'superadmin',
        tenantId: '',
        displayName: adminCfg.username,
      });
    }

    // Tenant user login backed by MongoDB app_tenants
    const db = await getMongoDb();
    if (!db) {
      return res.status(503).json({ error: 'MongoDB is not connected.' });
    }

    const tenantDoc = await db
      .collection('app_tenants')
      .findOne({ usernameLower: cleanUser.toLowerCase() });

    if (!tenantDoc || typeof tenantDoc.passwordHash !== 'string') {
      return res.status(401).json({ error: 'Invalid tenant credentials.' });
    }

    if (!verifySecret(cleanPass, tenantDoc.passwordHash)) {
      return res.status(401).json({ error: 'Invalid tenant credentials.' });
    }

    const { passwordHash: _ignoredHash, _id: _ignoredId, ...safeTenant } = tenantDoc;
    const token = await signSessionToken({
      role: 'tenant',
      tenantId: String(tenantDoc.companyId),
      username: String(tenantDoc.username),
    });

    return res.status(200).json({
      ok: true,
      token,
      role: 'tenant',
      tenantId: String(tenantDoc.companyId),
      displayName: String(tenantDoc.ownerName || tenantDoc.companyName),
      tenant: safeTenant,
    });
  });

  // Verify admin PIN / Master PIN for SaaS panel or new company registration
  app.post('/api/auth/verify-admin', async (req, res) => {
    const { passcode } = req.body || {};
    if (typeof passcode !== 'string' || !passcode.trim()) {
      return res.status(400).json({ error: 'Passcode is required.' });
    }

    const cfg = await getAdminConfig();
    if (!cfg.configured) {
      return res.status(403).json({
        error: 'Admin passcode not yet configured.',
        needsSetup: true,
      });
    }

    const valid = await verifyMasterPin(passcode, cfg);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid Master PIN.' });
    }

    const token = await signSessionToken({ role: 'superadmin', tenantId: '', username: cfg.username });
    return res.status(200).json({ ok: true, token });
  });

  // Load tenant ERP state from MongoDB
  app.get('/api/db/state/:tenantKey', requireAuth, async (req, res) => {
    const { tenantKey } = req.params;
    if (!TENANT_KEY_REGEX.test(tenantKey)) {
      return res.status(400).json({ error: 'Invalid tenantKey format.' });
    }
    if (!isAuthorizedForTenantKey(req.auth, tenantKey)) {
      return res.status(403).json({ error: 'Forbidden for this tenant scope.' });
    }

    const db = await getMongoDb();
    if (!db) {
      return res.status(503).json({ error: 'MongoDB is not connected.' });
    }

    const doc = await db
      .collection('tenant_states')
      .findOne({ tenantKey }, { projection: { _id: 0 } });

    if (!doc) {
      return res.status(200).json({ exists: false, tenantKey });
    }
    return res.status(200).json({ exists: true, ...doc });
  });

  // Persist tenant ERP state to MongoDB
  app.put('/api/db/state/:tenantKey', requireAuth, async (req, res) => {
    const { tenantKey } = req.params;
    if (!TENANT_KEY_REGEX.test(tenantKey)) {
      return res.status(400).json({ error: 'Invalid tenantKey format.' });
    }
    if (!isAuthorizedForTenantKey(req.auth, tenantKey)) {
      return res.status(403).json({ error: 'Forbidden for this tenant scope.' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }

    const db = await getMongoDb();
    if (!db) {
      return res.status(503).json({ error: 'MongoDB is not connected.' });
    }

    const updatePayload = { tenantKey, updatedAt: new Date() };
    for (const key of ALLOWED_STATE_KEYS) {
      if (Object.prototype.hasOwnProperty.call(req.body, key)) {
        updatePayload[key] = sanitizeForMongo(req.body[key]);
      }
    }

    await db.collection('tenant_states').updateOne(
      { tenantKey },
      { $set: updatePayload },
      { upsert: true }
    );

    return res.status(200).json({ ok: true, tenantKey });
  });

const CLEAN_SYSTEM_ACCOUNTS = [
  { id: '10001', name: 'نقدی کھاتہ', englishName: 'Cash Account', type: 'Asset', subType: 'Cash', openingBalance: 0, balanceType: 'Dr' },
  { id: '10002', name: 'بینک کھاتہ', englishName: 'Bank Account', type: 'Asset', subType: 'Bank', openingBalance: 0, balanceType: 'Dr' },
  { id: '20001', name: 'فرضی فروخت کھاتہ', englishName: 'Suspense Sales', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '30001', name: 'ماہانہ کرایہ دکان و دفتر', englishName: 'Monthly Rent Shop', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30002', name: 'بل بجلی و ٹیلی فون وغیرہ', englishName: 'Electricity & Utility Bills', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30003', name: 'اخراجات برائے دوکان', englishName: 'Shop Expenses', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30004', name: 'اخراجات برائے گھر', englishName: 'Domestic Expenses', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30005', name: 'مارکیٹ فیس', englishName: 'Market Fee Expense', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30101', name: 'نوٹ وغیرہ', englishName: 'General Notes Record', type: 'Equity', subType: 'Other', openingBalance: 0, balanceType: 'Cr' },
  { id: '30661', name: 'مال بل کرایہ گاڑی', englishName: 'Vehicle Freight Carriage', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30662', name: 'مال بل مزدوری', englishName: 'Labor charges', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30663', name: 'مال بل ڈاک ٹیلیفون', englishName: 'Postage & Trunk Calls', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '30664', name: 'مال بل دیگر چارجز', englishName: 'Other Carriage Charges', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '80601', name: 'ابتدائی رقوم', englishName: 'Opening Balances Equity', type: 'Equity', subType: 'Capital', openingBalance: 0, balanceType: 'Cr' },
  { id: '80602', name: 'تنخواہ کھاتہ', englishName: 'Salary Expense Account', type: 'Expense', subType: 'ExpenseHead', openingBalance: 0, balanceType: 'Dr' },
  { id: '80651', name: 'اگراہی نقد', englishName: 'Cash Receivable Control', type: 'Asset', subType: 'Receivable', openingBalance: 0, balanceType: 'Dr' },
  { id: '80652', name: 'اگراہی ادھار', englishName: 'Credit Receivable Control', type: 'Asset', subType: 'Receivable', openingBalance: 0, balanceType: 'Dr' },
  { id: '80653', name: 'اگراہی کمیشن نقد', englishName: 'Commission Direct', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '80654', name: 'اگراہی کمیشن ادھار', englishName: 'Commission Outstanding', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '80655', name: 'اگراہی مارکیٹ فیس', englishName: 'Market Fee Collector Account', type: 'Liability', subType: 'Payable', openingBalance: 0, balanceType: 'Cr' },
  { id: '80661', name: 'مال بل نقد', englishName: 'Cash Purchase Control', type: 'Expense', subType: 'Purchase', openingBalance: 0, balanceType: 'Dr' },
  { id: '80662', name: 'مال بل', englishName: 'Trade Purchase Account', type: 'Expense', subType: 'Purchase', openingBalance: 0, balanceType: 'Dr' },
  { id: '80663', name: 'مال بل کمیشن', englishName: 'Produce Commission Revenue', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '80664', name: 'مال بل مارکیٹ فیس', englishName: 'Market Commission Tax', type: 'Revenue', subType: 'Sales', openingBalance: 0, balanceType: 'Cr' },
  { id: '80665', name: 'مال بل فرق', englishName: 'Shortage/Excess Diff Account', type: 'Expense', subType: 'Other', openingBalance: 0, balanceType: 'Dr' },
  { id: '80666', name: 'مال بل کمیشن واپسی', englishName: 'Returned Commission', type: 'Expense', subType: 'Other', openingBalance: 0, balanceType: 'Dr' },
];

  // List registered SaaS tenants from MongoDB (superadmin only)
  app.get('/api/db/tenants', requireAuth, async (req, res) => {
    if (req.auth?.role !== 'superadmin') {
      return res.status(403).json({ error: 'Superadmin access required.' });
    }

    const db = await getMongoDb();
    if (!db) {
      return res.status(503).json({ error: 'MongoDB is not connected.' });
    }

    const docs = await db
      .collection('app_tenants')
      .find({}, { projection: { _id: 0, passwordHash: 0 } })
      .sort({ createdAt: -1 })
      .toArray();

    return res.status(200).json({ tenants: docs });
  });

  // Sync / save registered SaaS tenants in MongoDB (superadmin only)
  app.put('/api/db/tenants', requireAuth, async (req, res) => {
    try {
      if (req.auth?.role !== 'superadmin') {
        return res.status(403).json({ error: 'Superadmin access required.' });
      }
      const { tenants } = req.body || {};
      if (!Array.isArray(tenants)) {
        return res.status(400).json({ error: 'tenants must be an array.' });
      }

      const db = await getMongoDb();
      if (!db) {
        return res.status(503).json({ error: 'MongoDB is not connected.' });
      }

      const col = db.collection('app_tenants');
      const existingDocs = await col.find({}).toArray();
      const existingHashMap = new Map(
        existingDocs.map((d) => [String(d.companyId), d.passwordHash])
      );

      const sanitizedIds = [];
      for (const raw of tenants) {
        if (!raw || typeof raw !== 'object' || typeof raw.companyId !== 'string') continue;
        const clean = sanitizeForMongo(raw);
        const companyId = String(clean.companyId).trim();
        if (!companyId) continue;

        sanitizedIds.push(companyId);

        let passwordHash = existingHashMap.get(companyId) || null;
        if (typeof clean.passwordConfirm === 'string' && clean.passwordConfirm.trim().length > 0 && clean.passwordConfirm !== '••••••••') {
          passwordHash = hashSecret(clean.passwordConfirm.trim());
        }
        delete clean._id;
        delete clean.passwordConfirm;
        delete clean.passwordHash;
        delete clean.updatedAt;

        await col.updateOne(
          { companyId },
          {
            $set: {
              ...clean,
              companyId,
              usernameLower: typeof clean.username === 'string' ? clean.username.trim().toLowerCase() : '',
              ...(passwordHash ? { passwordHash } : {}),
              updatedAt: new Date(),
            },
          },
          { upsert: true }
        );
      }

      if (sanitizedIds.length > 0) {
        await col.deleteMany({ companyId: { $nin: sanitizedIds } });
      } else {
        await col.deleteMany({});
      }

      return res.status(200).json({ ok: true, count: sanitizedIds.length });
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
        return res.status(409).json({ error: 'Duplicate username or company detected.' });
      }
      console.error('PUT /api/db/tenants error:', err);
      return res.status(500).json({ error: 'Failed to save tenants in MongoDB.' });
    }
  });

  // Register a single tenant with hashed password in MongoDB + isolated empty tenant_states document
  app.post('/api/db/tenants/register', requireAuth, async (req, res) => {
    try {
      if (req.auth?.role !== 'superadmin') {
        return res.status(403).json({ error: 'Superadmin access required.' });
      }
      const raw = req.body;
      if (!raw || typeof raw !== 'object' || typeof raw.companyId !== 'string' || typeof raw.username !== 'string') {
        return res.status(400).json({ error: 'Invalid tenant payload.' });
      }

      const clean = sanitizeForMongo(raw);
      const companyId = String(clean.companyId).trim();
      const cleanUsername = String(clean.username).trim();
      const usernameLower = cleanUsername.toLowerCase();

      if (!TENANT_KEY_REGEX.test(companyId)) {
        return res.status(400).json({ error: 'Invalid companyId format.' });
      }
      if (cleanUsername.length < 2 || cleanUsername.length > 64) {
        return res.status(400).json({ error: 'Username must be between 2 and 64 characters.' });
      }

      const adminCfg = await getAdminConfig();
      if (isAdminUsernameMatch(cleanUsername, adminCfg)) {
        return res.status(409).json({ error: 'This username is reserved for Admin. Choose a different username.' });
      }

      const plainPassword = typeof clean.passwordConfirm === 'string' ? clean.passwordConfirm.trim() : '';
      if (plainPassword.length < 4 || plainPassword.length > 128) {
        return res.status(400).json({ error: 'Tenant password must be between 4 and 128 characters.' });
      }

      const db = await getMongoDb();
      if (!db) {
        return res.status(503).json({ error: 'MongoDB is not connected. Cannot save new user.' });
      }

      const existingUser = await db.collection('app_tenants').findOne({
        usernameLower,
        companyId: { $ne: companyId },
      });
      if (existingUser) {
        return res.status(409).json({ error: 'Username already exists. Choose a different username.' });
      }

      const now = new Date();
      const createdAt =
        typeof clean.createdAt === 'string' && clean.createdAt.trim()
          ? clean.createdAt.trim()
          : now.toISOString().split('T')[0];

      const passwordHash = hashSecret(plainPassword);
      delete clean._id;
      delete clean.createdAt;
      delete clean.updatedAt;
      delete clean.passwordConfirm;
      delete clean.passwordHash;

      try {
        await db.collection('app_tenants').updateOne(
          { companyId },
          {
            $set: {
              ...clean,
              companyId,
              username: cleanUsername,
              usernameLower,
              passwordHash,
              updatedAt: now,
            },
            $setOnInsert: {
              createdAt,
            },
          },
          { upsert: true }
        );
      } catch (err) {
        if (err && typeof err === 'object' && 'code' in err && err.code === 11000) {
          return res.status(409).json({ error: 'Username or company already exists.' });
        }
        throw err;
      }

      // Create isolated empty state document for this tenant if it does not exist yet
      const tenantKey = `tenant_${companyId}`;
      const addressDisplay = [clean.address, clean.city].filter(Boolean).join('، ');
      await db.collection('tenant_states').updateOne(
        { tenantKey },
        {
          $setOnInsert: {
            tenantKey,
            accounts: CLEAN_SYSTEM_ACCOUNTS,
            invoices: [],
            purchases: [],
            receipts: [],
            payments: [],
            expenses: [],
            journals: [],
            reminders: [],
            settings: {
              companyName: clean.companyName || cleanUsername,
              companyAddress: addressDisplay,
              companyPhone: clean.ownerPhone || '',
              companyKhataYear: '2026-2027',
              appLanguage: clean.preferredLanguage || 'Urdu',
              appTheme: 'Default',
              showCurrencySign: true,
              currencySymbol: clean.preferredCurrency === 'USD' ? 'US $' : 'Rs',
              taxRate: 2,
            },
            updatedAt: now,
          },
        },
        { upsert: true }
      );

      const safeTenant = {
        ...clean,
        companyId,
        createdAt,
        username: cleanUsername,
        usernameLower,
        passwordConfirm: '••••••••',
      };
      const tenantToken = await signSessionToken({
        role: 'tenant',
        tenantId: companyId,
        username: cleanUsername,
      });

      return res.status(200).json({
        ok: true,
        companyId,
        tenantToken,
        tenant: safeTenant,
      });
    } catch (err) {
      console.error('POST /api/db/tenants/register error:', err);
      return res.status(500).json({ error: 'Failed to register tenant in MongoDB.' });
    }
  });

  app.use('/api', (_req, res) => {
    return res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (useViteDev) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript').send(`
import '/@vite/env';
const sheetsMap = new Map();
export class ErrorOverlay { constructor() {} }
export function injectQuery(url) { return url; }
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
`);
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: rootDir,
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: !hmrDisabled,
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));

    app.get('/', (_req, res) => {
      if (fs.existsSync(indexHtmlPath)) {
        return res.sendFile(indexHtmlPath);
      }
      return res
        .status(500)
        .send('Frontend build not found (dist/index.html missing). Run npm run build.');
    });

    app.use((_req, res) => {
      if (fs.existsSync(indexHtmlPath)) {
        return res.sendFile(indexHtmlPath);
      }
      return res
        .status(500)
        .send('Frontend build not found (dist/index.html missing). Run npm run build.');
    });
  }

  httpServer.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
