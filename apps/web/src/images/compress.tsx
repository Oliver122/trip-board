import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Switch } from '../components/ui/switch'
import { useSession } from '../session'
import { formatSize } from './format'

/** The account's *Compress photos* setting (R-67-20); on until the session is read. */
function useCompressSetting(): boolean {
  const session = useSession()
  return session.user?.compressPhotos ?? true
}

/**
 * The switch of one upload place (R-67-22): it starts at the setting each time
 * the component mounts and never changes the setting. Mount it with the dialog
 * or panel so that opening it again starts at the setting.
 */
export function useCompressChoice(): [boolean, (value: boolean) => void] {
  const setting = useCompressSetting()
  const [choice, setChoice] = useState<boolean | null>(null)
  return [choice ?? setting, setChoice]
}

/**
 * The *Compress photos* row of an upload place. Off, with `files` given, a line
 * shows their total size (“Originals: 84 MB”). Disabled while an upload runs.
 */
export function CompressSwitch({
  checked,
  onChange,
  disabled = false,
  files,
  testId = 'compress-switch',
}: {
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  /** The files listed before uploading, if the place lists them. */
  files?: readonly File[]
  testId?: string
}) {
  const { t, i18n } = useTranslation()
  const total = files?.reduce((sum, file) => sum + file.size, 0) ?? 0
  return (
    <div className="flex flex-col gap-1">
      <Switch
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        testId={testId}
      >
        <span className="block font-medium">{t('compress.label')}</span>
        <span className="block text-sm text-muted">{t('compress.hint')}</span>
      </Switch>
      {!checked && files && files.length > 0 ? (
        <p className="m-0 text-sm text-muted" data-testid={`${testId}-size`}>
          {t('compress.originalsSize', {
            size: formatSize(total, i18n.language),
          })}
        </p>
      ) : null}
    </div>
  )
}
