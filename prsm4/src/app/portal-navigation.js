import { roomFromUrl, serverUrl } from './room.js'

/**
 * Name a map tab by its collaboration server and room.
 * @param {string} server Collaboration server.
 * @param {string} room Map room.
 * @returns {string} Browser window name.
 */
export function portalWindowName(server, room) {
  return `prsm4-map-${encodeURIComponent(JSON.stringify([server, room.toUpperCase()]))}`
}

/**
 * Open or focus a reachable map tab without reloading an existing map.
 * @param {Window} current Current window.
 * @param {string} server Collaboration server.
 * @param {string} room Destination room.
 * @returns {boolean} Whether a window was opened or found.
 */
export function openPortal(current, server, room) {
  const destination = new URL(current.location.href)
  destination.searchParams.set('room', room)
  destination.hash = ''
  const tab = current.open('', portalWindowName(server, room))
  if (!tab) return false
  let url
  try {
    url = new URL(tab.location.href)
  } catch (error) {
    if (error.name !== 'SecurityError') throw error
    return Boolean(current.open(destination.href, '_blank'))
  }
  if (url.href === 'about:blank') tab.location.href = destination.href
  else if (
    url.origin !== destination.origin ||
    url.pathname !== destination.pathname ||
    roomFromUrl(url) !== room.toUpperCase() ||
    serverUrl(url) !== server
  ) {
    return Boolean(current.open(destination.href, '_blank'))
  }
  tab.focus()
  return true
}
