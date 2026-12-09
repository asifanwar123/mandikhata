import { MongoClient } from 'mongodb';

let client = null;
let dbInstance = null;
let connectPromise = null;
let lastConnectionError = null;

export function getMongoDbName() {
  return (process.env.MONGODB_DB_NAME || 'mandi_khata').trim() || 'mandi_khata';
}

export function isMongoConfigured() {
  return Boolean(process.env.MONGODB_URI && process.env.MONGODB_URI.trim().length > 0);
}

export async function connectMongoDB() {
  if (dbInstance) {
    return dbInstance;
  }

  const uri = process.env.MONGODB_URI ? process.env.MONGODB_URI.trim() : '';
  if (!uri) {
    return null;
  }

  if (connectPromise) {
    return connectPromise;
  }

  connectPromise = (async () => {
    try {
      const mongoClient = new MongoClient(uri, {
        serverSelectionTimeoutMS: 5000,
        maxPoolSize: 10,
      });
      await mongoClient.connect();
      const db = mongoClient.db(getMongoDbName());
      await db.command({ ping: 1 });

      // Ensure unique indexes for core collections
      await Promise.all([
        db.collection('tenant_states').createIndex({ tenantKey: 1 }, { unique: true }),
        db.collection('app_tenants').createIndex({ companyId: 1 }, { unique: true }),
        db.collection('app_config').createIndex({ key: 1 }, { unique: true }),
      ]);

      try {
        await db.collection('app_tenants').createIndex(
          { usernameLower: 1 },
          { unique: true, partialFilterExpression: { usernameLower: { $type: 'string', $gt: '' } } }
        );
      } catch (idxErr) {
        console.warn('Note: usernameLower index skipped or already handled:', idxErr instanceof Error ? idxErr.message : idxErr);
      }

      client = mongoClient;
      dbInstance = db;
      lastConnectionError = null;
      console.log(`Connected to MongoDB database "${getMongoDbName()}"`);
      return dbInstance;
    } catch (err) {
      lastConnectionError = err instanceof Error ? err.message : 'MongoDB connection failed';
      console.error('MongoDB connection error:', lastConnectionError);
      client = null;
      dbInstance = null;
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

export async function getMongoDb() {
  if (dbInstance) {
    return dbInstance;
  }
  return connectMongoDB();
}

export async function getMongoStatus() {
  const configured = isMongoConfigured();
  const dbName = getMongoDbName();

  if (!configured) {
    return {
      database: 'mongodb',
      configured: false,
      connected: false,
      dbName,
      error: null,
    };
  }

  const db = await getMongoDb();
  if (!db) {
    return {
      database: 'mongodb',
      configured: true,
      connected: false,
      dbName,
      error: lastConnectionError || 'Unable to connect to MongoDB',
    };
  }

  try {
    await db.command({ ping: 1 });
    return {
      database: 'mongodb',
      configured: true,
      connected: true,
      dbName,
      error: null,
    };
  } catch (err) {
    return {
      database: 'mongodb',
      configured: true,
      connected: false,
      dbName,
      error: err instanceof Error ? err.message : 'MongoDB ping failed',
    };
  }
}

/**
 * Recursively strips MongoDB operator keys ($...) and dotted keys to block NoSQL injection.
 */
export function sanitizeForMongo(value) {
  if (value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForMongo(item));
  }
  if (typeof value === 'object') {
    if (value instanceof Date) {
      return value;
    }
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (
        k.startsWith('$') ||
        k.includes('.') ||
        k === '__proto__' ||
        k === 'constructor' ||
        k === 'prototype'
      ) {
        continue;
      }
      clean[k] = sanitizeForMongo(v);
    }
    return clean;
  }
  return value;
}

export async function closeMongoDB() {
  if (client) {
    await client.close();
    client = null;
    dbInstance = null;
  }
}
