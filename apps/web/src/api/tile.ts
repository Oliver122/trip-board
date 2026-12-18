/**
 * Step 61 (R-61-02): the request for one map tile. A tile comes from the tile
 * host, not from our API, and only has to reach the browser's HTTP cache, so
 * it takes none of `http.ts`'s base path, timeout or error mapping.
 */
export const fetchTile: typeof fetch = (input, init) => fetch(input, init)
