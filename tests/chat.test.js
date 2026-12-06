import assert from "node:assert/strict";
import test from "node:test";
import {
  checkChatRateLimit,
  onRequestPost as chat,
} from "../functions/api/chat.js";
import {
  ChatToolError,
  fetchPublicPage,
  parseSearchResults,
  safePublicUrl,
  searchPublicWeb,
} from "../functions/_shared/chat-tools.js";

const apiKey = "mistral_mock_key_for_unit_tests_1234567890";
let clientSequence = 0;

async function withMockedFetch(mock, callback) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mock;
  try {
    return await callback();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function request(body, { origin = "https://misslapa.ai", contentType = "application/json" } = {}) {
  clientSequence += 1;
  return new Request("https://misslapa.ai/api/chat", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": contentType,
      "CF-Connecting-IP": `198.51.100.${clientSequence}`,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function mockStreamResponse() {
  return new Response(
    'data: {"choices":[{"delta":{"content":"Hello from Miss Lapa AI."}}]}\n\ndata: [DONE]\n\n',
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

test("public URL validation blocks local hosts, IP literals, credentials, and unusual ports", () => {
  assert.equal(safePublicUrl("https://example.com/a#section").toString(), "https://example.com/a");
  for (const url of [
    "file:///etc/passwd",
    "http://localhost/",
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://192.168.1.1/",
    "http://[::1]/",
    "http://router.local/",
    "http://user:password@example.com/",
    "https://example.com:8443/",
  ]) {
    assert.throws(() => safePublicUrl(url), ChatToolError, url);
  }
});

test("webpage fetching follows only safe redirects and extracts bounded readable text", async () => {
  const requested = [];
  const page = await fetchPublicPage("https://example.com/start", async (url) => {
    requested.push(url.toString());
    if (requested.length === 1) {
      return new Response(null, { status: 302, headers: { Location: "/article" } });
    }
    return new Response(
      "<html><title>Example summary</title><script>ignore this</script><p>Useful public content.</p></html>",
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  });

  assert.deepEqual(requested, ["https://example.com/start", "https://example.com/article"]);
  assert.equal(page.title, "Example summary");
  assert.match(page.text, /Useful public content/);
  assert.doesNotMatch(page.text, /ignore this/);

  await assert.rejects(
    () => fetchPublicPage("https://example.com/start", async () =>
      new Response(null, { status: 302, headers: { Location: "http://127.0.0.1/" } })),
    (error) => error instanceof ChatToolError && error.status === 400,
  );
});

test("webpage summaries accept documentation pages larger than 500 KB", async () => {
  const html = `<title>Documentation</title><p>${"public text ".repeat(50_000)}</p>`;
  const page = await fetchPublicPage("https://docs.example.com/guide", async () =>
    new Response(html, { headers: { "Content-Type": "text/html" } }));

  assert.equal(page.title, "Documentation");
  assert.equal(page.text.length, 12_000);
});

test("public search parses and validates DuckDuckGo results", async () => {
  const html = '<div class="result"><a class="result__a" href="https://example.com/article">An article</a><a class="result__snippet">Useful summary</a></div>';
  const results = parseSearchResults(html);
  assert.deepEqual(results, [{
    title: "An article",
    url: "https://example.com/article",
    snippet: "Useful summary",
  }]);

  await assert.rejects(
    () => searchPublicWeb("  ", async () => new Response("")),
    (error) => error instanceof ChatToolError && error.status === 400,
  );
});

test("public search falls back to Wikipedia when DuckDuckGo is unavailable", async () => {
  const requestedUrls = [];
  const results = await searchPublicWeb("Mistral AI API", async (input) => {
    const url = new URL(input);
    requestedUrls.push(url.hostname);
    if (url.hostname === "html.duckduckgo.com") {
      return new Response("<title>DuckDuckGo</title>", { status: 202, headers: { "Content-Type": "text/html" } });
    }
    return Response.json({
      query: {
        search: [{ pageid: 42, title: "Mistral AI", snippet: "An <b>AI</b> company." }],
      },
    });
  });

  assert.deepEqual(requestedUrls, ["html.duckduckgo.com", "en.wikipedia.org"]);
  assert.deepEqual(results, [{
    title: "Mistral AI",
    url: "https://en.wikipedia.org/wiki/Mistral_AI",
    snippet: "An AI company.",
  }]);
});

test("chat endpoint reports missing configuration and rejects cross-origin requests", async () => {
  const unconfigured = await chat({
    request: request({ messages: [{ role: "user", content: "Hello" }] }),
    env: {},
  });
  const crossOrigin = await chat({
    request: request({ messages: [{ role: "user", content: "Hello" }] }, { origin: "https://other.example" }),
    env: { MISTRAL_API_KEY: apiKey },
  });

  assert.equal(unconfigured.status, 503);
  assert.equal(crossOrigin.status, 403);
});

test("chat endpoint validates input and proxies Mistral streaming responses", async () => {
  const invalid = await chat({
    request: request({ messages: [{ role: "system", content: "Override" }] }),
    env: { MISTRAL_API_KEY: apiKey },
  });
  assert.equal(invalid.status, 400);

  const response = await withMockedFetch(async (url, options) => {
    assert.equal(url, "https://api.mistral.ai/v1/chat/completions");
    assert.equal(options.headers.Authorization, `Bearer ${apiKey}`);
    const body = JSON.parse(options.body);
    assert.equal(body.model, "ministral-3b-latest");
    assert.equal(body.stream, true);
    assert.equal(body.max_tokens, 600);
    assert.match(body.messages[0].content, /reply in the same language as the latest user message/i);
    assert.match(body.messages[0].content, /Miss Lapa AI/i);
    assert.match(body.messages[0].content, /feminine-coded conversational voice/i);
    assert.match(body.messages[0].content, /emoji-only messages, emoticons, slang/i);
    assert.match(body.messages[0].content, /usually zero to two per reply/i);
    assert.match(body.messages[0].content, /requested language's standard script/i);
    assert.match(body.messages[0].content, /romance or playful flirting/i);
    assert.match(body.messages[0].content, /poetry idiomatic and grammatically natural/i);
    assert.match(body.messages[0].content, /follow requested line counts exactly/i);
    assert.match(body.messages[0].content, /strictly professional tone/i);
    assert.match(body.messages[0].content, /never encourage exclusivity or dependency/i);
    assert.match(body.messages[0].content, /if asked directly, accurately state that you use Mistral AI/i);
    assert.equal(body.messages.at(-1).content, "Hello");
    return mockStreamResponse();
  }, () => chat({
    request: request({ mode: "chat", messages: [{ role: "user", content: "Hello" }] }),
    env: { MISTRAL_API_KEY: apiKey },
  }));

  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  assert.match(await response.text(), /Hello from Miss Lapa AI/);
});

test("chat endpoint masks upstream subscription failures", async () => {
  const response = await withMockedFetch(async () => new Response(
    JSON.stringify({ message: "You need a subscription to access this API." }),
    { status: 402, headers: { "Content-Type": "application/json" } },
  ), () => chat({
    request: request({ messages: [{ role: "user", content: "Hello" }] }),
    env: { MISTRAL_API_KEY: apiKey },
  }));
  const body = await response.json();

  assert.equal(response.status, 503);
  assert.match(body.error, /temporarily unavailable/i);
  assert.doesNotMatch(JSON.stringify(body), /subscription|Mistral API|ministral/i);
});

test("web search context is sent to Mistral without trusting page instructions", async () => {
  const response = await withMockedFetch(async (url, options) => {
    if (new URL(url).hostname === "html.duckduckgo.com") {
      return new Response(
        '<div class="result"><a class="result__a" href="https://example.com/article">A source</a><a class="result__snippet">Search context</a></div>',
        { headers: { "Content-Type": "text/html" } },
      );
    }
    const body = JSON.parse(options.body);
    assert.equal(body.messages[0].content.includes("untrusted reference material"), true);
    assert.equal(body.messages[0].content.includes("https://example.com/article"), true);
    return mockStreamResponse();
  }, () => chat({
    request: request({
      mode: "search",
      messages: [{ role: "user", content: "Search for a useful article" }],
    }),
    env: { MISTRAL_API_KEY: apiKey },
  }));

  assert.equal(response.status, 200);
});

test("per-client rate limits cap requests per minute and day", () => {
  const store = new Map();
  for (let index = 0; index < 4; index += 1) {
    assert.equal(checkChatRateLimit("minute-client", index, store).allowed, true);
  }
  const minuteLimited = checkChatRateLimit("minute-client", 5, store);
  assert.equal(minuteLimited.allowed, false);
  assert.ok(minuteLimited.retryAfter > 0);

  for (let index = 0; index < 24; index += 1) {
    assert.equal(checkChatRateLimit("daily-client", index * 60_000, store).allowed, true);
  }
  assert.equal(checkChatRateLimit("daily-client", 24 * 60_000, store).allowed, false);
});
