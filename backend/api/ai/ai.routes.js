import express from 'express'
import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'

import { getVoiceTask, getTextTask } from './ai.controller.js'

const router = express.Router()

// A short spoken task is well under a megabyte; the limit only stops runaway uploads
const rawAudio = express.raw({ type: () => true, limit: '10mb' })

router.post('/board/:boardId/voice-task', log, requireAuth, rawAudio, getVoiceTask)
router.post('/board/:boardId/text-task', log, requireAuth, getTextTask)

export const aiRoutes = router
