import express from 'express'
import { setupAsyncLocalStorage } from '../../middlewares/setupAls.middleware.js'
import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'

import { getBoardOptions, getboards, getboardById, addboard, updateboard, removeboard, addTaskComment, removeTaskComment } from './board.controller.js'

const router = express.Router()

// We can add a middleware for the entire router:
// router.use(requireAuth)

router.get('/', log, requireAuth, getboards)
// Before '/:id', or 'options' would be read as a board id. Not secret, so no login needed
router.get('/options', getBoardOptions)
router.get('/:id', log, requireAuth, getboardById)
router.post('/', log, requireAuth, addboard)
router.put('/:id', requireAuth,updateboard)
router.delete('/:id', requireAuth,removeboard)

// A task's updates (comments). Its activity log needs no route: it's on the board (board.activities)
router.post('/:id/task/:taskId/comment', log, addTaskComment)
router.delete('/:id/task/:taskId/comment/:commentId', log, removeTaskComment)
// router.delete('/:id', requireAuth, requireAdmin, removeboard)


export const boardRoutes = router