/** @vitest-environment jsdom */
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { pageFile } from './page-files'

// The loading state and the head start of R-74-03 and R-74-04 (C-APP-45).
afterEach(cleanup)

const loading = <p data-testid="loading" />
const Board = () => <p data-testid="board" />

it('T-74-04 shows the loading state until the file is here', async () => {
  let arrive: (page: typeof Board) => void = () => {}
  const { Page } = pageFile(
    () => new Promise<typeof Board>((resolve) => (arrive = resolve)),
    loading,
  )
  render(<Page />)
  expect(screen.getByTestId('loading')).toBeTruthy()
  await act(async () => arrive(Board))
  expect(await screen.findByTestId('board')).toBeTruthy()
  expect(screen.queryByTestId('loading')).toBeNull()
})

it('T-74-03 renders a preloaded page at once, from one request', async () => {
  const load = vi.fn(async () => Board)
  const file = pageFile(load, loading)
  file.preload()
  await act(async () => {})
  render(<file.Page />)
  expect(screen.getByTestId('board')).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(1)
})

it('T-74-03 asks again for a file whose head start failed', async () => {
  const load = vi
    .fn(async () => Board)
    .mockRejectedValueOnce(new Error('offline'))
  const file = pageFile(load, loading)
  file.preload()
  await act(async () => {})
  render(<file.Page />)
  expect(await screen.findByTestId('board')).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(2)
})
