// Video export sizes and estimates, without the encoder (video.js), so the
// dialog can show them before loading it.

export const VIDEO_SIZES = { 720: [1280, 720], 1080: [1920, 1080] };
// Camera framings for the video, as a share of the viewer's close zoom ('map':
// the whole map; 'viewer': as the viewer is framed).
export const VIDEO_ZOOMS = { close: 1, medium: 0.55, far: 0.32 };
export const AUDIO_BITRATE = 128_000;

/** [width, height] of the video: landscape, or portrait (9:16) for phones and social media. */
export function videoSize(height = 720, vertical = false) {
  const [w, h] = VIDEO_SIZES[height] ?? VIDEO_SIZES[720];
  return vertical ? [h, w] : [w, h];
}
export const BITS_PER_PIXEL = 4; // per second: ~3.7 Mbps at 720p, ~8.3 Mbps at 1080p

/** Length of the video, in ms. */
export function videoLengthMs({ from, to, speed }) {
  return Math.max(0, to - from) / speed;
}

/** Rough size in bytes, for the dialog. */
export function estimateBytes({ from, to, speed, height, music = false }) {
  const [w, h] = VIDEO_SIZES[height] ?? VIDEO_SIZES[720];
  const seconds = videoLengthMs({ from, to, speed }) / 1000;
  return seconds * ((w * h * BITS_PER_PIXEL) / 8 + (music ? AUDIO_BITRATE / 8 : 0));
}

// GIFs: smaller and choppier than a video, or they weigh far too much.
export const GIF_SIZES = { 360: [640, 360], 480: [854, 480] };
export const GIF_FPS = 10;
// Longest GIF (ms of the GIF itself): past that a video is the thing (10 s
// at 360p already weigh about 8 MB).
export const GIF_MAX_MS = 30_000;
// Bytes per pixel and frame, about: a few hundredths with the camera still,
// 0.36 following the action over woods and grass (measured in Chrome).
const GIF_BYTES_PER_PIXEL = 0.4;

/** [width, height] of the GIF. */
export function gifSize(height = 360, vertical = false) {
  const [w, h] = GIF_SIZES[height] ?? GIF_SIZES[360];
  return vertical ? [h, w] : [w, h];
}

/** Rough size of a GIF in bytes, for the dialog. */
export function estimateGifBytes({ from, to, speed, height }) {
  const [w, h] = GIF_SIZES[height] ?? GIF_SIZES[360];
  return (videoLengthMs({ from, to, speed }) / 1000) * GIF_FPS * w * h * GIF_BYTES_PER_PIXEL;
}
