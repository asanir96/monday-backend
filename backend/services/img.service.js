import { randomUUID } from 'node:crypto'
import { logger } from './logger.service.js'

// Profile pictures we don't host break: Google's photo server answers hotlinks with 429 after a few loads.
// Copying a picture to our own Cloudinary (an unsigned upload by URL) keeps it loading.
const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || 'cvkpdprz'
const UPLOAD_PRESET = process.env.CLOUDINARY_UPLOAD_PRESET || 'ml_default'
const OUR_PREFIX = `https://res.cloudinary.com/${CLOUD_NAME}/`

export const imgService = {
    isHosted,
    toCloudinary,
}

function isHosted(url) {
    return !url || !/^https?:\/\//.test(url) || url.startsWith(OUR_PREFIX)
}

// Returns our copy's URL, or the original when it's already ours or the copy fails
async function toCloudinary(url) {
    if (isHosted(url)) return url

    const formData = new FormData()
    formData.append('file', url)
    formData.append('upload_preset', UPLOAD_PRESET)
    formData.append('folder', 'monday/avatars')
    // the preset names files after their source otherwise, and two people's "photo.jpg" would overwrite each other
    formData.append('public_id', randomUUID())

    try {
        const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, {
            method: 'POST',
            body: formData,
        })
        const data = await res.json()
        if (!res.ok || !data.secure_url) throw new Error(data.error?.message || res.status)
        return data.secure_url
    } catch (err) {
        logger.warn(`img.service - could not copy ${url} to Cloudinary: ${err.message}`)
        return url
    }
}
