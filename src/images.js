// Photos: check an upload is a real JPEG and take out everything hidden in it.
// A phone writes the place a photo was taken (GPS), the time and the camera into the file. The page
// already drops that by redrawing the photo, and always sends JPEG. This makes sure of it on the server.

// Returns the JPEG without its hidden notes (Exif and GPS, XMP, IPTC, comments, and anything after
// the picture's end), or null if it isn't a whole JPEG. The picture itself is not touched.
export function cleanJpeg(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const parts = [b.subarray(0, 2)];
  let i = 2, picture = false;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; } // padding
    if (m === 0xd9) return picture ? join([...parts, b.subarray(i, i + 2)]) : null; // the end; drop what follows
    const len = (b[i + 2] << 8) | b[i + 3];
    let end = i + 2 + len;
    if (!(len >= 2) || end > b.length) return null;
    if (m === 0xda) {
      // Picture data runs until the next marker (ff 00 and ff d0 to ff d7 belong to the data).
      picture = true;
      while (end + 1 < b.length && !(b[end] === 0xff && b[end + 1] !== 0 && !(b[end + 1] >= 0xd0 && b[end + 1] <= 0xd7))) end++;
    }
    // Keep only what is needed to show the picture: of the "application" blocks that is JFIF (e0),
    // the colour profile (e2, when it is one) and Adobe's colour note (ee).
    const app = m >= 0xe0 && m <= 0xef;
    const profile = m === 0xe2 && String.fromCharCode(...b.subarray(i + 4, i + 15)) === "ICC_PROFILE";
    if (m !== 0xfe && (!app || m === 0xe0 || m === 0xee || profile)) parts.push(b.subarray(i, end));
    i = end;
  }
  return null;
}

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
