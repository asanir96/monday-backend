// Dev uses MONGO_URL / DB_NAME from .env when set (e.g. the team's Atlas db), otherwise a local Mongo
export default {
  dbURL: process.env.MONGO_URL || 'mongodb://127.0.0.1:27017',
  dbName: process.env.DB_NAME || 'monday'
}
