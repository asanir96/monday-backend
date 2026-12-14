import { logger } from '../../services/logger.service.js'
import { aiService } from './ai.service.js'

// The recorder's types: webm / ogg in Chrome and Firefox, mp4 in Safari
const AUDIO_MIME_TYPE_REGEX = /^(audio|video)\/[\w.+-]+(;\s*codecs=[\w.,\s"-]+)?$/

// POST /api/ai/board/:boardId/voice-task?mimeType=audio/webm  (body: the raw recording)
// -> { title, statusId, priorityId, date, memberIds, labelId }
export async function getVoiceTask(req, res) {
	const { boardId } = req.params
	const mimeType = typeof req.query.mimeType === 'string' ? req.query.mimeType : ''
	if (!AUDIO_MIME_TYPE_REGEX.test(mimeType)) return res.status(400).send({ err: 'An audio mimeType is required' })
	if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).send({ err: 'No audio was sent' })

	try {
		const txt = await aiService.speechToText(req.body, mimeType)
		if (!txt) return res.status(400).send({ err: 'No speech was heard' })
		await _sendTaskFields(req, res, boardId, txt)
	} catch (err) {
		_sendError(res, err)
	}
}

// POST /api/ai/board/:boardId/text-task  { txt } -> { title, statusId, priorityId, date, memberIds, labelId }
export async function getTextTask(req, res) {
	const { boardId } = req.params
	const txt = typeof req.body?.txt === 'string' ? req.body.txt.trim() : ''
	if (!txt) return res.status(400).send({ err: 'Task text is required' })

	try {
		await _sendTaskFields(req, res, boardId, txt)
	} catch (err) {
		_sendError(res, err)
	}
}

async function _sendTaskFields(req, res, boardId, txt) {
	const fields = await aiService.getTaskFields(boardId, txt, req.loggedinUser)
	if (!fields.title) return res.status(400).send({ err: 'No task was heard' })
	res.json(fields)
}

function _sendError(res, err) {
	logger.error('Failed to make a task with AI', err)
	res.status(err.status || 400).send({ err: err.status ? err.message : 'Failed to make the task' })
}
