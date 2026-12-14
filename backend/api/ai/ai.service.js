import { logger } from '../../services/logger.service.js'
import { boardService } from '../board/board.service.js'
import { STATUS_OPTIONS, PRIORITY_OPTIONS } from '../board/board.options.js'

export const aiService = {
	speechToText,
	getBoardActions,
}

const STT_URL = 'https://api.elevenlabs.io/v1/speech-to-text'
const STT_MODEL_ID = 'scribe_v2'
const CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions'
// Free, with structured outputs. OPENROUTER_MODEL in .env replaces it
const DEFAULT_CHAT_MODEL = 'meta/muse-ember-1.1:free'

const ACTION_TYPES = ['add_group', 'add_task', 'update_task', 'move_task', 'delete_task']
// The fields update_task can empty (clearFields)
const CLEARABLE_FIELDS = ['status', 'priority', 'date', 'members', 'label']

// Recorded audio (a Buffer) -> what was said, in English or Hebrew (ElevenLabs finds the language)
async function speechToText(audio, mimeType) {
	const apiKey = _getEnv('ELEVENLABS_API_KEY')

	const form = new FormData()
	form.append('model_id', STT_MODEL_ID)
	form.append('file', new Blob([audio], { type: mimeType }), `voice-command.${_getFileExt(mimeType)}`)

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

// What the user said -> { reply, actions }: an answer in words, and the changes for the frontend to make.
// The board's groups, tasks and options go to the model with their ids, so it can point at what exists.
// An action is { type, taskId, groupId, title, statusId, priorityId, date, memberIds, labelId, clearFields }:
// - add_group: a new group (title) at the bottom of the board
// - add_task: a new task (title) in groupId, with any of the fields. groupId null = the group of the last
//   add_group before it in the list, or else the first group
//   (a new group has no id yet, so "add a group with these tasks" is add_group, then add_tasks with groupId null)
// - update_task: taskId gets every field that isn't null; clearFields empties the named ones
// - move_task: taskId goes to groupId
// - delete_task: taskId is removed
// Actions with ids that aren't on the board are dropped
async function getBoardActions(boardId, txt, loggedinUser) {
	const board = await _getBoard(boardId, loggedinUser)
	const boardInfo = _getBoardInfo(board)

	const res = await fetch(CHAT_URL, {
		method: 'POST',
		headers: {
			'Authorization': `Bearer ${_getEnv('OPENROUTER_API_KEY')}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			model: process.env.OPENROUTER_MODEL || DEFAULT_CHAT_MODEL,
			temperature: 0,
			messages: [
				{ role: 'system', content: _getSystemPrompt(boardInfo) },
				{ role: 'user', content: txt },
			],
			response_format: {
				type: 'json_schema',
				json_schema: { name: 'board_actions', strict: true, schema: _getActionsSchema(boardInfo) },
			},
			// Only route to models that support the strict schema
			provider: { require_parameters: true },
		}),
	})
	if (!res.ok) {
		logger.error('OpenRouter chat completion failed', res.status, await res.text())
		throw _makeError('The assistant could not answer', 502)
	}

	const data = await res.json()
	let answer
	try {
		answer = JSON.parse(data.choices?.[0]?.message?.content)
	} catch (err) {
		logger.error('OpenRouter returned no JSON', data)
		throw _makeError('The assistant could not answer', 502)
	}
	return _cleanAnswer(answer, boardInfo)
}

// A board id that isn't valid, isn't there, or isn't the user's -> 404, instead of a vague "could not answer"
async function _getBoard(boardId, loggedinUser) {
	try {
		return await boardService.getById(boardId, loggedinUser)
	} catch (err) {
		throw _makeError('Board not found', 404)
	}
}

// What the model needs to know about the board, with plain string ids.
// Each task's values come from the board's first column of each type - the same columns the actions change
function _getBoardInfo(board) {
	const columnIdByType = {}
	for (const column of board.columns || []) {
		if (!columnIdByType[column.type]) columnIdByType[column.type] = column.id
	}
	const groups = (board.groups || []).filter(group => !group.archivedAt)
	const tasks = groups.flatMap(group => (group.tasks || []).map(task => {
		const values = task.values || {}
		return {
			id: task.id,
			title: task.title,
			groupId: group.id,
			statusId: values[columnIdByType.status] || null,
			priorityId: values[columnIdByType.priority] || null,
			date: values[columnIdByType.date] || null,
			memberIds: values[columnIdByType.members] || [],
			labelId: values[columnIdByType.labels] || null,
		}
	}))

	return {
		title: board.title,
		groups: groups.map(({ id, title }) => ({ id, title })),
		tasks,
		members: (board.members || []).map(({ _id, fullname }) => ({ _id: String(_id), fullname })),
		labels: (board.labels || []).map(({ id, title }) => ({ id, title })),
		today: _getToday(),
	}
}

function _getSystemPrompt({ title, groups, tasks, members, labels, today }) {
	return `You are the assistant of a monday.com-style board called "${title}". The user asks you, in English or Hebrew,
to change the board or asks a question about it. Answer with JSON: "reply" and "actions".
- reply: a short answer in the language the user spoke. Say what you did, or answer the question.
  If the request is unclear or a task doesn't exist, say so and return no actions.
- actions: the changes to make, in order (empty for a question). Each action has every field; use null for what it doesn't set.
  add_group: title (in the user's language). The group is added at the bottom of the board.
  add_task: title (in the user's language, without the words that went into other fields), groupId, any fields.
    groupId null = the group of the last add_group before it in this list, or else the first group.
    So for "add a group X with tasks A and B": add_group X, then add_task A and add_task B with groupId null.
  update_task: taskId, and only the fields to change (null = keep). To empty a field, name it in clearFields.
  move_task: taskId and the groupId to move it to.
  delete_task: taskId. Only when the user clearly asked to delete.
Today is ${today} (${_getWeekday(today)}). Resolve relative dates ("tomorrow", "next Sunday", "מחר", "ביום חמישי") from it, as YYYY-MM-DD.
Use only the ids below. Match names loosely (also Hebrew to English and back). Never invent ids.

Statuses: ${_listOptions(STATUS_OPTIONS)}
Priorities: ${_listOptions(PRIORITY_OPTIONS)}
Labels: ${labels.length ? _listOptions(labels) : 'none'}
Members: ${members.length ? members.map(member => `${member._id} = ${member.fullname}`).join('; ') : 'none'}
Groups: ${groups.length ? _listOptions(groups) : 'none (add_group makes one; an add_task without a group makes one too)'}
Tasks (JSON): ${JSON.stringify(tasks)}`
}

// Strict JSON schema: every field is required, the ids are enums of what this board has
function _getActionsSchema({ groups, tasks, members, labels }) {
	return {
		type: 'object',
		additionalProperties: false,
		required: ['reply', 'actions'],
		properties: {
			reply: { type: 'string', description: 'The answer to the user, in the language they spoke' },
			actions: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: ['type', 'taskId', 'groupId', 'title', 'statusId', 'priorityId', 'date', 'memberIds', 'labelId', 'clearFields'],
					properties: {
						type: { type: 'string', enum: ACTION_TYPES },
						taskId: _getIdSchema(tasks.map(task => task.id)),
						groupId: _getIdSchema(groups.map(group => group.id)),
						title: { type: ['string', 'null'] },
						statusId: _getIdSchema(STATUS_OPTIONS.map(option => option.id)),
						priorityId: _getIdSchema(PRIORITY_OPTIONS.map(option => option.id)),
						date: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
						memberIds: {
							type: ['array', 'null'],
							items: members.length ? { type: 'string', enum: members.map(member => member._id) } : { type: 'string' },
						},
						labelId: _getIdSchema(labels.map(label => label.id)),
						clearFields: { type: 'array', items: { type: 'string', enum: CLEARABLE_FIELDS } },
					},
				},
			},
		},
	}
}

// One of the ids, or null. With no ids at all, only null
function _getIdSchema(ids) {
	return ids.length ? { type: ['string', 'null'], enum: [...ids, null] } : { type: 'null' }
}

// The model can still slip (or a provider can ignore the schema), so every action is checked again here.
// Only the fields each action type uses are kept
function _cleanAnswer(answer, { groups, tasks, members, labels }) {
	const reply = typeof answer?.reply === 'string' ? answer.reply.trim() : ''
	const actions = (Array.isArray(answer?.actions) ? answer.actions : [])
		.map(action => _cleanAction(action, { groups, tasks, members, labels }))
		.filter(Boolean)
	return { reply, actions }
}

function _cleanAction(action, { groups, tasks, members, labels }) {
	const taskId = tasks.some(task => task.id === action?.taskId) ? action.taskId : null
	const groupId = groups.some(group => group.id === action?.groupId) ? action.groupId : null

	switch (action?.type) {
		case 'add_group': {
			const title = typeof action.title === 'string' ? action.title.trim().slice(0, 255) : ''
			return title ? { type: 'add_group', title } : null
		}
		case 'add_task': {
			// null means the last added group or the first group; a group that isn't on the board means the model got it wrong
			if (action.groupId != null && !groupId) return null
			const fields = _cleanFields(action, { members, labels })
			if (!fields.title) return null
			return { type: 'add_task', groupId, ...fields }
		}
		case 'update_task': {
			if (!taskId) return null
			const fields = _cleanFields(action, { members, labels })
			const clearFields = Array.isArray(action.clearFields)
				? [...new Set(action.clearFields)].filter(field => CLEARABLE_FIELDS.includes(field))
				: []
			// An update that sets nothing and clears nothing changes nothing
			if (Object.values(fields).every(value => value === null) && !clearFields.length) return null
			return { type: 'update_task', taskId, ...fields, clearFields }
		}
		case 'move_task':
			return (taskId && groupId) ? { type: 'move_task', taskId, groupId } : null
		case 'delete_task':
			return taskId ? { type: 'delete_task', taskId } : null
		default:
			return null
	}
}

// A field that is null (or empty) means "not said"
function _cleanFields(fields, { members, labels }) {
	const title = typeof fields.title === 'string' ? fields.title.trim().slice(0, 255) : ''
	const memberIds = Array.isArray(fields.memberIds)
		? [...new Set(fields.memberIds)].filter(memberId => members.some(member => member._id === memberId))
		: []

	return {
		title: title || null,
		statusId: _keepIfIn(fields.statusId, STATUS_OPTIONS),
		priorityId: _keepIfIn(fields.priorityId, PRIORITY_OPTIONS),
		date: _isRealDate(fields.date) ? fields.date : null,
		memberIds: memberIds.length ? memberIds : null,
		labelId: _keepIfIn(fields.labelId, labels),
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
	if (!value) throw _makeError(`The board assistant needs ${name} in backend/.env`, 500)
	return value
}

function _makeError(msg, status) {
	const err = new Error(msg)
	err.status = status
	return err
}
