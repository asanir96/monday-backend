import { useState } from 'react'
import { Link } from 'react-router-dom'

import { Icon } from './Icon'
import { Popover } from './Popover'

const MAX_AVATARS = 3

// One board in the boards table: open (link), star it, and a ⋯ menu to rename (inline) or delete it
export function BoardTableRow({ board, onRename, onDelete, onToggleStar }) {
    const [isEditing, setIsEditing] = useState(false)
    const [titleDraft, setTitleDraft] = useState('')
    const [isMenuOpen, setIsMenuOpen] = useState(false)

    const groups = board.groups || []
    const tasks = groups.flatMap(group => group.tasks || [])
    const taskCount = tasks.length
    const owner = board.createdBy
    const members = board.members || []
    const donePercent = _getDonePercent(board, tasks)

    function onStartEdit() {
        setIsMenuOpen(false)
        setTitleDraft(board.title)
        setIsEditing(true)
    }

    function onSaveTitle() {
        setIsEditing(false)
        const title = titleDraft.trim()
        if (!title || title === board.title) return
        onRename(title)
    }

    function onTitleKeyDown(ev) {
        if (ev.key === 'Enter') ev.target.blur() // blur saves
        if (ev.key === 'Escape') setIsEditing(false) // unmounts the input without saving
    }

    function onDeleteClick() {
        setIsMenuOpen(false)
        onDelete()
    }

    return (
        <tr className={`board-table-row${isMenuOpen ? ' menu-open' : ''}`}>
            <td className="col-star">
                <button
                    className={`btn-board-star${board.isStarred ? ' starred' : ''}`}
                    title={board.isStarred ? 'Remove from favorites' : 'Add to favorites'}
                    aria-pressed={!!board.isStarred}
                    onClick={onToggleStar}>
                    <Icon name={board.isStarred ? 'starFull' : 'starOutline'} section="boardInfo" />
                </button>
            </td>

            <td className="col-title">
                <div className="board-title">
                    <Icon name="boardTypeMain" section="boardInfo" className="board-icon" />
                    {isEditing
                        ? <input
                            className="board-title-input"
                            value={titleDraft}
                            autoFocus
                            onFocus={ev => ev.target.select()}
                            onChange={ev => setTitleDraft(ev.target.value)}
                            onBlur={onSaveTitle}
                            onKeyDown={onTitleKeyDown}
                        />
                        : <Link to={`/board/${board._id}`} className="board-link">{board.title}</Link>
                    }
                </div>
            </td>

            <td className="col-created-by">
                {owner
                    ? <div className="board-owner">
                        {owner.imgUrl
                            ? <img className="board-owner-img" src={owner.imgUrl} alt="" />
                            : <span className="board-owner-img">{owner.fullname?.charAt(0)}</span>}
                        <span>{owner.fullname}</span>
                    </div>
                    : '-'}
            </td>

            <td className="col-members">
                {members.length
                    ? <div className="board-members">
                        {members.slice(0, MAX_AVATARS).map(member => (
                            member.imgUrl
                                ? <img key={member._id} className="board-owner-img" src={member.imgUrl} alt={member.fullname} title={member.fullname} />
                                : <span key={member._id} className="board-owner-img" title={member.fullname}>{member.fullname?.charAt(0)}</span>
                        ))}
                        {members.length > MAX_AVATARS && <span className="board-owner-img board-members-more">+{members.length - MAX_AVATARS}</span>}
                    </div>
                    : '-'}
            </td>

            <td className="col-count col-groups">{groups.length}</td>
            <td className="col-count">{taskCount}</td>

            {/* How many of the items are Done (in the board's first Status column) */}
            <td className="col-progress">
                {donePercent === null
                    ? '-'
                    : <div className="board-progress" title={`${donePercent}% done`}>
                        <span className="board-progress-bar"><span style={{ width: `${donePercent}%` }} /></span>
                        <span className="board-progress-txt">{donePercent}%</span>
                    </div>}
            </td>

            <td className="col-actions">
                <Popover
                    isOpen={isMenuOpen}
                    onClose={() => setIsMenuOpen(false)}
                    className="board-menu"
                    animation="expand"
                    trigger={
                        <button className="btn-board-menu" title="Board actions" onClick={() => setIsMenuOpen(isOpen => !isOpen)}>⋯</button>
                    }
                >
                    <button className="board-menu-item" onClick={onStartEdit}>Rename</button>
                    <button className="board-menu-item danger" onClick={onDeleteClick}>Delete</button>
                </Popover>
            </td>
        </tr>
    )
}

// The % of the board's items whose Status is Done - null when there's nothing to measure
function _getDonePercent(board, tasks) {
    const statusColumn = (board.columns || []).find(column => column.type === 'status')
    if (!statusColumn || !tasks.length) return null
    const doneCount = tasks.filter(task => task.values?.[statusColumn.id] === 'done').length
    return Math.round(doneCount / tasks.length * 100)
}
