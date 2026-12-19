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
// Free models that answer in the strict schema. When the first is busy or gone, OpenRouter tries the next.
// OPENROUTER_MODEL in .env overrides them: one model, or several separated by commas
const DEFAULT_CHAT_MODELS = ['nvidia/nemotron-3.5-super-vl:free', 'z-ai/glm-5.3:free']

const ACTION_TYPES = ['add_board', 'update_board', 'delete_board', 'add_group', 'update_group', 'move_group', 'delete_group', 'add_task', 'update_task', 'move_task', 'delete_task']
const CLEARABLE_FIELDS = ['status', 'priority', 'date', 'members', 'label']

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

// The model gets the board with its ids and returns { reply, actions }
async function getBoardActions(boardId, txt, loggedinUser) {
	const board = await _getBoard(boardId, loggedinUser)
	const boards = await boardService.query({}, loggedinUser)
	const boardInfo = _getBoardInfo(board, boards)

	const res = await fetch(CHAT_URL, {
		method: 'POST',
		headers: {
			'Authorization': `Bearer ${_getEnv('OPENROUTER_API_KEY')}`,
			'Content-Type': 'application/json',
		},
		body: JSON.stringify({
			models: _getChatModels(),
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
		const message = data.choices?.[0]?.message    // the model's message, from OpenRouter's envelope
		const text = message?.content    // what it wrote: a JSON string
		answer = JSON.parse(text)    // string -> { reply, actions }
	} catch (err) {
		logger.error('OpenRouter returned no JSON', data)
		throw _makeError('The assistant could not answer', 502)
	}
	// The reply as the model wrote it, before _cleanAnswer, so a bad one can be found later
	logger.info('Board assistant answer', { txt, reply: answer?.reply, actionCount: answer?.actions?.length })
	return _cleanAnswer(answer, boardInfo)
}

function _getChatModels() {
	const models = (process.env.OPENROUTER_MODEL || '').split(',').map(model => model.trim()).filter(Boolean)
	return models.length ? models : DEFAULT_CHAT_MODELS
}

async function _getBoard(boardId, loggedinUser) {
	try {
		return await boardService.getById(boardId, loggedinUser)
	} catch (err) {
		throw _makeError('Board not found', 404)
	}
}

// Values come from the first column of each type - the same columns the frontend changes
function _getBoardInfo(board, boards) {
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
		boardId: String(board._id),
		title: board.title,
		boards: boards.map(({ _id, title, isStarred }) => ({ _id: String(_id), title, isStarred: !!isStarred })),
		groups: groups.map(({ id, title }) => ({ id, title })),
		tasks,
		members: (board.members || []).map(({ _id, fullname }) => ({ _id: String(_id), fullname })),
		labels: (board.labels || []).map(({ id, title }) => ({ id, title })),
		today: _getToday(),
	}
}

function _getSystemPrompt({ boardId, title, boards, groups, tasks, members, labels, today }) {
	return `You are the assistant of a monday.com-style board called "${title}". The user asks you, in English or Hebrew,
to change the board or asks a question about it. Answer with JSON: "reply" and "actions".
- reply: a short answer in the language the user spoke. Say what you did, or answer the question.
  Write it the way a teammate would say it, in one or two plain sentences, with names (not ids).
  Never put JSON, code, ids, field names or null in reply: the changes go only in actions.
  If the request is unclear or a task doesn't exist, say so and return no actions.
- actions: the changes to make, in order (empty for a question). Each action has every field; use null for what it doesn't set.
  add_board: title (in the user's language). Creates a new board.
    Every add_group and add_task after it goes into the new board, with groupId null (this board's ids don't exist there).
    So for "a board X with a group Y and a task A": add_board X, add_group Y, add_task A.
    Put add_group / add_task for THIS board before add_board. The other actions always change the boards below.
  update_board: boardId (any board below, this one too), a new title and/or isStarred (true = star, false = unstar).
  delete_board: boardId. Only when the user clearly asked to delete that board. Deleting THIS board must be the last action.
  add_group: title (in the user's language). The group is added at the bottom of the board.
  update_group: groupId and the new title (renames the group).
  move_group: groupId, and beforeGroupId = the group it goes right above. beforeGroupId null = to the bottom.
    "to the top" = above the first group in the list below.
  delete_group: groupId. It deletes the group's tasks too. Only when the user clearly asked to delete the group.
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
Boards: ${boards.map(b => `${b._id} = ${b.title}${b._id === boardId ? ' (this board)' : ''}${b.isStarred ? ' (starred)' : ''}`).join('; ')}
Groups: ${groups.length ? _listOptions(groups) : 'none (add_group makes one; an add_task without a group makes one too)'}
Tasks (JSON): ${JSON.stringify(tasks)}`
}

function _getActionsSchema({ boards, groups, tasks, members, labels }) {
	return {
		type: 'object',
		additionalProperties: false,
		required: ['reply', 'actions'],
		properties: {
			reply: { type: 'string', description: 'One or two plain sentences to the user, in the language they spoke. No JSON, code, ids or null' },
			actions: {
				type: 'array',
				items: {
					type: 'object',
					additionalProperties: false,
					required: ['type', 'boardId', 'taskId', 'groupId', 'beforeGroupId', 'title', 'isStarred', 'statusId', 'priorityId', 'date', 'memberIds', 'labelId', 'clearFields'],
					properties: {
						type: { type: 'string', enum: ACTION_TYPES },
						boardId: _getIdSchema(boards.map(b => b._id)),
						taskId: _getIdSchema(tasks.map(task => task.id)),
						isStarred: { type: ['boolean', 'null'] },
						groupId: _getIdSchema(groups.map(group => group.id)),
						beforeGroupId: _getIdSchema(groups.map(group => group.id)),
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

function _getIdSchema(ids) {
	return ids.length ? { type: ['string', 'null'], enum: [...ids, null] } : { type: 'null' }
}

// The schema is a request, not a guarantee: every action is checked again here
function _cleanAnswer(answer, { boards, groups, tasks, members, labels }) {
	const reply = _cleanReply(answer?.reply, [...boards.map(b => b._id), ...groups.map(group => group.id), ...tasks.map(task => task.id), ...members.map(member => member._id)])
	let isAfterAddBoard = false
	const actions = (Array.isArray(answer?.actions) ? answer.actions : [])
		.map(action => _cleanAction(action, { boards, groups, tasks, members, labels }))
		.filter(Boolean)
		.map(action => {
			if (action.type === 'add_board') isAfterAddBoard = true
			// Its tasks go into the new board, where this board's groups, people and labels don't exist
			else if (isAfterAddBoard && action.type === 'add_task') return { ...action, groupId: null, memberIds: null, labelId: null }
			return action
		})
	return { reply, actions }
}

// A reply that reads like code (braces, null, "Object:", "taskId:") or shows ids is dropped:
// the frontend then says "Done" / "I did not change anything" instead
function _cleanReply(reply, ids) {
	if (typeof reply !== 'string') return ''
	reply = reply.trim()
	const isCodeLike = /[{}]|\bnull\b|\bundefined\b|\bobject\s*:|\[object|\b\w+Ids?\s*[:=]/i.test(reply)
	const hasId = ids.some(id => id && String(id).length >= 4 && reply.includes(String(id)))
	return (isCodeLike || hasId) ? '' : reply
}

function _cleanAction(action, { boards, groups, tasks, members, labels }) {
	const boardId = boards.some(b => b._id === action?.boardId) ? action.boardId : null
	const taskId = tasks.some(task => task.id === action?.taskId) ? action.taskId : null
	const groupId = groups.some(group => group.id === action?.groupId) ? action.groupId : null

	const title = typeof action?.title === 'string' ? action.title.trim().slice(0, 255) : ''

	switch (action?.type) {
		case 'add_board':
			return title ? { type: 'add_board', title } : null
		case 'update_board': {
			const isStarred = typeof action.isStarred === 'boolean' ? action.isStarred : null
			return (boardId && (title || isStarred !== null)) ? { type: 'update_board', boardId, title: title || null, isStarred } : null
		}
		case 'delete_board':
			return boardId ? { type: 'delete_board', boardId } : null
		case 'add_group':
			return title ? { type: 'add_group', title } : null
		case 'update_group':
			return (groupId && title) ? { type: 'update_group', groupId, title } : null
		case 'move_group': {
			if (!groupId) return null
			// null = to the bottom
			const beforeGroupId = groups.some(group => group.id === action.beforeGroupId) ? action.beforeGroupId : null
			if (action.beforeGroupId != null && !beforeGroupId) return null
			if (beforeGroupId === groupId) return null
			return { type: 'move_group', groupId, beforeGroupId }
		}
		case 'delete_group':
			return groupId ? { type: 'delete_group', groupId } : null
		case 'add_task': {
			// null = the last added group, or else the first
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
