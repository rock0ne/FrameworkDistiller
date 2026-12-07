// The Android WebView has no DNS API. server.ts checks for promises.lookup and, without it,
// falls back to the name and IP-literal checks in src/lib/safeFetch.ts.
const dnsShim = { promises: {} as { lookup?: undefined } };
export default dnsShim;
