/**
 * Local API connectivity test.
 * Usage: node tests/test-local-api.js
 *
 * Tests the local LLM proxy to verify correct endpoint and auth headers
 * before wiring up the extension config.
 */

const BASE_URL = 'http://localhost:6655/anthropic/v1';
const API_KEY  = '71a84ae9-3612-41a9-bec2-85e433c3b4d3';
const MODEL    = 'claude-haiku-4-5-20251001';

async function testConnection() {
  console.log(`Sending request to ${BASE_URL}/messages ...\n`);

  const res = await fetch(`${BASE_URL}/messages`, {
    method: 'POST',
    headers: {
      'Authorization':      `Bearer ${API_KEY}`,
      'x-api-key':          API_KEY,
      'anthropic-version':  '2023-06-01',
      'content-type':       'application/json',
    },
    body: JSON.stringify({
      model:      MODEL,
      max_tokens: 256,
      system:     'You are a SAP knowledge assistant. Answer in 2-3 sentences.',
      messages:   [{ role: 'user', content: 'What is BAdI in SAP ABAP?' }],
    }),
    signal: AbortSignal.timeout(15000),
  });

  const body = await res.text();

  if (!res.ok) {
    console.error(`FAIL  HTTP ${res.status}`);
    console.error(body);
    process.exit(1);
  }

  const data = JSON.parse(body);
  const text = data.content?.[0]?.text ?? '(empty)';

  console.log(`OK    HTTP ${res.status}`);
  console.log(`Model: ${data.model}`);
  console.log(`Reply: ${text}\n`);
}

testConnection().catch((err) => {
  console.error('ERROR', err.message);
  process.exit(1);
});
