// npm run seed: adds the demo boards whose titles aren't in the DB yet, so it's safe to rerun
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
