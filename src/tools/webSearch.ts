// src/tools/webSearch.ts
// Web search via DuckDuckGo Instant Answer API.
// No API key required. Returns structured results.
//
// Two modes:
//   1. Instant Answer — best for factual queries, definitions, quick lookups
//   2. HTML scrape fallback — for queries that need real result links
//
// DDG API endpoint: https://api.duckduckgo.com/?q=QUERY&format=json
// This is a public, free API with no auth required.

import type { ToolResult } from '../types.js';

const DDG_API = 'https://api.duckduckgo.com/';
const DDG_HTML = 'https://html.duckduckgo.com/html/';
const TIMEOUT_MS = 10_000;

// ─── Types ────────────────────────────────────────────────────────────────────

interface DDGResult {
  AbstractText: string;
  AbstractSource: string;
  AbstractURL: string;
  Answer: string;
  AnswerType: string;
  Definition: string;
  DefinitionSource: string;
  RelatedTopics: Array<{
    Text?: string;
    FirstURL?: string;
    Name?: string;
    Topics?: Array<{ Text: string; FirstURL: string }>;
  }>;
  Results: Array<{
    Text: string;
    FirstURL: string;
  }>;
  Type: string;
  Redirect: string;
}

// ─── Main Search ──────────────────────────────────────────────────────────────

export async function webSearch(query: string, maxResults = 8): Promise<ToolResult> {
  if (!query.trim()) {
    return { success: false, output: '', error: 'Search query cannot be empty' };
  }

  try {
    // Try instant answer API first
    const instantResult = await tryInstantAnswer(query);

    if (instantResult) {
      return { success: true, output: instantResult };
    }

    // Fall back to HTML search scrape for regular results
    const htmlResult = await tryHtmlSearch(query, maxResults);
    return { success: true, output: htmlResult };

  } catch (e: unknown) {
    const msg = (e as Error).message;

    if (msg.includes('ENOTFOUND') || msg.includes('fetch failed')) {
      return {
        success: false,
        output: '',
        error: 'No internet connection or DNS failed. Try web_fetch with a direct URL instead.',
      };
    }

    return { success: false, output: '', error: `Search failed: ${msg}` };
  }
}

// ─── Instant Answer API ───────────────────────────────────────────────────────

async function tryInstantAnswer(query: string): Promise<string | null> {
  const url = new URL(DDG_API);
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('no_html', '1');
  url.searchParams.set('skip_disambig', '1');

  const resp = await fetch(url.toString(), {
    headers: { 'User-Agent': 'Zenith-AI-Agent/1.0' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!resp.ok) return null;

  const data = (await resp.json()) as DDGResult;

  const parts: string[] = [`Search: "${query}"\n`];
  let hasContent = false;

  // Direct answer (e.g. calculations, conversions)
  if (data.Answer) {
    parts.push(`Answer: ${data.Answer}`);
    hasContent = true;
  }

  // Definition
  if (data.Definition) {
    parts.push(`Definition: ${data.Definition}`);
    if (data.DefinitionSource) parts.push(`Source: ${data.DefinitionSource}`);
    hasContent = true;
  }

  // Abstract (Wikipedia-style summary)
  if (data.AbstractText) {
    parts.push(`\nSummary (${data.AbstractSource || 'unknown'}):\n${data.AbstractText}`);
    if (data.AbstractURL) parts.push(`Read more: ${data.AbstractURL}`);
    hasContent = true;
  }

  // Direct results
  if (data.Results && data.Results.length > 0) {
    parts.push('\nResults:');
    for (const r of data.Results.slice(0, 5)) {
      if (r.Text && r.FirstURL) {
        parts.push(`• ${r.Text.slice(0, 120)}\n  ${r.FirstURL}`);
      }
    }
    hasContent = true;
  }

  // Related topics (flatten nested)
  const topics: Array<{ Text: string; FirstURL: string }> = [];
  for (const topic of data.RelatedTopics || []) {
    if (topic.Text && topic.FirstURL) {
      topics.push({ Text: topic.Text, FirstURL: topic.FirstURL });
    } else if (topic.Topics) {
      for (const sub of topic.Topics) {
        topics.push(sub);
      }
    }
  }

  if (topics.length > 0 && !hasContent) {
    // Only show topics if we have no better content
    parts.push('\nRelated:');
    for (const t of topics.slice(0, 5)) {
      parts.push(`• ${t.Text.slice(0, 120)}\n  ${t.FirstURL}`);
    }
    hasContent = true;
  }

  if (!hasContent) return null;
  return parts.join('\n');
}

// ─── HTML Search Fallback ─────────────────────────────────────────────────────
// Scrapes DDG's lite HTML interface for regular search results.
// Returns clean title + snippet + URL for each result.

async function tryHtmlSearch(query: string, maxResults: number): Promise<string> {
  const url = new URL(DDG_HTML);
  url.searchParams.set('q', query);

  const resp = await fetch(url.toString(), {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; Zenith-AI-Agent/1.0)',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!resp.ok) {
    return `No results found for: "${query}"`;
  }

  const html = await resp.text();
  const results = parseHtmlResults(html, maxResults);

  if (results.length === 0) {
    return `No results found for: "${query}"\n\nTry rephrasing the query or use web_fetch with a direct URL.`;
  }

  const lines = [`Search: "${query}"\n`];
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    lines.push(`${i + 1}. ${r.title}`);
    if (r.snippet) lines.push(`   ${r.snippet}`);
    lines.push(`   ${r.url}\n`);
  }

  return lines.join('\n');
}

// ─── HTML Parser ──────────────────────────────────────────────────────────────

interface SearchResult {
  title: string;
  snippet: string;
  url: string;
}

function parseHtmlResults(html: string, max: number): SearchResult[] {
  const results: SearchResult[] = [];

  // Extract all result links and snippets via per-field regex passes
  const urlPattern = /class="result__url"[^>]*>([^<]+)</g;
  const titlePattern = /class="result__a"[^>]*>([^<]+)</g;
  const snipPattern = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;

  const urls: string[] = [];
  const titles: string[] = [];
  const snippets: string[] = [];

  let m: RegExpExecArray | null;

  while ((m = urlPattern.exec(html)) !== null) {
    urls.push(m[1].trim());
  }

  while ((m = titlePattern.exec(html)) !== null) {
    titles.push(m[1].trim());
  }

  while ((m = snipPattern.exec(html)) !== null) {
    // Strip inline HTML tags from snippet
    const clean = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    snippets.push(clean);
  }

  const count = Math.min(max, urls.length, titles.length);
  for (let i = 0; i < count; i++) {
    const url = urls[i];
    if (!url || url.startsWith('//duckduckgo') || url.includes('duckduckgo.com')) continue;

    results.push({
      title: titles[i] || 'No title',
      snippet: snippets[i] || '',
      url: url.startsWith('http') ? url : `https://${url}`,
    });

    if (results.length >= max) break;
  }

  return results;
}
