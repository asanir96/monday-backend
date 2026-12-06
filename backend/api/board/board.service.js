import { ObjectId } from 'mongodb'

import { logger } from '../../services/logger.service.js'
import { makeId } from '../../services/util.service.js'
import { dbService } from '../../services/db.service.js'
import { asyncLocalStorage } from '../../services/als.service.js'

const PAGE_SIZE = 3

export const boardService = {
	remove,
	query,
	getById,
	add,
	update
}

async function query() {
	try {
		const collection = await dbService.getCollection('board')
		const boards = await collection.find(criteria).toArray()
		console.log('criteria',criteria)
		console.log('boards',boards)
		return boards
	} catch (err) {
		logger.error('cannot find boards', err)
		throw err
	}
}

async function getById(boardId) {
	try {
		const criteria = { _id: ObjectId.createFromHexString(boardId) }

		const collection = await dbService.getCollection('board')
		const board = await collection.findOne(criteria)

		board.createdAt = board._id.getTimestamp()
		return board
	} catch (err) {
		logger.error(`while finding board ${boardId}`, err)
		throw err
	}
}

async function remove(boardId) {
	const { loggedinUser } = asyncLocalStorage.getStore()
	// const { _id: ownerId, isAdmin } = loggedinUser

	try {
		const criteria = {
			_id: ObjectId.createFromHexString(boardId),
		}
		// if (!isAdmin) criteria['owner._id'] = ownerId

		const collection = await dbService.getCollection('board')
		const res = await collection.deleteOne(criteria)

		if (res.deletedCount === 0) throw ('Not your board')
		return boardId
	} catch (err) {
		logger.error(`cannot remove board ${boardId}`, err)
		throw err
	}
}

async function add(board) {
	try {
		const collection = await dbService.getCollection('board')
		await collection.insertOne(board)

		return board
	} catch (err) {
		logger.error('cannot insert board', err)
		throw err
	}
}

async function update(fieldsToUpdate) {
	const boardFieldsToUpdate = { ...fieldsToUpdate }
	delete boardFieldsToUpdate._id

	try {
		const criteria = { _id: ObjectId.createFromHexString(fieldsToUpdate._id) }

		const collection = await dbService.getCollection('board')
		await collection.updateOne(criteria, { $set: boardFieldsToUpdate })

		return fieldsToUpdate
	} catch (err) {
		logger.error(`cannot update board ${fieldsToUpdate._id}`, err)
		throw err
	}
}


function _buildCriteria({ txt, isStarred, userId }) {
	console.log('userId',userId)
	const criteria = {}
	// The search text is escaped, so "a.b" or "(" match literally instead of as regex syntax
	if (txt) criteria.title = { $regex: _escapeRegex(txt), $options: 'i' }
	if (isStarred) criteria.isStarred = true
	if (userId) criteria["members._id"] = userId 
	return criteria
}

function _buildSort(filterBy) {
	if (!filterBy.sortField) return {}
	return { [filterBy.sortField]: filterBy.sortDir }
}