import express from 'express'
import { requireAuth } from '../../middlewares/requireAuth.middleware.js'
import { log } from '../../middlewares/logger.middleware.js'

import { getSpeechTxt, getTextCommand } from './ai.controller.js'

const router = express.Router()

// A short spoken command is well under a megabyte; the limit only stops runaway uploads
const rawAudio = express.raw({ type: () => true, limit: '10mb' })

// The board assistant. Voice is only speech to text: the user reads what was heard and sends it as a text command
router.post('/speech-to-text', log, requireAuth, rawAudio, getSpeechTxt)
// A command -> a reply and the board changes to make
router.post('/board/:boardId/text-command', log, requireAuth, getTextCommand)

export const aiRoutes = router
