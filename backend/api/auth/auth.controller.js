import { authService } from './auth.service.js'
import { logger } from '../../services/logger.service.js'
import { OAuth2Client } from 'google-auth-library'
import { verifyGoogleToken } from './oauth.service.js';
import { socketService } from '../../services/socket.service.js';
const oAuth2Client = new OAuth2Client(
	process.env.GOOGLE_CLIENT_ID,
	process.env.CLIENT_SECRET,
	'postmessage',
);

export async function login(req, res) {
	const { username, password } = req.body
	try {
		const user = await authService.login(username, password)
		const loginToken = authService.getLoginToken(user)

		logger.info('User login: ', user)

		res.cookie('loginToken', loginToken, { sameSite: 'None', secure: true })
		res.json(user)
		socketService.broadcast({ type: 'user-logged-in', userId: user._id})
	} catch (err) {
		logger.error('Failed to Login ' + err)
		res.status(401).send({ err: 'Failed to Login' })
	}
}

export async function signup(req, res) {
	try {
		const credentials = req.body

		// Never log passwords
		// logger.debug(credentials)

		const account = await authService.signup(credentials)
		logger.debug(`auth.route - new account created: ` + JSON.stringify(account))

		const user = await authService.login(credentials.username, credentials.password)
		logger.info('User signup:', user)

		const loginToken = authService.getLoginToken(user)
		res.cookie('loginToken', loginToken, { sameSite: 'None', secure: true })
		res.json(user)
	} catch (err) {
		logger.error('Failed to signup ' + err)
		res.status(400).send({ err: 'Failed to signup', msg: err })
	}
}

export async function logout(req, res) {
	try {
		res.clearCookie('loginToken')
		res.send({ msg: 'Logged out successfully' })
	} catch (err) {
		res.status(400).send({ err: 'Failed to logout' })
	}
}

export async function loginWithGoogle(req, res) {
	try {
		const { credentials } = req.body
		const { sub, email, email_verified, family_name, given_name, picture, name } = await verifyGoogleToken(credentials)

		const loggingInUser = {
			googleId: sub,
			email,
			username: name,
			emailVerified: email_verified,
			fullname: `${given_name}${family_name ? ' ' + family_name : ''}`,
			imgUrl: picture
		}
		const user = await authService.googleLogin(loggingInUser)
		const loginToken = authService.getLoginToken(user)
		
		res.cookie('loginToken', loginToken, { sameSite: 'None', secure: true })
		res.json(user)
	} catch (err) {
		logger.error(err)
		throw err
	}
}