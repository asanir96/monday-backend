// Production db settings come only from the environment (see .env.example) - never put credentials here
export default {
  dbURL: process.env.MONGO_URL,
  dbName: process.env.DB_NAME,
}
