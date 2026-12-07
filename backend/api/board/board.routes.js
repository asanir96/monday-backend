import express from 'express'
import { setupAsyncLocalStorage } from '../../middlewares/setupAls.middleware.js'
import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'

import { getboards, getboardById, addboard, updateboard, removeboard } from './board.controller.js'

const router = express.Router()

// We can add a middleware for the entire router:
// router.use(requireAuth)

router.get('/', log, requireAuth, getboards)
router.get('/:id', log, requireAuth, getboardById)
router.post('/', log, requireAuth, addboard)
router.put('/:id', requireAuth,updateboard)
router.delete('/:id', requireAuth,removeboard)
// router.delete('/:id', requireAuth, requireAdmin, removeboard)


export const boardRoutes = router