import { ObjectId } from 'mongodb'

import { logger } from '../../services/logger.service.js'
import { makeId } from '../../services/util.service.js'
import { dbService } from '../../services/db.service.js'
import { asyncLocalStorage } from '../../services/als.service.js'

export const boardService = {
	remove,
	query,
	getById,
	add,
	update
}

// filterBy: { txt: 'dev', isStarred: true } - both optional
async function query(filterBy = {}, loggedinUser) {
	try {
		const criteria = _buildCriteria(filterBy, loggedinUser)
		const collection = await dbService.getCollection('board')
		const boards = await collection.find(criteria).toArray()
		return boards
	} catch (err) {
		logger.error('cannot find boards', err)
		throw err
	}
}

async function getById(boardId, loggedinUser) {
	const { _id: userId, isAdmin } = loggedinUser

	try {
		const criteria = { _id: ObjectId.createFromHexString(boardId) }
		if (userId && !isAdmin) criteria['members._id'] = userId

		const collection = await dbService.getCollection('board')
		const board = await collection.findOne(criteria)
		if (!board) throw new Error('Board not found')

		board.createdAt = board._id.getTimestamp()
		return board
	} catch (err) {
		logger.error(`while finding board ${boardId}`, err)
		throw err
	}
}

async function remove(boardId, loggedinUser) {
	const { _id: ownerId, isAdmin } = loggedinUser

	try {
		const criteria = {
			_id: ObjectId.createFromHexString(boardId),
		}
		if (ownerId && !isAdmin) criteria['owner._id'] = ownerId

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

// The frontend sends the whole board (with _id as a string), so the fields that
// Mongo owns are dropped before $set: _id can't change, createdAt comes from the _id
async function update(fieldsToUpdate, loggedinUser) {
	const { _id: userId, isAdmin } = loggedinUser


	const boardFieldsToUpdate = { ...fieldsToUpdate }
	delete boardFieldsToUpdate._id
	delete boardFieldsToUpdate.createdAt

	try {
		const criteria = { _id: ObjectId.createFromHexString(fieldsToUpdate._id) }
		
		if (userId && !isAdmin) criteria['members._id'] = userId

		const collection = await dbService.getCollection('board')
		const res = await collection.updateOne(criteria, { $set: boardFieldsToUpdate })
		if (res.matchedCount === 0) throw new Error(`No board with id ${fieldsToUpdate._id}`)

		return fieldsToUpdate
	} catch (err) {
		logger.error(`cannot update board ${fieldsToUpdate._id}`, err)
		throw err
	}
}


function _buildCriteria(filterBy, loggedinUser) {
	const { txt, isStarred } = filterBy
	const { _id: userId, isAdmin, isGuest } = loggedinUser

	const criteria = {}
	// The search text is escaped, so "a.b" or "(" match literally instead of as regex syntax
	if (txt) criteria.title = { $regex: _escapeRegex(txt), $options: 'i' }
	if (isStarred) criteria.isStarred = true
	if (userId && !isAdmin && !isGuest) criteria["members._id"] = userId
	return criteria
}

function _escapeRegex(str) {
	return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function _buildSort(filterBy) {
	if (!filterBy.sortField) return {}
	return { [filterBy.sortField]: filterBy.sortDir }
}