import { photoLimits, type Photo } from '@tripboard/shared'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/http'
import {
  appendUploadOptions,
  getQuota,
  knownMaxFileBytes,
} from '../images/client'
import { photoErrorMessage, tooLargeMessage } from '../images/reasons'
import { uploadPhoto } from './client'
import { buildPhotoForm, readPhotoMeta, type PhotoMeta } from './exif'

export const locationsKey = 'photoLocations'

/** *Use photo locations*: kept per device, on by default (R-47-08). */
function readLocations(): boolean {
  try {
    return window.localStorage.getItem(locationsKey) !== '0'
  } catch {
    return true
  }
}

function storeLocations(value: boolean) {
  try {
    window.localStorage.setItem(locationsKey, value ? '1' : '0')
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
}

export type UploadItem = {
  key: string
  file: File
  meta: PhotoMeta
  status: 'ready' | 'skipped' | 'uploading' | 'done' | 'failed'
  message: string | null
}

export type Uploads = {
  /** False while uploads are paused (C-IMG-21). */
  enabled: boolean
  /** The review dialog wants to be open; the page may hold it back. */
  open: boolean
  items: UploadItem[]
  reading: boolean
  running: boolean
  /** *Compress photos* of the run that is on (R-67-22), else null. */
  runCompress?: boolean | null
  /** 0..1 over the whole run. */
  ratio: number
  /** The file being sent, from 1, while a run is on. */
  progress: { current: number; total: number } | null
  notice: string | null
  useLocations: boolean
  setUseLocations: (value: boolean) => void
  take: (files: File[]) => void
  /** Sends the ready files, all of them with this value of `compress`. */
  start: (compress: boolean) => void
  /** Opens the dialog again during a run. */
  show: () => void
  /** Closes the dialog: the run goes on, without a run the list is dropped. */
  close: () => void
}

let nextKey = 0

const isImage = (file: File) =>
  file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)

/** The review list and the upload run behind *Add photos* (R-56-10, R-56-11). */
export function useUploads(options: {
  tripId: string
  enabled: boolean
  onUploaded: (photo: Photo) => void
  /** Every file of the run is done; the dialog has closed itself. */
  onDone: (count: number) => void
  onAuthLost: () => void
}): Uploads {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<UploadItem[]>([])
  const [reading, setReading] = useState(false)
  const [running, setRunning] = useState(false)
  const [runCompress, setRunCompress] = useState<boolean | null>(null)
  const [ratio, setRatio] = useState(0)
  const [progress, setProgress] = useState<Uploads['progress']>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [useLocations, setUseLocations] = useState(readLocations)
  // A run outlives many renders: it calls the callbacks of the latest one.
  const latest = useRef(options)
  latest.current = options
  const readingRef = useRef(false)
  const runningRef = useRef(false)
  /** Counts dropped lists, so a late read cannot bring old files back. */
  const generation = useRef(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  function patch(key: string, change: Partial<UploadItem>) {
    if (!mounted.current) return
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...change } : item)),
    )
  }

  async function take(dropped: File[]) {
    if (dropped.length === 0) return
    if (runningRef.current) {
      setOpen(true)
      setNotice(t('photobook.upload.busy'))
      return
    }
    if (readingRef.current || !latest.current.enabled) return
    const round = generation.current
    let files = dropped
    let message: string | null = null
    if (files.length > photoLimits.batch) {
      files = files.slice(0, photoLimits.batch)
      message = t('photobook.tooMany', { max: photoLimits.batch })
    }
    setOpen(true)
    setNotice(message)
    readingRef.current = true
    setReading(true)
    // A drop right after opening may come before the quota read.
    const limit = await getQuota().then(
      (quota) => quota.maxFileBytes,
      () => knownMaxFileBytes(),
    )
    const added = await Promise.all(
      files.map(async (file): Promise<UploadItem> => {
        const key = `u${nextKey++}`
        const skip = (reason: string): UploadItem => ({
          key,
          file,
          meta: { lat: null, lng: null, takenAt: null },
          status: 'skipped',
          message: reason,
        })
        if (!isImage(file)) return skip(t('images.errors.unsupported_type'))
        if (file.size > limit) return skip(tooLargeMessage(t, limit))
        return {
          key,
          file,
          meta: await readPhotoMeta(file),
          status: 'ready',
          message: null,
        }
      }),
    )
    if (!mounted.current || round !== generation.current) return
    setItems((current) =>
      [
        ...current
          .filter(
            (item) => item.status === 'ready' || item.status === 'skipped',
          )
          .map((item) =>
            item.status === 'ready' ? { ...item, message: null } : item,
          ),
        ...added,
      ].slice(0, photoLimits.batch),
    )
    readingRef.current = false
    setReading(false)
  }

  async function start(compress: boolean) {
    const queue = items.filter((item) => item.status === 'ready')
    if (queue.length === 0 || runningRef.current || readingRef.current) return
    // Files skipped or left over from before keep the dialog after the run.
    const othersDone = items.every(
      (item) => item.status === 'ready' || item.status === 'done',
    )
    const { tripId } = options
    runningRef.current = true
    setRunning(true)
    setRunCompress(compress)
    setNotice(null)
    let finished = 0
    let saved = 0
    let stop: string | null = null
    let signedOut = false
    for (const item of queue) {
      patch(item.key, { status: 'uploading', message: null })
      if (mounted.current) {
        setProgress({ current: finished + 1, total: queue.length })
      }
      try {
        // The options go first: the file has to be the last part.
        const body = new FormData()
        appendUploadOptions(body, { compress })
        for (const [name, value] of buildPhotoForm(
          item.file,
          item.meta,
          useLocations,
        )) {
          body.append(name, value)
        }
        const photo = await uploadPhoto(tripId, body, (part) => {
          if (mounted.current) setRatio((finished + part) / queue.length)
        })
        finished += 1
        saved += 1
        patch(item.key, { status: 'done' })
        latest.current.onUploaded(photo)
      } catch (error) {
        finished += 1
        if (error instanceof ApiError && error.status === 401) {
          signedOut = true
          latest.current.onAuthLost()
          break
        }
        const message = photoErrorMessage(error, t)
        // Paused uploads and a full quota fail every remaining file the same
        // way: stop, and leave this file ready for another try.
        if (
          error instanceof ApiError &&
          (error.status === 503 || error.code === 'quota_exceeded')
        ) {
          // The message on a ready file says that a run has been here.
          patch(item.key, { status: 'ready', message })
          stop = message
          break
        }
        patch(item.key, { status: 'failed', message })
      }
      if (mounted.current) setRatio(finished / queue.length)
    }
    runningRef.current = false
    if (!mounted.current) return
    setRunning(false)
    setRunCompress(null)
    setRatio(0)
    setProgress(null)
    setNotice(stop)
    if (signedOut) return
    if (othersDone && saved === queue.length) {
      setOpen(false)
      setItems([])
      latest.current.onDone(queue.length)
    } else {
      setOpen(true)
    }
  }

  return {
    enabled: options.enabled,
    open,
    items,
    reading,
    running,
    runCompress,
    ratio,
    progress,
    notice,
    useLocations,
    setUseLocations: (value) => {
      setUseLocations(value)
      storeLocations(value)
    },
    take: (files) => void take(files),
    start: (compress) => void start(compress),
    show: () => setOpen(true),
    close: () => {
      setOpen(false)
      if (runningRef.current) return
      generation.current += 1
      readingRef.current = false
      setReading(false)
      setItems([])
      setNotice(null)
    },
  }
}
