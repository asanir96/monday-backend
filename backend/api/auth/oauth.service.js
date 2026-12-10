import { OAuth2Client } from 'google-auth-library'

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID)

export async function verifyGoogleToken(credentials) {

    const ticket = await client.verifyIdToken({
        idToken:credentials,
        audience: process.env.GOOGLE_CLIENT_ID
    })

    return ticket.getPayload()
}