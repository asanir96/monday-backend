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
		// var boardCursor = await collection.find(criteria, { sort })
		var boardCursor = await collection.find()

		// if (filterBy.pageIdx !== undefined) {
		// 	boardCursor.skip(filterBy.pageIdx * PAGE_SIZE).limit(PAGE_SIZE)
		// }

		const boards = boardCursor.toArray()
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


function _buildCriteria(filterBy) {
	const criteria = {
		vendor: { $regex: filterBy.txt, $options: 'i' },
		speed: { $gte: filterBy.minSpeed },
	}

	return criteria
}

function _buildSort(filterBy) {
	if (!filterBy.sortField) return {}
	return { [filterBy.sortField]: filterBy.sortDir }
}