const ROOM_ID = 'ABC-DEF-GHI-JKL'
const BASE_URL = 'https://prsm.uk/prsm4/api/map'
const OLD_COLOR = 'rgb(154, 219, 180)'
const NEW_COLOR = 'rgb(255, 0, 0)'
const MAP_URL = `${BASE_URL}/${encodeURIComponent(ROOM_ID)}`

let lastRequestTime = 0

// Make sequential requests at least 100 ms apart to respect the API rate limit.
async function request(path, options = {}) {
  const wait = Math.max(0, 100 - (Date.now() - lastRequestTime))
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
  lastRequestTime = Date.now()

  const response = await fetch(`${MAP_URL}${path}`, {
    ...options,
    signal: AbortSignal.timeout(30000),
  })
  const text = await response.text()

  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(`HTTP ${response.status}: invalid JSON response: ${text.slice(0, 200)}`)
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${data?.error ?? response.statusText}`)
  }
  return data
}

// Ignore differences in case and spacing when comparing colour strings.
function normalizeColor(color) {
  return color.replace(/\s+/g, '').toLowerCase()
}

// Overrides take precedence over the factor's style, then the base style.
function backgroundColor(factor, styles) {
  const color =
    factor.overrides?.['background-color'] ??
    styles.get(factor.style)?.css?.['background-color']

  if (typeof color !== 'string') {
    throw new Error(`Cannot determine the background colour of factor ${factor.id}`)
  }
  return color
}

async function main() {
  console.log(`Reading room ${ROOM_ID}...`)

  // This endpoint returns complete factor records, including styles and overrides.
  const map = await request('/allFactorsAndLinks')
  if (!Array.isArray(map.factors)) {
    throw new Error('The API response does not contain a factors array')
  }
  console.log(`Found ${map.factors.length} factors.`)

  // Fetch styles once, rather than making a separate request for every factor.
  const styleEntries = await request('/styles')
  if (!Array.isArray(styleEntries)) {
    throw new Error('The API response does not contain a styles array')
  }
  const styles = new Map(styleEntries)

  // Resolve every colour before making any changes.
  const matches = map.factors.filter((factor) => {
    if (!factor || typeof factor.id !== 'string') {
      throw new Error('A factor has no valid ID')
    }
    return normalizeColor(backgroundColor(factor, styles)) === normalizeColor(OLD_COLOR)
  })
  console.log(`Found ${matches.length} factors with background colour ${OLD_COLOR}.`)

  let updated = 0
  for (const factor of matches) {
    try {
      // An override changes this factor without changing its shared style.
      await request(`/factor/${encodeURIComponent(factor.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          update: { overrides: { 'background-color': NEW_COLOR } },
        }),
      })
      updated++
      console.log(`Updated "${factor.label ?? ''}" (${factor.id}).`)
    } catch (error) {
      console.error(`Could not confirm update of factor ${factor.id}: ${error.message}`)
      console.error(`${updated} updates were confirmed before the program stopped.`)
      console.error('The last update may have succeeded; check the map before retrying.')
      process.exitCode = 1
      return
    }
  }

  console.log(`Complete: ${updated} factors updated to ${NEW_COLOR}.`)
}

main().catch((error) => {
  console.error(`Error: ${error.message}`)
  process.exitCode = 1
})
