// The parts of moving an app (D71) that need no schema library.

/** The file's name ends with this, so it is easy to tell apart from a backup. */
export const APP_ARCHIVE_EXTENSION = '.hangar'

/** Large enough for a photo library; the other Hangar refuses anything bigger. */
export const APP_ARCHIVE_MAX_BYTES = 50 * 1024 ** 3

export const ARCHIVE_PASSPHRASE_MIN = 10

/** Where the browser sends the file, and the headers that go with it. */
export const APP_IMPORT_PATH = '/api/moves/import'
export const APP_IMPORT_PASSPHRASE_HEADER = 'x-hangar-passphrase'
export const APP_IMPORT_NAME_HEADER = 'x-hangar-app-name'
