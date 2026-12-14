// The status and priority labels every board has (custom labels live on the board: board.labels).
// This is the one place they are defined: the AI assistant uses them here,
// and the frontend gets them from GET /api/board/options
export const STATUS_OPTIONS = [
	{ id: 'done', title: 'Done', color: '#00c875' },
	{ id: 'workingOnIt', title: 'Working on it', color: '#fdab3d' },
	{ id: 'inProgress', title: 'In progress', color: '#579bfc' },
	{ id: 'stuck', title: 'Stuck', color: '#df2f4a' },
	{ id: 'notStarted', title: 'Not started', color: '#797e93' },
]

// monday's default priority labels
export const PRIORITY_OPTIONS = [
	{ id: 'critical', title: 'Critical', color: '#333333' },
	{ id: 'high', title: 'High', color: '#401694' },
	{ id: 'medium', title: 'Medium', color: '#5559df' },
	{ id: 'low', title: 'Low', color: '#579bfc' },
]
