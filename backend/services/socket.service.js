import { Server } from 'socket.io'

import { logger } from './logger.service.js'
import { authService } from '../api/auth/auth.service.js'
import { boardService } from '../api/board/board.service.js'

var gIo = null

// The rooms: a user's sockets (every tab they have open) and the sockets watching a board
const userRoom = userId => `user:${userId}`
const boardRoom = boardId => `board:${boardId}`

export function setupSocketAPI(http) {
    gIo = new Server(http, {
        // In production the frontend is served by this server (same origin) - only the dev frontend needs CORS.
        // credentials: the browser sends the loginToken cookie with the connection (see _getLoggedinUser)
        cors: process.env.NODE_ENV === 'production' ? undefined : {
            origin: ['http://127.0.0.1:3000', 'http://localhost:3000', 'http://127.0.0.1:5173', 'http://localhost:5173'],
            credentials: true,
        },
    })

    // Who is connecting - from the login cookie, never from what the client says it is.
    // The frontend reconnects on login / logout, so a socket always belongs to the user of its cookie
    gIo.use((socket, next) => {
        const loggedinUser = _getLoggedinUser(socket)
        if (loggedinUser) {
            socket.data.userId = loggedinUser._id
            socket.data.isAdmin = !!loggedinUser.isAdmin
            socket.join(userRoom(loggedinUser._id))
        }
        next()
    })

    gIo.on('connection', socket => {
        logger.info(`New connected socket [id: ${socket.id}] user: ${socket.data.userId || 'none'}`)
        socket.on('disconnect', () => {
            logger.info(`Socket disconnected [id: ${socket.id}]`)
            _onSocketDisconnected(socket).catch(err => logger.error('presence (disconnect) failed',err))
        })

        // The board this socket shows - it gets the board's changes until it leaves it (or watches another).
        // Only a member of the board (or an admin) may join its room
        socket.on('board-watch', async boardId => {
            _leaveBoardRooms(socket)
            if (!socket.data.userId || typeof boardId !== 'string') return
            try {
                await boardService.getById(boardId, { _id: socket.data.userId, isAdmin: socket.data.isAdmin })
                socket.join(boardRoom(boardId))
                logger.info(`Socket [id: ${socket.id}] is watching board ${boardId}`)
            } catch (err) {
                logger.warn(`Socket [id: ${socket.id}] may not watch board ${boardId}`)
            }
        })
        socket.on('board-unwatch', () => _leaveBoardRooms(socket))

        // The course template's chat (pages/Chat.jsx)
        socket.on('chat-set-topic', topic => {
            if (socket.myTopic === topic) return
            if (socket.myTopic) {
                socket.leave(socket.myTopic)
                logger.info(`Socket is leaving topic ${socket.myTopic} [id: ${socket.id}]`)
            }
            socket.join(topic)
            socket.myTopic = topic
        })
        socket.on('chat-send-msg', msg => {
            logger.info(`New chat msg from socket [id: ${socket.id}], emitting to topic ${socket.myTopic}`)
            gIo.to(socket.myTopic).emit('chat-add-msg', msg)
        })
        socket.on('user-watch', userId => {
            logger.info(`user-watch from socket [id: ${socket.id}], on user ${userId}`)
            socket.join('watching:' + userId)
        })

        _onSocketConnected(socket).catch(err => logger.error('presence (connect) failed', err))
    })
}

// A board's event, to the sockets watching the board and to the given users (their sidebar and boards page
// show the board too). A socket in several of these rooms still gets it once.
// exceptSocketId: the socket that made the change - it already has it
function emitToBoard({ type, data, boardId = null, userIds = [], exceptSocketId = null }) {
    const rooms = userIds.map(userRoom)
    if (boardId) rooms.push(boardRoom(boardId))
    if (!rooms.length) return

    logger.info(`Emitting ${type} to ${rooms.join(', ')}`)
    let emitter = gIo.to(rooms)
    if (exceptSocketId) emitter = emitter.except(exceptSocketId)
    emitter.emit(type, data)
}

// Takes users out of a board's room (they were removed from the board, or it was deleted)
function leaveBoard({ boardId, userIds }) {
    if (!userIds.length) return
    gIo.in(userIds.map(userRoom)).socketsLeave(boardRoom(boardId))
}

function emitTo({ type, data, label }) {
    if (label) gIo.to('watching:' + label.toString()).emit(type, data)
    else gIo.emit(type, data)
}

// To every socket (tab) of a user
function emitToUser({ type, data, userId }) {
    logger.info(`Emitting event: ${type} to user: ${userId}`)
    gIo.to(userRoom(userId.toString())).emit(type, data)
}

// If possible, send to all sockets BUT the current user's
// Optionally, broadcast to a room / to all
async function broadcast({ type, data, room = null, userId }) {
    userId = userId.toString()

    logger.info(`Broadcasting event: ${type}`)
    const excludedSocket = await _getUserSocket(userId)
    if (room && excludedSocket) {
        logger.info(`Broadcast to room ${room} excluding user: ${userId}`)
        excludedSocket.broadcast.to(room).emit(type, data)
    } else if (excludedSocket) {
        logger.info(`Broadcast to all excluding user: ${userId}`)
        excludedSocket.broadcast.emit(type, data)
    } else if (room) {
        logger.info(`Emit to room: ${room}`)
        gIo.to(room).emit(type, data)
    } else {
        logger.info(`Emit to all`)
        gIo.emit(type, data)
    }
}

function _leaveBoardRooms(socket) {
    for (const room of socket.rooms) {
        if (room.startsWith('board:')) socket.leave(room)
    }
}

async function _getOnlineUsersIds() {
    const sockets = await gIo.fetchSockets()
    const userIds = sockets.map(socket => socket.data.userId)
    const onlineUserIds = userIds.filter(id => !!id)
    return [...new Set(onlineUserIds)]
}

// The user of the socket's loginToken cookie (the same cookie the REST API reads), or null
function _getLoggedinUser(socket) {
    const cookies = socket.handshake.headers.cookie || ''
    const loginTokenCookie = cookies.split(';').map(cookie => cookie.trim()).find(cookie => cookie.startsWith('loginToken='))
    if (!loginTokenCookie) return null
    return authService.validateToken(decodeURIComponent(loginTokenCookie.slice('loginToken='.length)))
}

// fetchSockets() returns copies that keep only id, handshake, rooms and data - so the user id is in socket.data
async function _getUserSocket(userId) {
    const sockets = await gIo.fetchSockets()
    return sockets.find(socket => socket.data.userId === userId)
}

async function _onSocketDisconnected(socket) {
    const { userId } = socket.data
    if (!userId) return
    // At 'disconnect' the socket has already left its rooms, so this counts only the user's other tabs
    const userSockets = await gIo.in(userRoom(userId)).fetchSockets()
    if (!userSockets.length) gIo.emit('user-offline', userId)
}

async function _onSocketConnected(socket) {
    // console.log('_getOnlineUsersIds',_getOnlineUsersIds())
    socket.emit('online-users',await _getOnlineUsersIds())

    if (!socket.data.userId) return

    gIo.except(userRoom(socket.data.userId)).emit('user-online', socket.data.userId)
}

export const socketService = {
    // set up the sockets service and define the API
    setupSocketAPI,
    // a board's change, to the sockets watching it and to the given users
    emitToBoard,
    // take users out of a board's room
    leaveBoard,
    // emit to everyone / everyone in a specific room (label)
    emitTo,
    // emit to a specific user (all their tabs)
    emitToUser,
    // Send to all sockets BUT the current user's - if found
    // (otherwise broadcast to a room / to all)
    broadcast,
}
