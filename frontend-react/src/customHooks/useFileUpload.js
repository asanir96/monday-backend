import { makeId } from "../services/util.service"

export const useFileUpload = (file, onProgress) => {
    return new Promise((resolve, reject) => {
        const cloudName = 'cvkpdprz'
        const uploadPreset = 'ml_default'

        const formData = new FormData()
        formData.append('file', file)
        formData.append('upload_preset', uploadPreset)
        formData.append('public_id', makeId(12))
        formData.append('folder', 'monday')
        const xhr = new XMLHttpRequest()

        xhr.open(
            'POST',
            `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`
        )

        // Track upload progress
        xhr.upload.addEventListener('progress', (ev) => {
            if (ev.lengthComputable) {
                const percent = Math.round(
                    (ev.loaded / ev.total) * 100
                )

                onProgress(percent)
            }
        })

        xhr.addEventListener('load', () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                resolve(JSON.parse(xhr.responseText))
            } else {
                reject(new Error('Upload failed'))
            }
        })

        xhr.addEventListener('error', () => {
            reject(new Error('Network error'))
        })

        xhr.send(formData)
    })
}
