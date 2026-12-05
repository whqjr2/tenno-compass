import { fetchJson } from "./static-data";
import { parseVault, type VaultStatus } from "./vault";

const URL = "https://wiki.warframe.com/w/Prime_Vault";
const TTL = 6 * 60 * 60 * 1000;

let cache: { at: number; map: Map<string, VaultStatus> } | null = null;
let inflight: Promise<Map<string, VaultStatus>> | null = null;

/** 위키 Prime Vault 표에서 금고 목록을 가져온다. 6시간 보관. 실패하면 오래된 값을 쓰고, 그것도 없으면 오류를 던진다. */
export async function getVault(): Promise<Map<string, VaultStatus>> {
  if (cache && Date.now() - cache.at < TTL) return cache.map;
  inflight ??= (async () => {
    const html = (await fetchJson(URL, { text: true })) as string;
    const map = parseVault(html);
    if (map.size < 20) throw new Error("위키의 금고 목록을 읽지 못했습니다. (문서 형식이 바뀌었을 수 있습니다)");
    cache = { at: Date.now(), map };
    return map;
  })().finally(() => {
    inflight = null;
  });
  try {
    return await inflight;
  } catch (e) {
    if (cache) return cache.map;
    throw e;
  }
}
