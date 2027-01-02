// Run in the browser test bed with ?portal-zoom-tests.
import cytoscape from 'cytoscape'
import { nodeElement } from '../../src/graph/graph.js'
import { portalStyle } from '../../src/graph/portal.js'

/**
 * Measure the visible red pixels in the graph's canvas layers.
 * @param {HTMLElement} container Graph container.
 * @returns {{count: number, x: number, y: number, width: number, height: number}} Pixel measurements.
 */
function portalPixels(container) {
  let count = 0
  let x = 0
  let y = 0
  const canvases = [...container.querySelectorAll('canvas')]
  for (const canvas of canvases) {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] <= 140 || data[i + 1] >= 100 || data[i + 2] >= 100 || data[i + 3] <= 128) {
        continue
      }
      const pixel = i / 4
      count++
      x += pixel % canvas.width
      y += Math.floor(pixel / canvas.width)
    }
  }
  return { count, x: x / count, y: y / count, width: canvases[0].width, height: canvases[0].height }
}

/**
 * Check that the entire portal icon stays centered and scales with the map.
 * @returns {Promise<void>}
 */
export async function runPortalZoomTests() {
  const container = document.createElement('div')
  Object.assign(container.style, {
    position: 'fixed',
    left: '-500px',
    width: '400px',
    height: '400px',
  })
  document.body.append(container)
  const image = new Image()
  image.src = portalStyle()['background-image']
  await image.decode()
  const cy = cytoscape({
    container,
    elements: [nodeElement({ id: 'portal', x: 0, y: 0, style: 'group0', portal: 'OTHER' })],
    layout: { name: 'preset', fit: false },
    pan: { x: 200, y: 200 },
    minZoom: 0.02,
    maxZoom: 8,
  })
  try {
    let baseline
    for (const zoom of [1, 2, 3.5]) {
      cy.zoom({ level: zoom, renderedPosition: { x: 200, y: 200 } })
      await new Promise((resolve) => setTimeout(resolve, 300))
      const pixels = portalPixels(container)
      const normalized = pixels.count / zoom ** 2
      baseline ??= normalized
      if (
        !pixels.count ||
        normalized < baseline * 0.8 ||
        normalized > baseline * 1.2 ||
        Math.abs(pixels.x - pixels.width / 2) > pixels.width * 0.02 ||
        Math.abs(pixels.y - pixels.height / 2) > pixels.height * 0.02
      ) {
        throw new Error(
          `Portal is clipped or off-center at zoom ${zoom}: ${JSON.stringify(pixels)}`
        )
      }
    }
    document.getElementById('info').textContent = 'Portal zoom tests passed'
  } finally {
    cy.destroy()
    container.remove()
  }
}
