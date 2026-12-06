export class ChatToolError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const DISALLOWED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".test",
  ".invalid",
  ".example",
];
const MAX_FETCH_BYTES = 1_500_000;
const MAX_PAGE_TEXT = 12_000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function safePublicUrl(input) {
  if (typeof input !== "string" || input.length > 2048) {
    throw new ChatToolError("Enter a valid public web address.");
  }

  let url;
  try {
    url = new URL(input);
  } catch {
    throw new ChatToolError("Enter a valid public web address.");
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    !["", "80", "443"].includes(url.port) ||
    !hostname.includes(".") ||
    hostname.includes(":") ||
    /^[\d.]+$/.test(hostname) ||
    DISALLOWED_HOST_SUFFIXES.some((suffix) => hostname === suffix.slice(1) || hostname.endsWith(suffix)) ||
    hostname === "localhost" ||
    hostname === "home.arpa" ||
    hostname.endsWith(".home.arpa")
  ) {
    throw new ChatToolError("Only public HTTP or HTTPS websites can be fetched.");
  }

  url.hash = "";
  return url;
}

function decodeHtmlEntities(value) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (match, code) => {
      const point = code[0].toLowerCase() === "x"
        ? Number.parseInt(code.slice(1), 16)
        : Number.parseInt(code, 10);
      return Number.isInteger(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point)
        : match;
    });
}

function stripTags(value) {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

async function readLimitedBody(response) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_FETCH_BYTES) {
    throw new ChatToolError("That webpage is too large to summarize.", 413);
  }

  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > MAX_FETCH_BYTES) {
        await reader.cancel();
        throw new ChatToolError("That webpage is too large to summarize.", 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function extractPageText(html) {
  const title = stripTags(html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] || "");
  const text = decodeHtmlEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|iframe|form|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/section|\/article|\/main)\b[^>]*>/gi, "\n")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!text) throw new ChatToolError("No readable page text was found at that address.", 422);
  return { title, text: text.slice(0, MAX_PAGE_TEXT) };
}

export async function fetchPublicPage(input, fetchImpl = fetch) {
  let url = safePublicUrl(input);

  for (let redirects = 0; redirects <= 3; redirects += 1) {
    let response;
    try {
      response = await fetchImpl(url, {
        headers: {
          Accept: "text/html, text/plain, application/xhtml+xml",
          "User-Agent": "MissLapaAI/1.0 (+https://misslapa.ai)",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(8_000),
      });
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        throw new ChatToolError("The webpage took too long to respond.", 504);
      }
      throw new ChatToolError("The webpage could not be reached.", 502);
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      if (!location || redirects === 3) {
        throw new ChatToolError("The webpage redirected too many times.", 422);
      }
      url = safePublicUrl(new URL(location, url).toString());
      continue;
    }

    if (!response.ok) {
      throw new ChatToolError("The webpage could not be read.", 502);
    }

    const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!["text/html", "text/plain", "application/xhtml+xml"].includes(contentType)) {
      throw new ChatToolError("That address does not contain a readable webpage.", 415);
    }

    const html = await readLimitedBody(response);
    return { url: url.toString(), ...extractPageText(html) };
  }

  throw new ChatToolError("The webpage could not be read.", 502);
}

function unwrapSearchUrl(value) {
  const url = new URL(decodeHtmlEntities(value), "https://html.duckduckgo.com");
  if (url.hostname.endsWith("duckduckgo.com") && url.pathname === "/l/") {
    return url.searchParams.get("uddg") || "";
  }
  return url.toString();
}

export function parseSearchResults(html) {
  const results = [];
  const anchors = html.matchAll(/<a\b([^>]*class=["'][^"']*\bresult__a\b[^"']*["'][^>]*)>([\s\S]*?)<\/a\s*>/gi);

  for (const match of anchors) {
    const href = match[1].match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (!href) continue;

    let url;
    try {
      url = safePublicUrl(unwrapSearchUrl(href));
    } catch {
      continue;
    }

    const title = stripTags(match[2]);
    const resultBlock = html.slice(match.index, match.index + 4000);
    const snippet = stripTags(
      resultBlock.match(/<a\b[^>]*class=["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/a\s*>/i)?.[1] ||
      resultBlock.match(/<td\b[^>]*class=["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/td\s*>/i)?.[1] ||
      "",
    );

    if (title && !results.some((result) => result.url === url.toString())) {
      results.push({ title, url: url.toString(), snippet });
    }
    if (results.length === 5) break;
  }

  return results;
}

async function searchWikipedia(query, fetchImpl) {
  const searchUrl = new URL("https://en.wikipedia.org/w/api.php");
  searchUrl.search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    list: "search",
    srlimit: "5",
    srsearch: query,
    utf8: "1",
  });

  const response = await fetchImpl(searchUrl, {
    headers: {
      Accept: "application/json",
      "User-Agent": "MissLapaAI/1.0 (https://misslapa.ai; public search)",
    },
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new ChatToolError("Public web search is temporarily unavailable.", 502);

  const data = await response.json();
  return (data.query?.search || []).flatMap((item) => {
    if (typeof item.title !== "string" || typeof item.pageid !== "number") return [];
    return [{
      title: item.title,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, "_"))}`,
      snippet: stripTags(item.snippet || ""),
    }];
  });
}

export async function searchPublicWeb(query, fetchImpl = fetch) {
  const normalizedQuery = typeof query === "string" ? query.trim() : "";
  if (normalizedQuery.length < 2 || normalizedQuery.length > 200) {
    throw new ChatToolError("Enter a search query between 2 and 200 characters.");
  }

  let results = [];
  try {
    const response = await fetchImpl(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(normalizedQuery)}`,
      {
        headers: {
          Accept: "text/html",
          "User-Agent": "MissLapaAI/1.0 (+https://misslapa.ai)",
        },
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (response.ok) {
      results = parseSearchResults(await readLimitedBody(response));
    }
  } catch {
    results = [];
  }

  if (results.length === 0) {
    try {
      results = await searchWikipedia(normalizedQuery, fetchImpl);
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        throw new ChatToolError("Web search took too long. Please try again.", 504);
      }
      if (error instanceof ChatToolError) throw error;
      throw new ChatToolError("Web search is temporarily unavailable.", 502);
    }
  }

  if (results.length === 0) {
    throw new ChatToolError("No useful public search results were found. Try a different query.", 404);
  }
  return results;
}
