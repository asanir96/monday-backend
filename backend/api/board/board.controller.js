import { logger } from '../../services/logger.service.js'
import { socketService } from '../../services/socket.service.js'
import { boardService } from './board.service.js'
import { STATUS_OPTIONS, PRIORITY_OPTIONS } from './board.options.js'

// The socket of the browser tab that sent the request (http.service sends it) - the change's events skip it,
// it already has the change
function _getSocketId(req) {
	return req.get('x-socket-id') || null
}

// GET /api/board/options -> { statusOptions, priorityOptions }
export function getBoardOptions(req, res) {
	res.json({ statusOptions: STATUS_OPTIONS, priorityOptions: PRIORITY_OPTIONS })
}

export async function getboards(req, res) {
	try {
		// GET /api/board?txt=dev&isStarred=true
		const filterBy = {
			txt: typeof req.query.txt === 'string' ? req.query.txt.trim() : '',
			isStarred: req.query.isStarred === 'true',
		}
		const { loggedinUser } = req
		const boards = await boardService.query(filterBy, loggedinUser)
		res.json(boards)
	} catch (err) {
		logger.error('Failed to get boards', err)
		res.status(400).send({ err: 'Failed to get boards' })
	}
}

export async function getboardById(req, res) {
	try {
		const { loggedinUser } = req

		const boardId = req.params.id
		const board = await boardService.getById(boardId, loggedinUser)
		res.json(board)
	} catch (err) {
		logger.error('Failed to get board', err)
		res.status(400).send({ err: 'Failed to get board' })
	}
}

export async function addboard(req, res) {
	const { loggedinUser, body: board } = req
	try {
		// The creator, as a mini-user (the frontend's "Created by" reads createdBy), is also the first member
		const { _id, fullname, imgUrl = '' } = loggedinUser
		board.createdBy = { _id, fullname, imgUrl }
		board.members.push({ _id, fullname, imgUrl })

		const addedboard = await boardService.add(board)
		res.json(addedboard)

		// The creator's other tabs (and anyone else it was created with) add it to their lists
		socketService.emitToBoard({
			type: 'board-added',
			data: addedboard,
			userIds: boardService.getMemberIds(addedboard),
			exceptSocketId: _getSocketId(req),
		})
	} catch (err) {
		logger.error('Failed to add board', err)
		res.status(400).send({ err: 'Failed to add board' })
	}
}

export async function updateboard(req, res) {
	const { loggedinUser, body: fieldsToUpdate } = req
	const { id: boardId } = req.params
	// const { _id: userId, isAdmin } = loggedinUser

	// if(!isAdmin && board.owner._id !== userId) {
	//     res.status(403).send('Not your board...')
	//     return
	// }

	try {
		const { savedBoard, prevMemberIds } = await boardService.update({ ...fieldsToUpdate, _id: boardId }, loggedinUser)
		res.json(savedBoard)
		_emitBoardUpdate(savedBoard, prevMemberIds, _getSocketId(req))
	} catch (err) {
		logger.error('Failed to update board', err)
		res.status(400).send({ err: 'Failed to update board' })
	}
}

export async function removeboard(req, res) {
	const { loggedinUser } = req

	try {
		const boardId = req.params.id
		const { memberIds } = await boardService.remove(boardId, loggedinUser)

		res.send(boardId)

		// Off every member's lists; whoever has it open is sent back to the boards page
		socketService.emitToBoard({ type: 'board-removed', data: boardId, boardId, userIds: memberIds, exceptSocketId: _getSocketId(req) })
		socketService.leaveBoard({ boardId, userIds: memberIds })
	} catch (err) {
		logger.error('Failed to remove board', err)
		res.status(400).send({ err: 'Failed to remove board' })
	}
}

// POST /api/board/:id/task/:taskId/comment  { txt } -> the saved comment
export async function addTaskComment(req, res) {
	const { id: boardId, taskId } = req.params
	const txt = req.body?.txt?.trim()
	if (!txt) return res.status(400).send({ err: 'Comment text is required' })

	try {
		const { comment, rev } = await boardService.addTaskComment(boardId, taskId, txt)
		res.json({ comment, rev })
		// Only those who have the board open - the lists don't show updates
		socketService.emitToBoard({
			type: 'task-comment-added',
			data: { boardId, taskId, comment, rev },
			boardId,
			exceptSocketId: _getSocketId(req),
		})
	} catch (err) {
		logger.error('Failed to add task comment', err)
		res.status(400).send({ err: 'Failed to add comment' })
	}
}

// DELETE /api/board/:id/task/:taskId/comment/:commentId -> the removed comment's id
export async function removeTaskComment(req, res) {
	const { id: boardId, taskId, commentId } = req.params
	try {
		const { rev } = await boardService.removeTaskComment(boardId, taskId, commentId)
		res.json({ commentId, rev })
		socketService.emitToBoard({
			type: 'task-comment-removed',
			data: { boardId, taskId, commentId, rev },
			boardId,
			exceptSocketId: _getSocketId(req),
		})
	} catch (err) {
		logger.error('Failed to remove task comment', err)
		res.status(err.status || 400).send({ err: err.status === 403 ? 'Not your comment' : 'Failed to remove comment' })
	}
}

// After a board was saved: who gets what.
// - Members who stay: the new board (open on their screen, or in their sidebar / boards page)
// - Members just invited: board-added - it appears in their lists
// - Members just removed: board-removed, and their sockets leave the board's room - they no longer get its changes
function _emitBoardUpdate(savedBoard, prevMemberIds, exceptSocketId) {
	const boardId = savedBoard._id
	const memberIds = boardService.getMemberIds(savedBoard)
	const addedIds = memberIds.filter(id => !prevMemberIds.includes(id))
	const removedIds = prevMemberIds.filter(id => !memberIds.includes(id))
	const stayingIds = memberIds.filter(id => !addedIds.includes(id))

	if (removedIds.length) {
		socketService.leaveBoard({ boardId, userIds: removedIds })
		socketService.emitToBoard({ type: 'board-removed', data: boardId, userIds: removedIds, exceptSocketId })
	}
	socketService.emitToBoard({ type: 'board-updated', data: savedBoard, boardId, userIds: stayingIds, exceptSocketId })
	if (addedIds.length) {
		socketService.emitToBoard({ type: 'board-added', data: savedBoard, userIds: addedIds, exceptSocketId })
	}
}
