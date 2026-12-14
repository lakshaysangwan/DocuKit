/**
 * One mapping for every "the network or a not-yet-downloaded part of the tool is
 * the reason this failed" error, so a visitor never sees developer text such as
 * "Failed to fetch dynamically imported module" and is never offered a bare
 * "Try again" for something that cannot work until they reconnect.
 */

export const OFFLINE_PART_MESSAGE =
  'You are offline, and this step needs a part of the tool that has not been downloaded yet. Reconnect and try again.';

const LOAD_FAILURE =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Worker error|NetworkError|Load failed|Failed to fetch/i;

/** True when the failure is a part that could not be fetched (the connection), not the file. */
export function isConnectionFailure(message: string): boolean {
  return LOAD_FAILURE.test(message);
}

/**
 * The text to show for a failed job. Connection failures get the plain offline
 * message; anything else is returned as it was.
 */
export function plainFailure(message: string): string {
  return isConnectionFailure(message) ? OFFLINE_PART_MESSAGE : message;
}
