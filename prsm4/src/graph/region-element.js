/*********************************************************************************************
PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Creates Cytoscape view definitions for drawing records.
********************************************************************************************/

export const DRAWING_FILL_OPACITY = 0.7

let textContext
let graphemes

/**
 * Allow long words to wrap without breaking words that fit on a line.
 * @param {object} rec Text record.
 * @returns {string} Text with optional zero-width break opportunities.
 */
function wrappingText(rec) {
  if (!rec.width || typeof document === 'undefined') return rec.text
  textContext ??= document.createElement('canvas').getContext('2d')
  graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  textContext.font = `normal normal ${rec.fontSize ?? 32}px ${rec.fontFamily ?? 'Oxygen'}`
  return rec.text.replace(/\S+/gu, (word) => {
    if (textContext.measureText(word).width <= rec.width) return word
    return [...graphemes.segment(word)].map(({ segment }) => segment).join('\u200b')
  })
}

/**
 * Escape a string for use inside an SVG attribute.
 * @param {string} value Attribute value.
 * @returns {string} Escaped value.
 */
function xmlAttribute(value) {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[char]
  )
}

/**
 * Construct a line image from its model-coordinate endpoints.
 * @param {object} rec Line record.
 * @returns {{width:number,height:number,src:string}} Node bounds and data URL.
 */
function lineImage(rec) {
  const strokeWidth = Math.max(0, rec.strokeWidth ?? 1)
  const width = Math.max(1, Math.abs(rec.x2 - rec.x1) + strokeWidth)
  const height = Math.max(1, Math.abs(rec.y2 - rec.y1) + strokeWidth)
  const x = Math.min(rec.x1, rec.x2) - strokeWidth / 2
  const y = Math.min(rec.y1, rec.y2) - strokeWidth / 2
  const stroke = xmlAttribute(rec.stroke ?? '#000000')
  const dash = rec.strokeDashed ? ` stroke-dasharray="${4 * strokeWidth} ${4 * strokeWidth}"` : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><line x1="${rec.x1 - x}" y1="${rec.y1 - y}" x2="${rec.x2 - x}" y2="${rec.y2 - y}" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}/></svg>`
  return { width, height, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` }
}

/**
 * Create the fixed body style common to all drawing objects.
 * @param {object} rec Region record.
 * @returns {object} Cytoscape style.
 */
function baseStyle(rec) {
  return {
    'z-compound-depth': 'bottom',
    'z-index': rec.zIndex ?? 0,
    'background-opacity': 0,
    'border-width': 0,
    'overlay-opacity': 0,
    padding: 0,
    label: '',
    width: Math.max(rec.width ?? 1, 1),
    height: Math.max(rec.height ?? 1, 1),
  }
}

/**
 * Create the visible style for a drawing object.
 * @param {object} rec Region record.
 * @param {boolean} drawing Whether drawing mode is active.
 * @returns {object} Cytoscape style.
 */
export function regionStyle(rec, drawing = false) {
  const style = baseStyle(rec)
  if (drawing) style['z-compound-depth'] = 'top'
  if (rec.kind === 'rect' || rec.kind === 'ellipse' || rec.kind === 'collection') {
    return {
      ...style,
      label: rec.label ?? '',
      'font-family': 'Oxygen, sans-serif',
      'font-size': 32,
      'text-halign': 'center',
      'text-valign': 'top',
      'text-margin-y': -4 - (rec.strokeWidth ?? 1) / 2,
      ...(rec.kind === 'collection'
        ? { padding: 10, 'compound-sizing-wrt-labels': 'include' }
        : {}),
      shape:
        rec.kind === 'ellipse' ? 'ellipse' : rec.cornerRadius ? 'round-rectangle' : 'rectangle',
      // Explicit 'auto' causes Cytoscape texture-key collisions; use its default instead.
      ...(rec.cornerRadius ? { 'corner-radius': rec.cornerRadius } : {}),
      'background-color': rec.fill ?? 'rgba(0,0,0,0)',
      'background-opacity': drawing ? DRAWING_FILL_OPACITY : 1,
      'border-color': rec.stroke ?? 'rgba(0,0,0,0)',
      'border-width': rec.strokeWidth ?? 1,
      'border-style': rec.strokeDashed ? 'dashed' : 'solid',
    }
  }
  if (rec.kind === 'text') {
    return {
      ...style,
      label: wrappingText(rec),
      width: rec.width || 'label',
      height: rec.height || 'label',
      color: rec.fill ?? '#000000',
      'font-size': rec.fontSize ?? 32,
      'font-family': rec.fontFamily ?? 'Oxygen',
      'text-wrap': 'wrap',
      'text-overflow-wrap': 'whitespace',
      'text-max-width': rec.width || 9999,
      'text-halign': 'center',
      'text-valign': 'center',
    }
  }
  if (rec.kind === 'line' || rec.kind === 'image') {
    const image = rec.kind === 'line' ? lineImage(rec) : rec
    return {
      ...style,
      width: image.width,
      height: image.height,
      shape: 'rectangle',
      'background-image': image.src,
      'background-fit': 'contain',
    }
  }
  if (rec.kind === 'group') style.shape = 'rectangle'
  return style
}

/**
 * Create a Cytoscape node definition for one stored drawing object.
 * @param {object} rec Region record including id.
 * @param {boolean} [drawing] Whether drawing mode is active.
 * @returns {object} Element definition and per-element style.
 */
export function regionElement(rec, drawing = false) {
  return {
    group: 'nodes',
    data: { id: rec.id, kind: rec.kind },
    position: { x: rec.x, y: rec.y },
    classes:
      rec.kind === 'group'
        ? 'region region-group'
        : rec.kind === 'collection'
          ? 'region region-collection'
          : 'region',
    style: regionStyle(rec, drawing),
  }
}
