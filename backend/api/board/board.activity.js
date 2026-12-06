import { makeId } from '../../services/util.service.js'

// The task's activity log is built here, on the server: when a board is saved, the saved board is
// compared with the one in the DB, and every change to a task becomes an activity.
// The client never writes activities itself, so it cannot lose or fake them.
//
// An activity (board.activities):
// {
//   id, type, createdAt,
//   byMember: { _id, fullname, imgUrl },
//   group: { id, title },          // the task's group (after the change)
//   task: { id, title },           // the task's title (after the change)
//   column: { id, type, title },   // type 'value' only: the column that changed
//   from, to                       // 'value' / 'title' / 'moved': the old and new value
// }
// types: 'created' | 'removed' | 'title' | 'moved' (to another group) | 'value' (a column's value)
// from/to of a 'value' are stored raw (status id, member ids, a date string...) - the client
// renders them with the board's labels and members. Files are stored by name only.

export function getTaskActivities(prevBoard, board, byMember) {
    const prevTasks = _getTasksById(prevBoard)
    const tasks = _getTasksById(board)
    const columns = board.columns || []
    const createdAt = Date.now()
    const activities = []

    function addActivity(type, { task, group }, fields = {}) {
        activities.push({
            id: 'a' + makeId(),
            type,
            createdAt,
            byMember,
            group: { id: group.id, title: group.title },
            task: { id: task.id, title: task.title },
            ...fields,
        })
    }

    for (const [taskId, curr] of tasks) {
        const prev = prevTasks.get(taskId)
        if (!prev) {
            addActivity('created', curr)
            continue
        }

        if (prev.task.title !== curr.task.title) {
            addActivity('title', curr, { from: prev.task.title, to: curr.task.title })
        }
        if (prev.group.id !== curr.group.id) {
            addActivity('moved', curr, { from: prev.group.title, to: curr.group.title })
        }

        for (const column of columns) {
            const from = _toLogValue(column.type, prev.task.values?.[column.id])
            const to = _toLogValue(column.type, curr.task.values?.[column.id])
            if (_isSameValue(from, to)) continue
            addActivity('value', curr, {
                column: { id: column.id, type: column.type, title: column.title },
                from,
                to,
            })
        }
    }

    for (const [taskId, prev] of prevTasks) {
        if (!tasks.has(taskId)) addActivity('removed', prev)
    }

    return activities
}

// taskId -> { task, group }
function _getTasksById(board) {
    const tasksById = new Map()
    for (const group of board?.groups || []) {
        for (const task of group.tasks || []) tasksById.set(task.id, { task, group })
    }
    return tasksById
}

// What the log keeps of a value: files by name (not the whole upload object), the rest as is
function _toLogValue(columnType, value) {
    if (columnType === 'files' && Array.isArray(value)) return value.map(file => file?.name || '')
    return value
}

// undefined, null, '' and [] are all "empty" - a new column fills its cells with '' or [],
// and that is not a change anybody made
function _isSameValue(a, b) {
    if (_isEmpty(a) && _isEmpty(b)) return true
    return JSON.stringify(a) === JSON.stringify(b)
}

function _isEmpty(value) {
    if (value === undefined || value === null || value === '') return true
    if (Array.isArray(value)) return value.length === 0
    if (typeof value === 'object') return Object.values(value).every(_isEmpty)
    return false
}
