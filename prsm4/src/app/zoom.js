/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Controls the map viewport and magnification.
********************************************************************************************/

import { elem, listen } from '../shared/utils.js'

const ZOOM_STEP = 1.2
const MAX_FIT_ZOOM = 1

/**
 * The zoom slider and +/- buttons in the footer, kept in step with the graph.
 * @param {cytoscape.Core} cy
 * @returns {void}
 */
export function bindZoomControl(cy) {
  const slider = elem('zoom')
  /**
   * Zoom around the centre of the viewport.
   * @param {number} level Desired zoom level.
   * @returns {cytoscape.Core} Graph with its viewport updated.
   */
  const zoomTo = (level) => cy.zoom({ level, renderedPosition: centre(cy) })
  listen('zoom', 'input', () => zoomTo(Math.max(Number(slider.value), cy.minZoom())))
  listen('zoomminus', 'click', () => zoomTo(cy.zoom() / ZOOM_STEP))
  listen('zoomplus', 'click', () => zoomTo(cy.zoom() * ZOOM_STEP))
  listen('navbar', 'dblclick', (event) => {
    if (
      event.target.closest(
        'button, a, input, select, textarea, summary, [contenteditable], .tooltip, #rooms-menu'
      )
    ) {
      return
    }
    fitMap(cy)
  })
  cy.on('zoom', () => {
    slider.value = cy.zoom()
  })
}

/**
 * Find the centre of the visible graph viewport.
 * @param {cytoscape.Core} cy
 * @returns {{x: number, y: number}} the middle of the visible graph, in screen pixels
 */
function centre(cy) {
  return { x: cy.width() / 2, y: cy.height() / 2 }
}

/**
 * Fit and centre the whole map without enlarging it beyond its normal size.
 * @param {cytoscape.Core} cy
 * @returns {void}
 */
export function fitMap(cy) {
  if (cy.elements().empty()) return
  cy.fit(undefined, 30)
  if (cy.zoom() > MAX_FIT_ZOOM) cy.zoom({ level: MAX_FIT_ZOOM, renderedPosition: centre(cy) })
}
