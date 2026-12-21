/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Creates room identifiers and determines the collaboration server and document name.
********************************************************************************************/

export const PRODUCTION_SERVER = 'wss://prsm.uk/wss4'
const LOCAL_SERVER_PORT = 1235
// version 4 maps use a different schema, so they must never share a room name with older maps
const ROOM_PREFIX = 'prsm4'

/**
 * Generate a room identifier.
 * @returns {string} A new random room name, such as ABC-DEF-GHI-JKL.
 */
export function generateRoom() {
  /**
   * Generate one three-letter segment of a room name.
   * @returns {string} Room segment.
   */
  const group = () =>
    Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join(
      ''
    )
  return Array.from({ length: 4 }, group).join('-')
}

/**
 * Read the room identifier from a page URL.
 * @param {URL} url The page's URL.
 * @returns {string} The room named in the URL, or '' if there is none.
 */
export function roomFromUrl(url) {
  return (url.searchParams.get('room') ?? '').toUpperCase()
}

/**
 * Use the supplied room or add a new one to the current history entry.
 * @param {URL} url Current page URL.
 * @param {History} history Browser history.
 * @returns {string} Room identifier.
 */
export function ensureRoom(url, history) {
  const existing = roomFromUrl(url)
  if (existing) return existing
  const room = generateRoom()
  url.searchParams.set('room', room)
  history.replaceState(history.state, '', url)
  return room
}

/**
 * Choose the collaboration server for a page URL.
 * @param {URL} url The page's URL.
 * @returns {string} The Yjs server address, taking account of any URL override.
 */
export function serverUrl(url) {
  const override = url.searchParams.get('ws')
  if (override) return override
  if (url.port && !['80', '443'].includes(url.port)) {
    return `ws://${url.hostname}:${LOCAL_SERVER_PORT}`
  }
  return PRODUCTION_SERVER
}

/**
 * Include a collaboration server only when it differs from the page's default.
 * @param {URL} url Destination page URL, updated in place.
 * @param {string} server Collaboration server for the destination.
 * @returns {void}
 */
export function setServerParameter(url, server) {
  url.searchParams.delete('ws')
  const normalise = (value) => {
    const parsed = new URL(value)
    parsed.pathname = parsed.pathname.replace(/\/+$/, '')
    return parsed.href
  }
  if (normalise(server) !== normalise(serverUrl(url))) url.searchParams.set('ws', server)
}

/**
 * Get the PRSM 4 document name for a room.
 * @param {string} room The room identifier.
 * @returns {string} The name of the Yjs document.
 */
export function docName(room) {
  return `${ROOM_PREFIX}${room}`
}
