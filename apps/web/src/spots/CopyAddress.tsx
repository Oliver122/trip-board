import { Check, Copy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CopiedStatus, CopyFailed, useCopy } from '../components/copy'
import { Button } from '../components/ui/button'

export function CopyAddress({
  address,
  iconOnly = false,
}: {
  address: string
  /** Phone: a 44 px icon button (R-42-18). */
  iconOnly?: boolean
}) {
  const { t } = useTranslation()
  const { state, copy, dismiss } = useCopy(address)
  const copied = state === 'copied'
  const label = copied ? t('board.copied') : t('board.copyAddress')

  return (
    // The failure floats below the button, so the address row keeps its size.
    <div className="relative shrink-0">
      <Button
        variant="outline"
        className={iconOnly ? 'size-11 shrink-0 px-0' : 'shrink-0 px-3'}
        aria-label={label}
        title={iconOnly ? label : undefined}
        onClick={copy}
      >
        {copied ? (
          <Check aria-hidden="true" className="size-4" />
        ) : (
          <Copy aria-hidden="true" className="size-4" />
        )}
        {iconOnly ? null : label}
      </Button>
      <CopiedStatus message={copied ? t('board.copied') : ''} />
      {state === 'failed' ? (
        <CopyFailed
          text={address}
          onLeave={dismiss}
          className="absolute right-0 top-full z-10 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-[8px] bg-card p-2 shadow-md"
        />
      ) : null}
    </div>
  )
}
