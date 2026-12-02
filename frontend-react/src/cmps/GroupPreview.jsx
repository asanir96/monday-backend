import { useState } from 'react'
import { Draggable } from '@hello-pangea/dnd'
import { useSelector } from 'react-redux'
import { updateGroup, removeGroup } from '../store/actions/board.actions'
import { showErrorMsg } from '../services/event-bus.service'
import { InlineEdit } from './InlineEdit'
import { Popover } from './Popover'
import { TaskList } from './TaskList'

import { GroupHeader } from './GroupHeader'
import { LabelSummary } from './LabelSummary'
import { statusOptions, priorityOptions } from '../services/board'
import { NumbersSummary } from './NumbersSummary'

// idx: the group's place in the board - the drag and drop needs it
export function GroupPreview({ group, idx }) {
    const [isMenuOpen, setIsMenuOpen] = useState(false)
    const [isGroupExpanded, setIsGroupExpanded] = useState(true)
    const taskCount = group.tasks.length
    const columns = useSelector(storedState => storedState.boardModule.board.columns)

    async function onRenameGroup(title) {
        try {
            await updateGroup({ ...group, title })
        } catch (err) {
            showErrorMsg('Cannot rename group')
        }
    }

    async function onRemoveGroup() {
        setIsMenuOpen(false)
        if (!confirm(`Delete group "${group.title}" and its ${taskCount} item(s)?`)) return
        try {
            await removeGroup(group.id)
        } catch (err) {
            showErrorMsg('Cannot delete group')
        }
    }

    return (
        <Draggable draggableId={group.id} index={idx}>
            {(provided, snapshot) => (
                <section
                    className={`group-preview${snapshot.isDragging ? ' is-dragging' : ''}`}
                    ref={provided.innerRef}
                    {...provided.draggableProps}
                    style={getDragStyle({ ...provided.draggableProps.style, '--group-color': group.style?.color || '#c4c4c4' }, snapshot.isDragging)}
                >
                    <Popover
                        isOpen={isMenuOpen}
                        onClose={() => setIsMenuOpen(false)}
                        className="group-menu"
                        animation="fade"
                        trigger={
                            <button className="btn-icon btn-group-menu" title="Group actions" onClick={() => setIsMenuOpen(isOpen => !isOpen)}>
                                ⋯
                            </button>
                        }
                    >
                        <button className="menu-item danger" onClick={onRemoveGroup}>Delete group</button>
                    </Popover>
                    {/* The header is the drag handle */}
                    {isGroupExpanded && <GroupHeader
                        group={group}
                        isMenuOpen={isMenuOpen}
                        setIsMenuOpen={setIsMenuOpen}
                        onRemoveGroup={onRemoveGroup}
                        provided={provided}
                        onRenameGroup={onRenameGroup}
                        taskCount={taskCount}
                        isGroupExpanded={isGroupExpanded}
                        setIsGroupExpanded={setIsGroupExpanded} />}

                    {isGroupExpanded ?
                        <TaskList group={group} /> :

                        <table className="task-list collapsed">
                            <thead>
                                <tr className="task-row task-list-header">
                                    <th className="cell cell-title">
                                        <GroupHeader
                                            group={group}
                                            isMenuOpen={isMenuOpen}
                                            setIsMenuOpen={setIsMenuOpen}
                                            onRemoveGroup={onRemoveGroup}
                                            provided={provided}
                                            onRenameGroup={onRenameGroup}
                                            isGroupExpanded={isGroupExpanded}
                                            taskCount={taskCount}
                                            setIsGroupExpanded={setIsGroupExpanded} />

                                    </th>

                                    {/* Like monday: the column's title, and its summary (the progress bar) under it */}
                                    {columns.map(column => {
                                        const type = column.type
                                        return getDynamicClassName(type) && <th key={column.id} className={`cell cell-${type}`}>

                                            <div className='column-title'>{column.title}</div>
                                            <DynamicColumnSummary
                                                type={type}
                                                tasks={group.tasks}
                                                columnId={column.id}
                                                priorityOptions={priorityOptions}
                                                statusOptions={statusOptions}

                                            />
                                        </th>
                                    })}
                                    <th className="cell cell-filler" />
                                </tr>
                            </thead>
                        </table>
                    }
                </section>
            )}
        </Draggable>
    )
}


const TITLE_STICKY_LEFT = 44 // .cell-title's sticky `left` (GroupList.css)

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

function DynamicColumnSummary(props) {
    const cmpMap = {
        'status': <LabelSummary {...props} options={props.statusOptions} />,
        'priority': <LabelSummary {...props} options={props.priorityOptions} />,
        'number': <NumbersSummary {...props} />
    }
    return cmpMap[props.type]
}

