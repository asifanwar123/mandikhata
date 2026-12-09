import 'dotenv/config';
import {
  connectMongoDB,
  getMongoDb,
  getMongoStatus,
  isMongoConfigured,
  closeMongoDB,
} from './src/db/mongodb.js';

export { connectMongoDB, getMongoDb, getMongoStatus, isMongoConfigured, closeMongoDB };
export default {
  connectMongoDB,
  getMongoDb,
  getMongoStatus,
  isMongoConfigured,
  closeMongoDB,
};