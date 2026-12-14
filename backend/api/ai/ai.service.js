import { logger } from '../../services/logger.service.js'
import { boardService } from '../board/board.service.js'

export const aiService = {
	speechToText,
	getTaskFields,
}

const STT_URL = 'https://api.elevenlabs.io/v1/speech-to-text'
const STT_MODEL_ID = 'scribe_v2'
const CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions'

// The same ids as the frontend's statusOptions / priorityOptions (services/board/index.js) - keep them in step
const STATUS_OPTIONS = [
	{ id: 'done', title: 'Done' },
	{ id: 'workingOnIt', title: 'Working on it' },
	{ id: 'inProgress', title: 'In progress' },
	{ id: 'stuck', title: 'Stuck' },
	{ id: 'notStarted', title: 'Not started' },
]
const PRIORITY_OPTIONS = [
	{ id: 'critical', title: 'Critical' },
	{ id: 'high', title: 'High' },
	{ id: 'medium', title: 'Medium' },
	{ id: 'low', title: 'Low' },
]

// Recorded audio (a Buffer) -> what was said, in English or Hebrew (ElevenLabs finds the language)
async function speechToText(audio, mimeType) {
	const apiKey = _getEnv('ELEVENLABS_API_KEY')

	const form = new FormData()
	form.append('model_id', STT_MODEL_ID)
	form.append('file', new Blob([audio], { type: mimeType }), `voice-task.${_getFileExt(mimeType)}`)

	const res = await fetch(STT_URL, {
		method: 'POST',
		headers: { 'xi-api-key': apiKey },
		body: form,
	})
	if (!res.ok) {
		logger.error('ElevenLabs speech-to-text failed', res.status, await res.text())
		throw _makeError('Speech-to-text failed', 502)
	}
	const { text } = await res.json()
	return (text || '').trim()
}

// What the user said -> the new task's fields:
// { title, statusId, priorityId, date: 'YYYY-MM-DD', memberIds: [_id], labelId } - null / [] where nothing was said.
// Only ids of this board's members and labels (and the status / priority lists) are kept
async function getTaskFields(boardId, txt, loggedinUser) {
	const board = await boardService.getById(boardId, loggedinUser)
	const members = (board.members || []).map(({ _id, fullname }) => ({ _id: String(_id), fullname }))
	const labels = (board.labels || []).map(({ id, title }) => ({ id, title }))
	const today = _getToday()

	const res = await fetch(CHAT_URL, {
		method: 'POST',
		headers: {
			'Authorization': `Bearer ${_getEnv('OPENROUTER_API_KEY')}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			model: _getEnv('OPENROUTER_MODEL'),
			temperature: 0,
			messages: [
				{ role: 'system', content: _getSystemPrompt({ members, labels, today }) },
				{ role: 'user', content: txt },
			],
			response_format: {
				type: 'json_schema',
				json_schema: { name: 'task_fields', strict: true, schema: _getTaskSchema({ members, labels }) },
			},
			// Only route to models that support the strict schema
			provider: { require_parameters: true },
		}),
	})
	if (!res.ok) {
		logger.error('OpenRouter chat completion failed', res.status, await res.text())
		throw _makeError('Could not understand the task', 502)
	}

	const data = await res.json()
	let fields
	try {
		fields = JSON.parse(data.choices?.[0]?.message?.content)
	} catch (err) {
		logger.error('OpenRouter returned no task JSON', data)
		throw _makeError('Could not understand the task', 502)
	}
	return _cleanFields(fields, { members, labels })
}

function _getSystemPrompt({ members, labels, today }) {
	return `You turn a spoken request into one new task on a monday.com-style board.
The request is in English or Hebrew. Write the title in the same language the user spoke, short and clear,
without the date, people, status, priority or label words that you put in the other fields.
Today is ${today} (${_getWeekday(today)}). Resolve relative dates ("tomorrow", "next Sunday", "מחר", "ביום חמישי") from it, as YYYY-MM-DD.
Use only the ids below. Leave a field null (or an empty list) when the user didn't say it - don't guess.

Statuses: ${_listOptions(STATUS_OPTIONS)}
Priorities: ${_listOptions(PRIORITY_OPTIONS)}
Labels: ${labels.length ? _listOptions(labels) : 'none'}
Board members (match a spoken name, also in Hebrew, to one of them): ${members.length ? members.map(member => `${member._id} = ${member.fullname}`).join('; ') : 'none'}`
}

// Strict JSON schema: every field is required, the ids are enums of what this board has
function _getTaskSchema({ members, labels }) {
	const memberIds = members.map(member => member._id)
	return {
		type: 'object',
		additionalProperties: false,
		required: ['title', 'statusId', 'priorityId', 'date', 'memberIds', 'labelId'],
		properties: {
			title: { type: 'string', description: 'The task title, in the language the user spoke' },
			statusId: { type: ['string', 'null'], enum: [...STATUS_OPTIONS.map(option => option.id), null] },
			priorityId: { type: ['string', 'null'], enum: [...PRIORITY_OPTIONS.map(option => option.id), null] },
			date: { type: ['string', 'null'], description: 'Due date as YYYY-MM-DD' },
			memberIds: {
				type: 'array',
				items: memberIds.length ? { type: 'string', enum: memberIds } : { type: 'string' },
			},
			labelId: { type: ['string', 'null'], enum: [...labels.map(label => label.id), null] },
		},
	}
}

// The model can still slip (or a provider can ignore the schema), so every id is checked again here
function _cleanFields(fields, { members, labels }) {
	const title = typeof fields?.title === 'string' ? fields.title.trim().slice(0, 255) : ''
	const memberIds = Array.isArray(fields?.memberIds)
		? [...new Set(fields.memberIds)].filter(memberId => members.some(member => member._id === memberId))
		: []

	return {
		title,
		statusId: _keepIfIn(fields?.statusId, STATUS_OPTIONS),
		priorityId: _keepIfIn(fields?.priorityId, PRIORITY_OPTIONS),
		date: _isRealDate(fields?.date) ? fields.date : null,
		memberIds,
		labelId: _keepIfIn(fields?.labelId, labels),
	}
}

function _keepIfIn(id, options) {
	return options.some(option => option.id === id) ? id : null
}

function _isRealDate(dateStr) {
	if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false
	const [year, month, day] = dateStr.split('-').map(Number)
	const date = new Date(Date.UTC(year, month - 1, day))
	return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function _listOptions(options) {
	return options.map(option => `${option.id} = ${option.title}`).join('; ')
}

// The server's local date, as YYYY-MM-DD
function _getToday() {
	const now = new Date()
	return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}

function _getWeekday(dateStr) {
	const [year, month, day] = dateStr.split('-').map(Number)
	return new Date(year, month - 1, day).toLocaleDateString('en-US', { weekday: 'long' })
}

// 'audio/webm;codecs=opus' -> 'webm', 'audio/mp4' (Safari) -> 'mp4'
function _getFileExt(mimeType) {
	return mimeType.split(';')[0].split('/')[1] || 'webm'
}

function _getEnv(name) {
	const value = process.env[name]
	if (!value) throw _makeError(`Voice tasks need ${name} in backend/.env`, 500)
	return value
}

function _makeError(msg, status) {
	const err = new Error(msg)
	err.status = status
	return err
}
