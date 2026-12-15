import { logger } from '../../services/logger.service.js'
import { aiService } from './ai.service.js'

const AUDIO_MIME_TYPE_REGEX = /^(audio|video)\/[\w.+-]+(;\s*codecs=[\w.,\s"-]+)?$/
const MAX_TXT_LENGTH = 1000

// POST /api/ai/speech-to-text?mimeType=audio/webm (raw audio body) -> { txt }
export async function getSpeechTxt(req, res) {
	const mimeType = typeof req.query.mimeType === 'string' ? req.query.mimeType : ''
	if (!AUDIO_MIME_TYPE_REGEX.test(mimeType)) return res.status(400).send({ err: 'An audio mimeType is required' })
	if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).send({ err: 'No audio was sent' })

	try {
		const txt = await aiService.speechToText(req.body, mimeType)
		if (!txt) return res.status(400).send({ err: 'No speech was heard' })
		res.json({ txt: txt.slice(0, MAX_TXT_LENGTH) })
	} catch (err) {
		_sendError(res, err)
	}
}

// POST /api/ai/board/:boardId/text-command  { txt } -> { txt, reply, actions }
export async function getTextCommand(req, res) {
	const { boardId } = req.params
	const txt = typeof req.body?.txt === 'string' ? req.body.txt.trim() : ''
	if (!txt) return res.status(400).send({ err: 'Write what to do' })
	if (txt.length > MAX_TXT_LENGTH) return res.status(400).send({ err: 'That is too long for the assistant' })

	try {
		const { reply, actions } = await aiService.getBoardActions(boardId, txt, req.loggedinUser)
		res.json({ txt, reply, actions })
	} catch (err) {
		_sendError(res, err)
	}
}

function _sendError(res, err) {
	logger.error('The board assistant failed', err)
	res.status(err.status || 400).send({ err: err.status ? err.message : 'The assistant could not answer' })
}
