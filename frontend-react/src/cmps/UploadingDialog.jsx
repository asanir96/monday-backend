import { useEffect, useState } from "react"
import { useDispatch, useSelector } from "react-redux"

import { SET_CURR_UPLOADING_FILES, SET_FILE_UPLOAD_PROGRESS } from "../store/reducers/board.reducer";
import { Popover } from "./Popover"
import LinearProgress from '@mui/material/LinearProgress';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faPlus, faFileCsv, faFileWord, faX, faFilePdf, faFileImage } from '@fortawesome/free-solid-svg-icons'
import { faFile } from '@fortawesome/free-regular-svg-icons'
import CloseIcon from '@mui/icons-material/Close';
import { Icon } from "./Icon";
import { Tooltip } from "@mui/material";

export function UploadingDialog() {
    const progress = useSelector(storedState => storedState.boardModule.fileUploadProgress)
    const currUploadingFiles = useSelector(storedState => storedState.boardModule.currUploadingFiles)
    const [isOpen, setIsOpen] = useState(false)
    const dispatch = useDispatch()

    useEffect(() => {
        if (currUploadingFiles.length) setIsOpen(true)
    }, [currUploadingFiles])

    function getFileIcons(fileType) {
        switch (fileType) {
            case 'application/pdf':
                return <Icon section="fileIcons" name="pdf" />
            case 'image/png':
                return <FontAwesomeIcon style={{ color: '#8E44AD' }} className="file-input-icon" icon={faFileImage} />
            case 'text/csv':
                return <FontAwesomeIcon style={{ color: '#217346' }} className="file-input-icon" icon={faFileCsv} />
            case 'application/msword':
                return <FontAwesomeIcon style={{ color: '#2B579A' }} className="file-input-icon" icon={faFileWord} />
            case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
                return <FontAwesomeIcon style={{ color: '#2B579A' }} className="file-input-icon" icon={faFileWord} />
            default:
                return <FontAwesomeIcon className="file-input-icon" icon={faFile} />
        }
    }

    function onCloseUploadingDialog() {
        dispatch({ type: SET_CURR_UPLOADING_FILES, currUploadingFiles: [] })
        dispatch({ type: SET_FILE_UPLOAD_PROGRESS, fileUploadProgress: 0 })
        setIsOpen(false)
    }

    if (!isOpen) return null

    return <Popover
        isOpen={isOpen}
        onClose={() => { }}
        className="uploading-dialog"
    >
        <Tooltip title="Close" style={{ zIndex: 1001 }}>
            <button onClick={onCloseUploadingDialog}><CloseIcon /></button>
        </Tooltip>
        <h3>Uploading files</h3>

        <section className="uploading-content">
            {currUploadingFiles.map((file, idx) => {
                const isLatestFile = idx === currUploadingFiles.length - 1

                return <div className="file">
                    <div className="file-info">
                        <div className="file-title">{`${file && file.name}`}</div>
                        <div className="file-size">{getCalculatedFileSize(file && file.size)}</div>
                    </div>

                    <div className="file-icon">
                        {file && getFileIcons(file.type)}
                    </div>

                    <div className="file-progress-text">
                        {isLatestFile && progress < 100 ?
                            `Uploading... ${progress}%` :
                            'Uploaded successfully!'}
                    </div>

                    {isLatestFile && <div className="file-progress-bar">
                        {progress < 100 && < LinearProgress
                            variant="determinate"
                            value={progress}
                            aria-label="Export data"
                        />}
                    </div>
                    }
                </div>
            })}

        </section>
    </Popover>
}

function getCalculatedFileSize(size) {
    const fileSize = { size: size / 1000, unit: 'kb' }

    if (fileSize.size > 100) {
        fileSize.size /= 100
        fileSize.unit = 'mb'
    }

    if (fileSize.size > 1000) {
        fileSize.size /= 1000
        fileSize.unit = 'gb'
    }

    return `${Math.round(fileSize.size, 2)}${fileSize.unit}`

}