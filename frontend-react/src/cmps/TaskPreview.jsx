import { useState } from 'react'
import { Draggable } from '@hello-pangea/dnd'
import { Link } from 'react-router-dom'

import { updateTask, removeTask, updateBoardOptimistic } from '../store/actions/board.actions'
import { showErrorMsg } from '../services/event-bus.service'
import { InlineEdit } from './InlineEdit'
import { Popover } from './Popover'
import { StatusPicker } from './StatusPicker'
import { PriorityPicker } from './PriorityPicker'
import { DatePicker } from './DatePicker'
import { TaskFile } from './TaskFile'
import { useSelector } from 'react-redux'
import { LabelPicker } from './LabelPicker'
import { boardService, columnTypeOptions } from '../services/board'
import { NumberPicker } from './NumberPicker'
import { TaskMembers } from './TaskMembers'
import { TaskText } from './TaskText'
// One task row. Title is editable, status, priority + due date have pickers; owner is display-only for now (picker comes later)
// idx: the task's place in its group - the drag and drop needs it
export function TaskPreview({ task, idx, groupId }) {
    const [isMenuOpen, setIsMenuOpen] = useState(false)
    const columns = useSelector(storedState => storedState.boardModule.board.columns)
    const board = useSelector(storedState => storedState.boardModule.board)

    async function onRenameTask(title) {
        try {
            await updateTask(groupId, { ...task, title })
        } catch (err) {
            showErrorMsg('Cannot rename item')
        }
    }

    // Used by the cell pickers: onUpdateTaskField('status', 'done')
    async function onUpdateTaskField(columnId, value) {
        try {
            await updateTask(groupId, { ...task, values: { ...task.values, [columnId]: value } })
        } catch (err) {
            const columnTitle = columns.find(column => column.id === columnId).title
            showErrorMsg(`Cannot update ${columnTitle}`)
        }
    }

    async function onRemoveTask() {
        setIsMenuOpen(false)
        try {
            await removeTask(groupId, task.id)
        } catch (err) {
            showErrorMsg('Cannot delete item')
        }
    }

    return (
        <Draggable draggableId={task.id} index={idx}>
            {(provided, snapshot) => (

                <tr
                    className={`task-row task-preview${snapshot.isDragging ? ' is-dragging' : ''}${snapshot.isDropAnimating ? ' is-dropping' : ''}`}
                    ref={provided.innerRef}
                    {...provided.draggableProps}
                    style={getDragStyle(provided.draggableProps.style, snapshot.isDragging)}

                    {...provided.dragHandleProps}>

                    <td className="cell cell-actions">
                        <Popover
                            isOpen={isMenuOpen}
                            onClose={() => setIsMenuOpen(false)}
                            className="task-menu"
                            animation="expand"
                            trigger={
                                <button className="btn-icon" title="Item actions" onClick={() => setIsMenuOpen(isOpen => !isOpen)}>⋯</button>
                            }
                        >

                            <button className="menu-item danger" onClick={onRemoveTask}>Delete item</button>
                        </Popover>
                    </td>

                    <td className="cell cell-title">
                        <div className="task-title-wrap">
                            <InlineEdit className="task-title" value={task.title} placeholder="Item name" onSave={onRenameTask} />
                            {/* Opens the task's side panel (TaskDetails, a nested route of the board) */}
                            <Link to={`/board/${board._id}/task/${task.id}`} className="btn-open-task" title="Open item">
                                ⤢ Open
                            </Link>
                        </div>
                    </td>

                    {/* Every column's cell - the people (Owner) too: a 'members' column like the rest */}
                    {columns.map(column => {
                        const { type, id: columnId } = column
                        const taskValues = task.values
                        return getDynamicClassName(type) && <td className={`cell cell-${type}`}>
                            <DynamicColumn
                                cmpType={type}
                                options={board.labels}
                                members={board.members}
                                value={taskValues[columnId]}
                                onChange={value => onUpdateTaskField(columnId, value)} />
                        </td>
                    })}

                    {/* The row's line runs on to the board's right edge (TaskList's last two columns) */}
                    <td className="cell cell-filler" colSpan={2} />
                </tr>
            )}
        </Draggable>
    )
}

const TITLE_STICKY_LEFT = 38 // .cell-title's sticky `left` (GroupList.css)

function getDragStyle(style, isDragging) {
    if (!isDragging || style.left === undefined) return style
    const scroller = document.querySelector('.group-list').getBoundingClientRect()
    const visibleLeft = scroller.left + TITLE_STICKY_LEFT // where the Task cell sits at rest
    const leftCut = Math.max(0, visibleLeft - style.left)
    const rightCut = Math.max(0, style.left + style.width - scroller.right)
    return {
        ...style,
        clipPath: `inset(0 ${rightCut}px 0 ${leftCut}px)`,
        '--title-shift': `${leftCut}px`,
    }
}
function DynamicColumn(props) {
    const cmpMap = {
        'status': <StatusPicker {...props} />,
        'priority': <PriorityPicker {...props} />,
        'labels': <LabelPicker {...props} />,
        'date': <DatePicker {...props} />,
        'text': <TaskText {...props} />,
        'files': <TaskFile {...props} />,
        'number': <NumberPicker {...props} />,
        'members': <TaskMembers {...props} />

    }
    return cmpMap[props.cmpType]
}

function getDynamicField(cmp) {
    const cmpFieldMap = {
        'StatusPicker': 'status',
        'PriorityPicker': 'priority',
        'DatePicker': 'dueDate',
        'TaskText': 'description',
        'TaskFile': 'files'
    }

    return cmpFieldMap[cmp]

}

function getDynamicClassName(cmp) {
    const cmpFieldMap = {
        'status': 'status',
        'labels': 'status',
        'priority': 'priority',
        'date': 'date',
        'text': 'status',
        'files': 'status',
        'number': 'status',
        'members': 'owner'
    }

    return cmpFieldMap[cmp]

}
