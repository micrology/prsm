/*********************************************************************************************

PRSM Participatory System Mapper

Copyright (c) [2022] Nigel Gilbert email: prsm@prsm.uk
This software is licenced under the PolyForm Noncommercial License 1.0.0
<https://polyformproject.org/licenses/noncommercial/1.0.0>
See the file LICENSE.md for details.

Groups and ungroups related factors.
********************************************************************************************/

/* ****************************************************************************************
cluster.js: clustering of factors. A cluster is an ordinary node record in the store, with
  cluster: { collapsed: boolean }
and each factor in it has  inCluster: <cluster id>.
All clusters are created, changed and dissolved by writing these fields, so they are shared
between users and undoable. How they look (a single node when collapsed, a box around the
members when expanded, and the summary links between collapsed clusters and other factors)
is worked out by clusterview.js and is never stored.
**************************************************************************************** */

import { jLouvain } from './louvain.js'
import { hasCollections } from './regions-model.js'

const MIN_CLUSTER_SIZE = 2
export const CLUSTER_STYLE = 'clusterNode'

/**
 * Prevent clustering while a Collection exists.
 * @param {MapStore} store Shared map.
 * @returns {void}
 */
function requireNoCollections(store) {
  if (hasCollections(store.regions, store.nodes)) {
    throw new Error('Delete Collections before clustering factors')
  }
}

/**
 * Resolve a factor's style from base, selected style and overrides.
 * @param {MapStore} store
 * @param {object} rec node record
 * @returns {object} the Cytoscape style properties that apply to the node, from base, style and overrides
 */
export function nodeCss(store, rec) {
  return {
    ...store.styles.get('nodeBase')?.css,
    ...store.styles.get(rec.style)?.css,
    ...rec.overrides,
  }
}

/**
 * Make colours that differ only in spacing or case compare equal
 * @param {string} color any CSS colour
 * @returns {string}
 */
function normalizeColor(color) {
  return String(color ?? '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

/**
 * A colour that is the same for the same text each time
 * @param {string} text
 * @returns {string} an HSL colour
 */
function colorFromText(text) {
  let h = 0
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) % 360
  return `hsl(${h}, 55%, 70%)`
}

/**
 * List factors that are not cluster nodes.
 * @param {MapStore} store
 * @returns {Array<[string, object]>} the factors that are not clusters
 */
function plainNodes(store) {
  return [...store.nodes.entries()].filter(([, rec]) => !rec.cluster)
}

/**
 * Group the factors by a key
 * @param {MapStore} store
 * @param {function(object): {key: string, label: string, color: string}|null} describe
 * @returns {Map<string, {label: string, color: string, members: Array<string>}>}
 */
function groupBy(store, describe) {
  const groups = new Map()
  for (const [id, rec] of plainNodes(store)) {
    const d = describe(rec)
    if (!d) continue
    if (!groups.has(d.key)) groups.set(d.key, { label: d.label, color: d.color, members: [] })
    groups.get(d.key).members.push(id)
  }
  return groups
}

const DESCRIBERS = {
  /**
   * Create a grouping description based on factor style.
   * @param {MapStore} store Shared map.
   * @returns {function(object):object} Factor describer.
   */
  style: (store) => (rec) => ({
    key: rec.style,
    label: `${store.styles.get(rec.style)?.name || rec.style} cluster`,
    color: nodeCss(store, { style: rec.style })['background-color'],
  }),
  /**
   * Create a grouping description based on factor colour.
   * @param {MapStore} store Shared map.
   * @returns {function(object):object} Factor describer.
   */
  color: (store) => (rec) => {
    const color = nodeCss(store, rec)['background-color']
    return { key: normalizeColor(color), label: '', color }
  },
}

/**
 * Create a factor grouping description for a clustering mode.
 * @param {MapStore} store
 * @param {string} mode 'style', 'color', or the name of an attribute such as 'att1'
 * @returns {function(object): object|null}
 */
function describer(store, mode) {
  if (DESCRIBERS[mode]) return DESCRIBERS[mode](store)
  const title = store.meta.get('attributeTitles')?.[mode] ?? mode
  return (rec) => {
    if (!rec[mode]) return null
    return {
      key: String(rec[mode]),
      label: `${title} ${rec[mode]}`,
      color: colorFromText(rec[mode]),
    }
  }
}

/**
 * Save a cluster by its group, rather than a reusable community number.
 * @param {MapStore} store Shared map.
 * @param {string} id Cluster ID.
 * @param {object} record Cluster record.
 * @param {string[]} members Cluster member IDs.
 * @returns {void}
 */
function archiveCluster(store, id, record, members) {
  const key =
    record.cluster.mode === 'louvain' ? JSON.stringify(['louvain', ...members.sort()]) : id
  store.clusterArchive.set(key, { record, members })
}

/**
 * Dissolve all clusters: delete the cluster nodes and free their members
 * @param {MapStore} store
 * @returns {void}
 */
function releaseAll(store) {
  const members = new Map()
  for (const [id, rec] of store.nodes.entries()) {
    if (!rec.inCluster) continue
    if (!members.has(rec.inCluster)) members.set(rec.inCluster, [])
    members.get(rec.inCluster).push(id)
  }
  for (const [id, rec] of [...store.nodes.entries()]) {
    if (rec.cluster) {
      archiveCluster(store, id, rec, members.get(id) ?? [])
      store.nodes.delete(id)
    } else if (rec.inCluster) {
      const { inCluster, ...rest } = rec
      store.nodes.set(id, rest)
    }
  }
}

/**
 * Find saved edits for a returning cluster.
 * @param {MapStore} store Shared map.
 * @param {string} id Cluster ID.
 * @param {string} mode Clustering mode.
 * @param {string[]} members Current members.
 * @returns {{id: string, record: object}|undefined} Archived cluster record and its key.
 */
function archivedCluster(store, id, mode, members) {
  if (mode !== 'louvain') {
    const entry = store.clusterArchive.get(id)
    return entry && { id, record: entry.record }
  }
  const wanted = [...members].sort()
  for (const [key, entry] of store.clusterArchive.entries()) {
    if (entry.record.cluster.mode !== mode || entry.members.length !== wanted.length) continue
    if ([...entry.members].sort().every((member, i) => member === wanted[i])) {
      return { id: key, record: entry.record }
    }
  }
  return undefined
}

/**
 * Add a collapsed cluster node holding the given members, placed at their centroid
 * @param {MapStore} store
 * @param {string} id
 * @param {{label: string, color: string, members: Array<string>}} group
 * @param {string} mode clustering mode
 * @returns {void}
 */
function addCluster(store, id, group, mode) {
  const archived = archivedCluster(store, id, mode, group.members)
  const saved = archived?.record
  if (archived) store.clusterArchive.delete(archived.id)
  let x = 0
  let y = 0
  for (const m of group.members) {
    const rec = store.nodes.get(m)
    x += rec.x
    y += rec.y
    store.nodes.set(m, { ...rec, inCluster: id })
  }
  const now = store.stamp()
  store.nodes.set(id, {
    x: x / group.members.length,
    y: y / group.members.length,
    label: group.label,
    style: CLUSTER_STYLE,
    created: now,
    modified: now,
    overrides: { 'background-color': group.color },
    ...saved,
    cluster: { ...saved?.cluster, collapsed: true, mode },
  })
}

/**
 * Cluster the factors, replacing any existing clustering
 * @param {MapStore} store
 * @param {string} mode 'none', 'style', 'color', or an attribute name; or 'groups' with options.groups
 * @param {object} [options]
 * @param {Map<string, {label: string, color: string, members: Array<string>}>} [options.groups]
 *   groups computed elsewhere (e.g. by community detection), used when mode is 'groups'
 * @returns {number} the number of clusters made
 */
export function clusterBy(store, mode, options = {}) {
  if (mode !== 'none') requireNoCollections(store)
  let made = 0
  store.transact((transaction) => {
    releaseAll(store)
    if (mode === 'none') {
      store.meta.set('settings', { ...store.meta.get('settings'), cluster: 'none' })
      transaction.meta.set('clusterAction', { mode: 'none', count: 0 })
      return
    }
    const groups = mode === 'groups' ? options.groups : groupBy(store, describer(store, mode))
    let n = 0
    for (const [key, group] of groups) {
      if (group.members.length < MIN_CLUSTER_SIZE) continue
      n++
      addCluster(
        store,
        `cluster-${options.name ?? mode}-${key}`,
        { ...group, label: group.label || `Cluster ${n}` },
        options.name ?? mode
      )
      made++
    }
    store.meta.set('settings', {
      ...store.meta.get('settings'),
      cluster: options.name ?? mode,
    })
    transaction.meta.set('clusterAction', { mode: options.name ?? mode, count: made })
  })
  return made
}

/**
 * Find the most common value
 * @param {Array<string>} values
 * @returns {string|undefined}
 */
function mostFrequent(values) {
  const counts = new Map()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/**
 * Cluster the factors into communities found by the Louvain method
 * @param {MapStore} store
 * @returns {number} the number of clusters made, or -1 if the map has no links to analyse
 */
export function clusterByLouvain(store) {
  requireNoCollections(store)
  const ids = plainNodes(store).map(([id]) => id)
  const edges = [...store.edges.values()]
    .filter((e) => store.nodes.has(e.source) && store.nodes.has(e.target))
    .map((e) => ({ source: e.source, target: e.target, weight: 1 }))
  if (edges.length === 0) return -1
  const partition = jLouvain(ids, edges)
  const groups = new Map()
  for (const id of ids) {
    const key = partition[id]
    if (key === undefined) continue
    if (!groups.has(key)) groups.set(key, { label: `Cluster ${Number(key) + 1}`, members: [] })
    groups.get(key).members.push(id)
  }
  for (const g of groups.values()) {
    g.color = mostFrequent(
      g.members.map((m) => nodeCss(store, store.nodes.get(m))['background-color'])
    )
  }
  return clusterBy(store, 'groups', { groups, name: 'louvain' })
}

/**
 * Show or hide the members of a cluster
 * @param {MapStore} store
 * @param {string} id cluster node id
 * @param {boolean} collapsed
 * @returns {void}
 */
export function setCollapsed(store, id, collapsed) {
  const rec = store.nodes.get(id)
  if (!rec?.cluster) return
  store.transact(() => store.nodes.set(id, { ...rec, cluster: { ...rec.cluster, collapsed } }))
}

/**
 * Remove one cluster, leaving its members as ordinary factors
 * @param {MapStore} store
 * @param {string} id cluster node id
 * @returns {void}
 */
export function dissolveCluster(store, id) {
  store.transact(() => {
    const members = []
    for (const [mid, rec] of store.nodes.entries()) {
      if (rec.inCluster !== id) continue
      members.push(mid)
      const { inCluster, ...rest } = rec
      store.nodes.set(mid, rest)
    }
    const record = store.nodes.get(id)
    if (record?.cluster) archiveCluster(store, id, record, members)
    store.nodes.delete(id)
  })
}
