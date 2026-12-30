/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Measures wrapped drawing text using the graph renderer.
********************************************************************************************/
import { regionElement, regionStyle } from '../graph/region-element.js'

/**
 * Fit a text record to its width while keeping its top edge fixed.
 * @param {object} node Cytoscape node used for measurement.
 * @param {object} rec Text record with resolved width and height.
 * @returns {object} Fitted height and centre.
 */
export function fitTextNode(node, rec) {
  node.style(regionStyle({ ...rec, height: undefined }, true))
  const height = Math.max(node.height(), rec.fontSize ?? 32)
  return { height, y: rec.y - rec.height / 2 + height / 2 }
}

/**
 * Measure text without changing an existing graph node.
 * @param {object} cy Cytoscape graph.
 * @param {object} rec Text record with resolved width and height.
 * @returns {object} Fitted height and centre.
 */
export function fitText(cy, rec) {
  const { style, ...definition } = regionElement({ ...rec, id: `measure-${crypto.randomUUID()}` })
  const node = cy.add(definition)
  try {
    node.style({ ...style, opacity: 0, events: 'no' })
    return fitTextNode(node, rec)
  } finally {
    node.remove()
  }
}
