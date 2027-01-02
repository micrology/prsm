/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Displays a factor that links to another map.
********************************************************************************************/

const PORTAL_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><ellipse cx="32" cy="32" rx="19" ry="28" fill="#c62828" transform="rotate(25 32 32)"/><ellipse cx="32" cy="32" rx="11" ry="21" fill="white" transform="rotate(25 32 32)"/><ellipse cx="32" cy="32" rx="6" ry="14" fill="#c62828" transform="rotate(25 32 32)"/></svg>'
)}`

/**
 * Get the visual override for a portal factor.
 * @returns {object} Cytoscape style.
 */
export function portalStyle() {
  return {
    shape: 'ellipse',
    width: 54,
    height: 54,
    padding: 0,
    'background-opacity': 0,
    'background-image': PORTAL_IMAGE,
    'background-fit': 'contain',
    'border-width': 0,
    'text-valign': 'bottom',
    'text-margin-y': 5,
  }
}
