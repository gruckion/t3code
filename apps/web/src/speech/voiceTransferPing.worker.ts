// Chromium slows a hidden page's repeating timers to one a minute, which would drop the receiver
// while its window is covered. Worker timers keep their pace.
setInterval(() => postMessage(null), 10_000);
