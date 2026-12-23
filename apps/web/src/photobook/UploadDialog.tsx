import { useTranslation } from 'react-i18next'
import { ErrorNotice } from '../components/notice'
import { Button } from '../components/ui/button'
import { Modal } from '../components/ui/modal'
import { Switch } from '../components/ui/switch'
import { CompressSwitch, useCompressChoice } from '../images/compress'
import { formatSize } from '../images/format'
import { cn } from '../lib/utils'
import type { UploadItem, Uploads } from './use-uploads'

/** The review dialog of an upload (R-56-11). */
export function UploadDialog({ uploads }: { uploads: Uploads }) {
  // Mounted per opening, so *Compress photos* starts at the setting again.
  return uploads.open ? <Review uploads={uploads} /> : null
}

function Review({ uploads }: { uploads: Uploads }) {
  const { t, i18n } = useTranslation()
  const { items, running, useLocations } = uploads
  const [choice, setChoice] = useCompressChoice()
  // Opened again during a run, the switch shows what that run is sending.
  const compress = uploads.runCompress ?? choice

  const ready = items.filter((item) => item.status === 'ready')
  const withLocation = useLocations
    ? ready.filter((item) => item.meta.lat !== null).length
    : 0
  const skipped = items.filter((item) => item.status === 'skipped').length
  // During and after a run there is nothing left to cancel. A run that stopped
  // early leaves its message on a ready file.
  const ran =
    running ||
    items.some(
      (item) =>
        item.status === 'done' ||
        item.status === 'failed' ||
        (item.status === 'ready' && item.message !== null),
    )
  const label = (item: UploadItem): string => {
    if (item.status === 'ready') {
      return useLocations && item.meta.lat !== null
        ? t('photobook.upload.located')
        : t('photobook.upload.unlocated')
    }
    if (item.status === 'uploading') return t('photobook.upload.uploading')
    if (item.status === 'done') return t('photobook.upload.done')
    return item.message ?? t('photobook.upload.failed')
  }

  return (
    <Modal
      title={t('photobook.addPhotos')}
      size="lg"
      testId="upload-review"
      closeOnBackdrop={false}
      onClose={uploads.close}
      footer={
        <>
          <Button variant="outline" onClick={uploads.close}>
            {ran ? t('ui.close') : t('ui.cancel')}
          </Button>
          <Button
            data-testid="upload-start"
            className="disabled:opacity-60"
            disabled={
              !uploads.enabled ||
              running ||
              uploads.reading ||
              ready.length === 0
            }
            onClick={() => uploads.start(compress)}
          >
            {t('photobook.upload.start')}
          </Button>
        </>
      }
    >
      <div className="space-y-3 px-4 py-3">
        {uploads.notice ? <ErrorNotice>{uploads.notice}</ErrorNotice> : null}
        {uploads.reading ? (
          <p role="status" className="text-sm text-muted">
            {t('photobook.upload.reading')}
          </p>
        ) : null}
        {items.length > 0 ? (
          <>
            <p className="m-0 font-medium" data-testid="upload-summary">
              {t('photobook.upload.summary', {
                withLocation,
                without: ready.length - withLocation,
              })}
              {skipped > 0
                ? t('photobook.upload.withSkipped', { count: skipped })
                : ''}
            </p>
            <Switch
              checked={useLocations}
              testId="photo-locations-switch"
              disabled={running}
              onChange={uploads.setUseLocations}
            >
              {t('photobook.upload.useLocations')}
            </Switch>
            <CompressSwitch
              checked={compress}
              onChange={setChoice}
              disabled={running}
              files={items
                .filter((item) => item.status !== 'skipped')
                .map((item) => item.file)}
            />
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {items.map((item) => (
                <li
                  key={item.key}
                  data-testid="upload-item"
                  data-status={item.status}
                  className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 border-b border-border py-1 last:border-b-0"
                >
                  <span className="min-w-0 truncate">
                    {item.file.name}
                    <span className="text-muted">
                      {t('photobook.upload.fileSize', {
                        size: formatSize(item.file.size, i18n.language),
                      })}
                    </span>
                  </span>
                  <span
                    className={cn(
                      item.status === 'failed' || item.status === 'skipped'
                        ? 'text-danger'
                        : 'text-muted',
                    )}
                  >
                    {label(item)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {running ? (
          <progress
            data-testid="upload-progress"
            aria-label={t('board.uploadProgress')}
            value={Math.round(uploads.ratio * 100)}
            max={100}
            className="h-2 w-full"
          />
        ) : null}
      </div>
    </Modal>
  )
}
