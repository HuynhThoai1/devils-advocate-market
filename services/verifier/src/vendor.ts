import { HttpError } from "./http-error.js";

/**
 * Allowlist host tai artifact/harness: chi tai tu host cua VENDOR_URL.
 * So sanh theo `URL.host` (co ca cong), khong phan biet hoa thuong. `localhost` va `127.0.0.1` la hai host khac nhau.
 * Chua cau hinh VENDOR_URL thi khong URL nao duoc phep (van dung duoc file mau theo hash khi request khong kem URL).
 */
export function allowedHostsFrom(vendorUrl: string | undefined): string[] {
  if (!vendorUrl) return [];
  try {
    return [new URL(vendorUrl).host.toLowerCase()];
  } catch {
    return [];
  }
}

/** Nem HttpError(400) neu URL sai dinh dang, khong phai http(s), hoac host ngoai allowlist. */
export function assertAllowedUrl(url: string, allowedHosts: string[]): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new HttpError(400, "URL khong hop le");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new HttpError(400, "chi chap nhan URL http hoac https");
  }
  if (parsed.username || parsed.password) throw new HttpError(400, "URL khong duoc kem thong tin dang nhap");
  if (!allowedHosts.includes(parsed.host.toLowerCase())) {
    throw new HttpError(400, `host ${parsed.host} khong nam trong allowlist (VENDOR_URL)`);
  }
  return parsed;
}

/** Tai byte noi dung file tu host cho phep. Khong theo chuyen huong (redirect) de khong vuot allowlist. */
export async function fetchVendorBytes(url: string, allowedHosts: string[]): Promise<Uint8Array> {
  assertAllowedUrl(url, allowedHosts);
  let res: Response;
  try {
    res = await fetch(url, { redirect: "error" });
  } catch (err) {
    throw new HttpError(400, `khong tai duoc ${url}: ${(err as Error).message}`);
  }
  if (!res.ok) throw new HttpError(400, `khong tai duoc ${url}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Hang doi tuan tu: cac giao dich gui tu cung mot vi phai di lan luot de khong trung nonce. */
export function createSerialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };
}
