import express from 'express'
import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'

import { getSpeechTxt, getTextCommand } from './ai.controller.js'

const router = express.Router()

const rawAudio = express.raw({ type: () => true, limit: '10mb' })

router.post('/speech-to-text', log, requireAuth, rawAudio, getSpeechTxt)
router.post('/board/:boardId/text-command', log, requireAuth, getTextCommand)

export const aiRoutes = router
