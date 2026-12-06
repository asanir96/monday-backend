// Loads data/board.demo.json into the board collection: npm run seed
// Safe to run again: a demo board is only inserted when no board with its title exists,
// so it never duplicates boards or overwrites changes made to them in the app
import 'dotenv/config'
import { readFile } from 'fs/promises'

import { dbService } from '../services/db.service.js'

const demoBoards = JSON.parse(await readFile(new URL('../data/board.demo.json', import.meta.url), 'utf8'))

try {
	const collection = await dbService.getCollection('board')
	const res = await collection.bulkWrite(demoBoards.map(board => ({
		updateOne: {
			filter: { title: board.title },
			update: { $setOnInsert: board },
			upsert: true,
		}
	})))
	console.log(`Seed done: ${res.upsertedCount} demo boards added, ${demoBoards.length - res.upsertedCount} already there`)
	process.exit(0)
} catch (err) {
	console.error('Seed failed:', err.message)
	process.exit(1)
}
