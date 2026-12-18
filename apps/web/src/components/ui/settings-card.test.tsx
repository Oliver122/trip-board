/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { Map as MapIcon } from 'lucide-react'
import { afterEach, describe, expect, it } from 'vitest'
import { SettingsCard, SettingsRow } from './settings-card'

afterEach(cleanup)

describe('SettingsCard and SettingsRow', () => {
  it('T-62-04 a row renders its label, hint and control', () => {
    render(
      <SettingsRow label="Theme" hint="Pick one" testId="row">
        <span data-testid="control" />
      </SettingsRow>,
    )
    const row = screen.getByTestId('row')
    expect(row).toHaveTextContent('Theme')
    expect(row).toHaveTextContent('Pick one')
    expect(row).toContainElement(screen.getByTestId('control'))
  })

  it('T-62-03 a card is a region named by its heading with a description', () => {
    render(
      <SettingsCard
        id="map-data"
        icon={MapIcon}
        title="Map and data"
        description="What it is for."
      >
        <SettingsRow label="Row" />
      </SettingsCard>,
    )
    const card = screen.getByRole('region', { name: 'Map and data' })
    expect(card).toHaveAttribute('id', 'map-data')
    expect(card).toHaveTextContent('What it is for.')
    expect(screen.getByRole('heading', { level: 2 })).toHaveAttribute(
      'tabindex',
      '-1',
    )
  })
})
