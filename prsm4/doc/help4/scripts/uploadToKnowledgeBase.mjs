/**
 * Copy the built PRSM 4 manual to the S3 bucket behind the Help Assistant's Bedrock
 * knowledge base, with a citation metadata file for each page, then sync the knowledge base.
 *
 * Usage (from the repository root): npm --prefix prsm4 run upload:help
 * To list the pages without contacting AWS, after building the manual:
 *   node prsm4/doc/help4/scripts/uploadToKnowledgeBase.mjs --dry-run
 */
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectsCommand,
  paginateListObjectsV2,
} from '@aws-sdk/client-s3'
import {
  BedrockAgentClient,
  StartIngestionJobCommand,
  GetIngestionJobCommand,
} from '@aws-sdk/client-bedrock-agent'

const REGION = 'eu-west-2'
const BUCKET = 'prsm-help4' // must be used for nothing else: other objects are deleted
const KNOWLEDGE_BASE_ID = '2VGCC61YTE'
const DATA_SOURCE_ID = 'WE057K8FNS'
const WEB_URL = 'https://prsm.uk/doc/help4/doc_build/manual/'
const HELP_DIR = path.resolve(import.meta.dirname, '..')
const SOURCE_DIR = path.join(HELP_DIR, 'docs', 'manual')
const BUILD_DIR = path.join(HELP_DIR, 'doc_build', 'manual')
const POLL_MS = 5000

const s3 = new S3Client({ region: REGION })
const bedrock = new BedrockAgentClient({ region: REGION })

/**
 * List the pages that have a source file. The build folder also keeps the output of
 * pages that have since been renamed or removed, which must not be uploaded.
 * @returns {Promise<string[]>} keys such as 'Advanced/API.md'
 */
async function currentPages() {
  const files = await readdir(SOURCE_DIR, { recursive: true })
  return files
    .filter((file) => /\.mdx?$/.test(file))
    .map((file) =>
      file
        .split(path.sep)
        .join('/')
        .replace(/\.mdx?$/, '.md')
    )
    .sort()
}

/**
 * The address of a page in the live manual.
 * @param {string} key
 * @returns {string}
 */
function citationUrl(key) {
  return WEB_URL + encodeURI(key.replace(/\.md$/, '.html'))
}

/**
 * Read a built page, without the preamble that rspress adds for AI agents
 * @param {string} key
 * @returns {Promise<string>}
 */
async function readPage(key) {
  const markdown = await readFile(path.join(BUILD_DIR, key), 'utf8')
  return markdown.replace(/^> For AI agents:.*\n\s*/, '')
}

/**
 * Store one object in the bucket
 * @param {string} key
 * @param {string} body
 * @param {string} contentType
 */
async function putObject(key, body, contentType) {
  await s3.send(
    new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body, ContentType: contentType })
  )
}

/**
 * Upload a page and its metadata file
 * @param {{key: string, body: string}} page
 */
async function uploadPage({ key, body }) {
  const metadata = {
    metadataAttributes: {
      'x-amz-bedrock-kb-source-uri': citationUrl(key),
      doc_type: 'manual',
    },
  }
  await putObject(key, body, 'text/markdown; charset=utf-8')
  await putObject(`${key}.metadata.json`, JSON.stringify(metadata, null, 4), 'application/json')
  console.log(`Uploaded: ${key} -> ${citationUrl(key)}`)
}

/**
 * Delete objects left over from earlier uploads, so that the knowledge base forgets them
 * @param {string[]} pages keys of the pages just uploaded
 */
async function deleteStaleObjects(pages) {
  const wanted = new Set(pages.flatMap((key) => [key, `${key}.metadata.json`]))
  const stale = []
  for await (const batch of paginateListObjectsV2({ client: s3 }, { Bucket: BUCKET })) {
    stale.push(...(batch.Contents ?? []).filter(({ Key }) => !wanted.has(Key)))
  }
  if (!stale.length) return
  const Objects = stale.map(({ Key }) => ({ Key }))
  const result = await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects } }))
  if (result.Errors?.length) throw new Error(`Could not delete: ${result.Errors[0].Message}`)
  console.log(`Deleted: ${Objects.map(({ Key }) => Key).join(', ')}`)
}

/**
 * Tell Bedrock to index the bucket again and wait until it has finished
 */
async function syncKnowledgeBase() {
  const ids = { knowledgeBaseId: KNOWLEDGE_BASE_ID, dataSourceId: DATA_SOURCE_ID }
  let { ingestionJob: job } = await bedrock.send(new StartIngestionJobCommand(ids))
  const { ingestionJobId } = job
  console.log(`Sync started (job ${ingestionJobId})`)
  while (!['COMPLETE', 'FAILED', 'STOPPED'].includes(job.status)) {
    await sleep(POLL_MS)
    const command = new GetIngestionJobCommand({ ...ids, ingestionJobId })
    job = (await bedrock.send(command)).ingestionJob
    console.log(`Status: ${job.status}`)
  }
  reportSync(job)
}

/**
 * Show the outcome of a sync
 * @param {import('@aws-sdk/client-bedrock-agent').IngestionJob} job
 */
function reportSync({ status, statistics, failureReasons = [] }) {
  console.log(statistics)
  failureReasons.forEach((reason) => console.warn(reason))
  if (status !== 'COMPLETE' || statistics?.numberOfDocumentsFailed) {
    throw new Error(`Sync ${status} with errors: check the AWS console`)
  }
  console.log('Sync finished successfully')
}

/**
 * Upload the manual and sync the knowledge base
 */
async function main() {
  const keys = await currentPages()
  if (!keys.length) throw new Error(`No manual pages found in ${SOURCE_DIR}`)
  // read every page before changing the bucket, so that a missing build changes nothing
  const pages = await Promise.all(keys.map(async (key) => ({ key, body: await readPage(key) })))
  if (process.argv.includes('--dry-run')) {
    keys.forEach((key) => console.log(`${key} -> ${citationUrl(key)}`))
    console.log(`Dry run: ${keys.length} pages would be uploaded to s3://${BUCKET}`)
    return
  }
  for (const page of pages) await uploadPage(page)
  await deleteStaleObjects(keys)
  await syncKnowledgeBase()
}

await main()
