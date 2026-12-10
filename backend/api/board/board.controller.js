import { logger } from '../../services/logger.service.js'
import { boardService } from './board.service.js'
// import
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
		const updatedboard = await boardService.update({ ...fieldsToUpdate, _id: boardId },loggedinUser)
		res.json(updatedboard)
	} catch (err) {
		logger.error('Failed to update board', err)
		res.status(400).send({ err: 'Failed to update board' })
	}
}

export async function removeboard(req, res) {
	const { loggedinUser } = req

	try {
		const boardId = req.params.id
		const removedId = await boardService.remove(boardId,loggedinUser)

		res.send(removedId)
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
		const comment = await boardService.addTaskComment(boardId, taskId, txt)
		res.json(comment)
	} catch (err) {
		logger.error('Failed to add task comment', err)
		res.status(400).send({ err: 'Failed to add comment' })
	}
}

// DELETE /api/board/:id/task/:taskId/comment/:commentId -> the removed comment's id
export async function removeTaskComment(req, res) {
	const { id: boardId, taskId, commentId } = req.params
	try {
		const removedId = await boardService.removeTaskComment(boardId, taskId, commentId)
		res.send(removedId)
	} catch (err) {
		logger.error('Failed to remove task comment', err)
		res.status(err.status || 400).send({ err: err.status === 403 ? 'Not your comment' : 'Failed to remove comment' })
	}
}
