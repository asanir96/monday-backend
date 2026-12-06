import express from 'express'

import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'

import { getboards, getboardById, addboard, updateboard, removeboard, addTaskComment, removeTaskComment } from './board.controller.js'

const router = express.Router()

// We can add a middleware for the entire router:
// router.use(requireAuth)

router.get('/', log, getboards)
router.get('/:id', log, getboardById)
router.post('/', log, addboard)
router.put('/:id', updateboard)
router.delete('/:id', removeboard)

// A task's updates (comments). Its activity log needs no route: it's on the board (board.activities)
router.post('/:id/task/:taskId/comment', log, addTaskComment)
router.delete('/:id/task/:taskId/comment/:commentId', log, removeTaskComment)
// router.delete('/:id', requireAuth, requireAdmin, removeboard)


export const boardRoutes = router