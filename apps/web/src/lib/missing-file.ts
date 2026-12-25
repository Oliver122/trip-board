// What the browsers and Vite say when a file of the build cannot be loaded:
// Chromium, Firefox, Safari, and Vite for a page's stylesheet.
const missingFile =
  /dynamically imported module|Importing a module script failed|Unable to preload CSS/i

/**
 * The connection dropped, or a deploy replaced the file (R-73-04). React and
 * the browser both remember the failure, so only a reload gets the file.
 */
export function isMissingFile(error: unknown): boolean {
  return error instanceof Error && missingFile.test(error.message)
}

/** Only ever called from a click: the app never reloads on its own. */
export function reloadPage() {
  window.location.reload()
}
