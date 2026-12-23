// Safe changes to a JSON file in the private bucket.
// Read, change, write: but only write if nobody else wrote in between. If somebody did, start again
// from the new version. Without this, two people saving at the same moment could undo each other's
// change, for example bring back someone the coach has just taken off the invite list.

const json = { httpMetadata: { contentType: "application/json" } };
const TRIES = 8;

// read(object or null) -> the current value. change(value) -> { save, result }: "save" is what to store
// (leave it out to store nothing) and "result" is what changeFile returns. change may run more than once.
export async function changeFile(env, key, read, change) {
  for (let i = 0; i < TRIES; i++) {
    const obj = await env.PHOTOS.get(key);
    const { save, result } = await change(await read(obj));
    if (save === undefined) return result;
    // put() answers null when the file is no longer the version we read.
    if (await env.PHOTOS.put(key, JSON.stringify(save), obj ? { ...json, onlyIf: { etagMatches: obj.etag } } : json)) return result;
  }
  throw new Error(`${key} kept changing`);
}
