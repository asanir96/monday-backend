import { ObjectId } from 'mongodb'

import { logger } from '../../services/logger.service.js'
import { makeId } from '../../services/util.service.js'
import { dbService } from '../../services/db.service.js'
import { asyncLocalStorage } from '../../services/als.service.js'
import { getTaskActivities } from './board.activity.js'

export const boardService = {
	remove,
	query,
	getById,
	add,
	update,
	addTaskComment,
	removeTaskComment,
}

// Who is doing this - the logged in user, or a guest while there is no login
const GUEST = { _id: '', fullname: 'Guest', imgUrl: '' }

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
		// Only its creator (or an admin) can remove a board. Boards added before createdBy kept the creator in owner
		if (ownerId && !isAdmin) criteria.$or = [{ 'createdBy._id': ownerId }, { 'owner._id': ownerId }]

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
	const boardId = fieldsToUpdate._id
	return _runInBoardQueue(boardId, async () => {
		try {
			const collection = await dbService.getCollection('board')
			const criteria = { _id: ObjectId.createFromHexString(boardId) }
			if (userId && !isAdmin) criteria['members._id'] = userId

			const prevBoard = await collection.findOne(criteria)
			if (!prevBoard) throw new Error(`No board with id ${boardId}`)


			const boardFieldsToUpdate = { ...fieldsToUpdate }
			delete boardFieldsToUpdate._id
			delete boardFieldsToUpdate.createdAt
			delete boardFieldsToUpdate.activities
			if (boardFieldsToUpdate.groups) {
				boardFieldsToUpdate.groups = _keepTaskComments(prevBoard, boardFieldsToUpdate.groups)
			}

			const activities = getTaskActivities(prevBoard, { ...prevBoard, ...boardFieldsToUpdate }, _getByMember())

			const mongoUpdate = { $set: boardFieldsToUpdate }
			if (activities.length) mongoUpdate.$push = { activities: { $each: activities } }

			await collection.updateOne(criteria, mongoUpdate)
			return {
				...boardFieldsToUpdate,
				_id: boardId,
				activities: [...(prevBoard.activities || []), ...activities],
			}
		} catch (err) {
			logger.error(`cannot update board ${fieldsToUpdate._id}`, err)
			throw err
		}
	})
}
// Adds an update (comment) to a task. Returns the saved comment
async function addTaskComment(boardId, taskId, txt) {
	return _runInBoardQueue(boardId, async () => {
		try {
			const comment = {
				id: 'm' + makeId(),
				txt,
				createdAt: Date.now(),
				byMember: _getByMember(),
			}
			const collection = await dbService.getCollection('board')
			const res = await collection.updateOne(
				{ _id: ObjectId.createFromHexString(boardId), 'groups.tasks.id': taskId },
				{ $push: { 'groups.$[group].tasks.$[task].comments': comment } },
				{ arrayFilters: [{ 'group.tasks.id': taskId }, { 'task.id': taskId }] }
			)
			if (res.matchedCount === 0) throw new Error('No such task')
			return comment
		} catch (err) {
			logger.error(`cannot add comment to task ${taskId} of board ${boardId}`, err)
			throw err
		}
	})
}

// Removes a task's comment - only its writer (or an admin) may. Returns the removed comment's id
async function removeTaskComment(boardId, taskId, commentId) {
	return _runInBoardQueue(boardId, async () => {
		try {
			const collection = await dbService.getCollection('board')
			const criteria = { _id: ObjectId.createFromHexString(boardId) }
			const board = await collection.findOne(criteria)
			const task = board?.groups?.flatMap(group => group.tasks || []).find(task => task.id === taskId)
			const comment = task?.comments?.find(comment => comment.id === commentId)
			if (!comment) throw new Error('No such comment')

			const byMember = _getByMember()
			const isAdmin = asyncLocalStorage.getStore()?.loggedinUser?.isAdmin
			if (comment.byMember?._id !== byMember._id && !isAdmin) {
				const err = new Error('Not your comment')
				err.status = 403
				throw err
			}

			await collection.updateOne(
				{ ...criteria, 'groups.tasks.id': taskId },
				{ $pull: { 'groups.$[group].tasks.$[task].comments': { id: commentId } } },
				{ arrayFilters: [{ 'group.tasks.id': taskId }, { 'task.id': taskId }] }
			)
			return commentId
		} catch (err) {
			logger.error(`cannot remove comment ${commentId} of task ${taskId}`, err)
			throw err
		}
	})
}

// The client's groups, with every task's comments taken from the DB (a new task has none yet)
function _keepTaskComments(prevBoard, groups) {
	const prevComments = new Map()
	for (const group of prevBoard.groups || []) {
		for (const task of group.tasks || []) prevComments.set(task.id, task.comments || [])
	}
	return groups.map(group => ({
		...group,
		tasks: (group.tasks || []).map(task => ({ ...task, comments: prevComments.get(task.id) || [] })),
	}))
}

function _getByMember() {
	const loggedinUser = asyncLocalStorage.getStore()?.loggedinUser
	if (!loggedinUser) return GUEST
	const { _id, fullname, imgUrl = '' } = loggedinUser
	return { _id, fullname, imgUrl }
}

// Changes to one board run one after the other: each save compares with the board the previous
// one left in the DB, so two quick saves can't both log the same change (or drop a comment)
const boardQueues = new Map()

function _runInBoardQueue(boardId, fn) {
	const prevRun = boardQueues.get(boardId) || Promise.resolve()
	const run = prevRun.then(fn, fn)
	boardQueues.set(boardId, run)
	const cleanup = () => { if (boardQueues.get(boardId) === run) boardQueues.delete(boardId) }
	run.then(cleanup, cleanup)
	return run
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