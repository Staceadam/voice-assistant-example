import Fastify from 'fastify'

const GROQ_API_KEY = process.env.GROQ_API_KEY
const SEARXNG_URL = process.env.SEARXNG_URL || 'http://localhost:8080'

interface SearchResult {
  title: string
  url: string
  content: string
}

interface SearxngResponse {
  results: SearchResult[]
}

interface GroqMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

interface GroqResponse {
  choices: Array<{
    message: {
      content: string
    }
  }>
}

async function search(query: string): Promise<string> {
  // Step 1: Query SearXNG metasearch engine
  const searchResponse = await fetch(
    `${SEARXNG_URL}/search?q=${encodeURIComponent(query)}&format=json`
  )
  const searchData = (await searchResponse.json()) as SearxngResponse
  const results = searchData.results.slice(0, 5)

  if (results.length === 0) {
    return "I couldn't find any relevant information for that query."
  }

  // Step 2: Build context from search results
  const context = results
    .map((r, i) => `[${i + 1}] ${r.title}: ${r.content}`)
    .join('\n\n')

  // Step 3: Summarize with Groq LLM
  const groqResponse = await fetch(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${GROQ_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        messages: [
          {
            role: 'system',
            content:
              'Answer in EXACTLY 1-2 short sentences. Be concise and conversational, suitable for voice output.',
          },
          {
            role: 'user',
            content: `Based on these search results, answer: "${query}"\n\n${context}`,
          },
        ] satisfies GroqMessage[],
        temperature: 0.3,
        max_tokens: 150,
      }),
    }
  )

  const completion = (await groqResponse.json()) as GroqResponse
  return completion.choices[0].message.content
}

const fastify = Fastify({ logger: true })

fastify.get('/health', async () => {
  return { status: 'ok' }
})

fastify.post<{ Body: { query: string } }>('/search', async (request, reply) => {
  const { query } = request.body

  if (!query) {
    return reply.status(400).send({ error: 'query is required' })
  }

  try {
    const message = await search(query)
    return { status: 'success', message }
  } catch (error) {
    fastify.log.error(error)
    return reply.status(500).send({
      status: 'error',
      message: 'Search failed',
    })
  }
})

const start = async () => {
  try {
    await fastify.listen({ port: 8765, host: '0.0.0.0' })
  } catch (err) {
    fastify.log.error(err)
    process.exit(1)
  }
}

start()
