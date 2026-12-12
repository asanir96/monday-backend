import Cryptr from 'cryptr'
import bcrypt from 'bcrypt'

import { userService } from '../user/user.service.js'
import { logger } from '../../services/logger.service.js'
import { imgService } from '../../services/img.service.js'

import { OAuth2Client } from 'google-auth-library'

const oAuth2Client = new OAuth2Client(
	process.env.GOOGLE_CLIENT_ID,
	process.env.CLIENT_SECRET,
	'postmessage',
);


const cryptr = new Cryptr(process.env.SECRET || 'Secret-Puk-1234')

export const authService = {
	signup,
	login,
	getLoginToken,
	validateToken,
	googleLogin
}

async function login(username, password) {
	logger.debug(`auth.service - login with username: ${username}`)

	const user = await userService.getByUsername(username)
	if (!user) return Promise.reject('Invalid username or password')

	const match = await bcrypt.compare(password, user.password)
	if (!match) return Promise.reject('Invalid username or password')

	delete user.password
	user._id = user._id.toString()

	// A picture saved before we copied them (or by another sign-in) moves to our Cloudinary now
	if (!imgService.isHosted(user.imgUrl)) {
		const imgUrl = await imgService.toCloudinary(user.imgUrl)
		if (imgUrl !== user.imgUrl) {
			user.imgUrl = imgUrl
			await userService.update(user)
		}
	}
	return user
}

async function signup({ username, password, fullname, imgUrl, isAdmin }) {
	const saltRounds = 10

	logger.debug(`auth.service - signup with username: ${username}, fullname: ${fullname}`)
	if (!username || !password || !fullname) return Promise.reject('Missing required signup information')

	const userExist = await userService.getByUsername(username)
	if (userExist) return Promise.reject('Username already taken')

	const hash = await bcrypt.hash(password, saltRounds)
	imgUrl = await imgService.toCloudinary(imgUrl)
	return userService.add({ username, password: hash, fullname, imgUrl, isAdmin })
}

function getLoginToken(user) {
	const userInfo = {
		_id: user._id,
		fullname: user.fullname,
		score: user.score,
		isAdmin: user.isAdmin,
		imgUrl: user.imgUrl
	}
	return cryptr.encrypt(JSON.stringify(userInfo))
}

function validateToken(loginToken) {
	try {
		const json = cryptr.decrypt(loginToken)
		const loggedinUser = JSON.parse(json)
		return loggedinUser
	} catch (err) {
		console.log('Invalid login token')
	}
	return null
}

async function googleLogin(googleUser) {
	console.log('googleUser',googleUser)
	const { googleId, emailVerified } = googleUser

	if (!emailVerified) throw new Error('Google email is not verified')

	try {
		const existingGoogleUser = await userService.getByGoogleId(googleId)

		if (!existingGoogleUser) {
			const user = await userService.add(googleUser)
			console.log('user',user)
			return user
			
		}
		console.log('existingGoogleUser',existingGoogleUser)
		return existingGoogleUser

	} catch (err) {
		throw err
	}


}