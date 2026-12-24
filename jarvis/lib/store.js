/* 家ごとの記録を、非公開の Vercel Blob に1ファイルずつ保存する */
import { get, put, BlobPreconditionFailedError } from "@vercel/blob";

export function blobStore() {
  const path = id => `houses/${id}.json`;
  return {
    async read(id) {
      const r = await get(path(id), { access: "private", useCache: false });
      if (!r || r.statusCode !== 200) return { data: null, tag: null };
      return { data: JSON.parse(await new Response(r.stream).text()), tag: r.blob.etag };
    },
    /* ほかの端末が先に書いていたら false。呼ぶ側が読み直してやり直す */
    async write(id, data, tag) {
      try {
        await put(path(id), JSON.stringify(data), {
          access: "private", contentType: "application/json", addRandomSuffix: false,
          ...(tag ? { allowOverwrite: true, ifMatch: tag } : {})
        });
        return true;
      } catch (e) {
        if (e instanceof BlobPreconditionFailedError) return false;
        if (!tag && /already exists/i.test(e?.message || "")) return false;
        throw e;
      }
    }
  };
}
