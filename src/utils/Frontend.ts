import { JSONParser } from './JSONParser.js';
import { setRequestData } from './RequestData.js';

/**
 * Parse server-rendered request payload from the page and prime the
 * frontend's RequestData store. Returns a Promise so call sites can chain
 * subsequent async setup (route preloading, hydration) reliably.
 *
 * The server writes this payload with JSONWriter; parse with JSONParser so
 * markers such as `{__dt}` revive to Date (and Shape refs stay consistent
 * with Server.call responses).
 */
export async function initFrontend(): Promise<void> {
  //parse incoming data from the server-rendered page
  const requestJson = document.getElementById('request-json')?.innerText;
  if (requestJson) {
    try {
      const parsed = JSONParser.parse(requestJson);
      setRequestData(parsed);
    } catch (e) {
      console.error('Error parsing request-json:', e);
    }
  }
}
