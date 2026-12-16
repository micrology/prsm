const realFetch = globalThis.fetch

// Keep note-generation tests local while exercising the server's real Bedrock request.
globalThis.fetch = (input, options) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  if (/^bedrock-runtime\.[^.]+\.amazonaws\.com$/.test(url.hostname)) {
    return realFetch(process.env.TEST_BEDROCK_URL, {
      method: options.method,
      headers: { 'content-type': 'application/json' },
      body: options.body,
    })
  }
  return realFetch(input, options)
}
