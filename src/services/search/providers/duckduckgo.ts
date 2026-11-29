import type {SearchProvider, SearchHit, SearchOptions} from '../types';
import {fetchJson, fetchText} from './http';

interface DdgTopic {
  Text?: string;
  FirstURL?: string;
  Topics?: DdgTopic[];
}

interface DdgInstantAnswer {
  AbstractText?: string;
  AbstractURL?: string;
  Heading?: string;
  RelatedTopics?: DdgTopic[];
  Results?: DdgTopic[];
  type?: string;
}

const flattenTopics = (topics: DdgTopic[] | undefined, out: SearchHit[]) => {
  for (const topic of topics ?? []) {
    if (topic.Topics) {
      flattenTopics(topic.Topics, out);
      continue;
    }
    if (!topic.FirstURL || !topic.Text) {
      continue;
    }
    const split = topic.Text.indexOf(' - ');
    const title = split > 0 ? topic.Text.slice(0, split) : topic.Text;
    const snippet = split > 0 ? topic.Text.slice(split + 3) : topic.Text;
    out.push({title, url: topic.FirstURL, snippet});
  }
};

const decodeResultUrl = (href: string): string => {
  try {
    const absolute = href.startsWith('//') ? `https:${href}` : href;
    const parsed = new URL(absolute, 'https://duckduckgo.com');
    const uddg = parsed.searchParams.get('uddg');
    return uddg ? decodeURIComponent(uddg) : absolute;
  } catch {
    return href;
  }
};

const stripTags = (value: string): string =>
  value
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();

/** HTML results from html.duckduckgo.com when the instant-answer API has nothing. */
export const parseDuckDuckGoHtml = (html: string, maxResults: number): SearchHit[] => {
  const hits: SearchHit[] = [];
  const pattern =
    /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) && hits.length < maxResults) {
    const url = decodeResultUrl(match[1]);
    const title = stripTags(match[2]);
    if (!url || !title) {
      continue;
    }
    const after = html.slice(pattern.lastIndex, pattern.lastIndex + 600);
    const snippetMatch = after.match(
      /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)>/,
    );
    hits.push({
      title,
      url,
      snippet: snippetMatch ? stripTags(snippetMatch[1]) : title,
    });
  }
  return hits;
};

export class DuckDuckGoProvider implements SearchProvider {
  readonly id = 'duckduckgo' as const;

  async search(
    query: string,
    opts: SearchOptions,
    signal?: AbortSignal,
  ): Promise<SearchHit[]> {
    const instant = await fetchJson<DdgInstantAnswer>(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
      {method: 'GET', signal},
      {timeoutMs: 8000},
    );
    const shaped =
      Array.isArray(instant.RelatedTopics) ||
      typeof instant.AbstractText === 'string' ||
      Array.isArray(instant.Results);
    if (!shaped) {
      return [];
    }
    const hits: SearchHit[] = [];
    if (instant.AbstractURL && instant.AbstractText) {
      hits.push({
        title: instant.Heading || instant.AbstractURL,
        url: instant.AbstractURL,
        snippet: instant.AbstractText,
      });
    }
    flattenTopics(instant.Results, hits);
    flattenTopics(instant.RelatedTopics, hits);
    if (hits.length > 0) {
      return hits.slice(0, opts.maxResults);
    }
    const html = await fetchText(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
      {
        method: 'GET',
        headers: {'User-Agent': 'OrbeOffline/1.0'},
        signal,
      },
      8000,
    );
    return parseDuckDuckGoHtml(html, opts.maxResults);
  }
}
