/**
 * A small, read-only client for the Airtable REST API (see AIRTABLE.md for the base). It has no
 * Astro imports, so plain Node scripts can use it too.
 */

export interface AirtableRecord<Fields = Record<string, unknown>> {
  id: string;
  createdTime: string;
  fields: Fields;
}

// Airtable allows 5 requests a second per base, so requests leave at most this often
const MIN_GAP_MS = 220;
// After a 429, Airtable asks clients to wait 30 seconds before trying again
const RATE_LIMIT_WAIT_MS = 30_000;
const MAX_ATTEMPTS = 4;
// Give up on a single request that never answers, so it can't hold the caller open forever
const TIMEOUT_MS = 10_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface AirtableOptions {
  /** How many times to try a retryable request (a 429 or a server error). */
  maxAttempts?: number;
  /**
   * How long to wait after a 429 before retrying. `0` makes a 429 fail at once instead of
   * blocking for 30 seconds: right for a public request that would rather serve a cached answer
   * than hold the base's rate limit for Hack Club's other tools.
   */
  rateLimitWaitMs?: number;
}

export function createAirtable(token: string, baseId: string, options: AirtableOptions = {}) {
  const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS;
  const rateLimitWaitMs = options.rateLimitWaitMs ?? RATE_LIMIT_WAIT_MS;
  let nextSlot = 0;

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      // Reserve the next free slot before waiting, so concurrent calls queue up in order
      const wait = Math.max(0, nextSlot - Date.now());
      nextSlot = Date.now() + wait + MIN_GAP_MS;
      await sleep(wait);

      const response = await fetch(`https://api.airtable.com/v0/${baseId}/${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return response.json() as Promise<T>;

      const retryable = (response.status === 429 && rateLimitWaitMs > 0) || response.status >= 500;
      if (!retryable || attempt === maxAttempts) {
        // Airtable's error bodies name the problem (a missing field, a bad option) without echoing record data
        throw new Error(`Airtable ${init.method ?? "GET"} ${path.split("?")[0]} failed (${response.status}): ${await response.text()}`);
      }
      await sleep(response.status === 429 ? rateLimitWaitMs : 500 * 2 ** attempt);
    }
  }

  const tablePath = (table: string) => encodeURIComponent(table);

  return {
    /**
     * Every record in a table, following Airtable's pages of 100. `fields` limits the response
     * to those fields, so a public feature can read a table holding personal details without
     * ever receiving them. `filter` is an Airtable formula; only records it's true for come back
     */
    async list<Fields>(
      table: string,
      { fields, filter }: { fields?: string[]; filter?: string } = {},
    ): Promise<AirtableRecord<Fields>[]> {
      const records: AirtableRecord<Fields>[] = [];
      let offset: string | undefined;
      do {
        const query = new URLSearchParams({ pageSize: "100" });
        for (const field of fields ?? []) query.append("fields[]", field);
        if (filter) query.set("filterByFormula", filter);
        if (offset) query.set("offset", offset);
        const page = await request<{ records: AirtableRecord<Fields>[]; offset?: string }>(`${tablePath(table)}?${query}`);
        records.push(...page.records);
        offset = page.offset;
      } while (offset);
      return records;
    },
  };
}

export type Airtable = ReturnType<typeof createAirtable>;
