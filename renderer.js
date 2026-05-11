// renderer.js - MomoStudio Pro (GPU-optimized)

const video      = document.getElementById('video');
const canvas     = document.getElementById('canvas');
const ctx        = canvas.getContext('2d', { willReadFrequently: false, alpha: false });
const placeholder = document.getElementById('placeholder');
const cameraSelect = document.getElementById('cameraSelect');
const qualitySelect = document.getElementById('qualitySelect');
const fpsSelect  = document.getElementById('fpsSelect');
const startBtn   = document.getElementById('startBtn');
const stopBtn    = document.getElementById('stopBtn');
const resetBtn   = document.getElementById('resetBtn');
const fpsBadge   = document.getElementById('fpsBadge');
const statusBadge = document.getElementById('statusBadge');
const statusDot  = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const sbDot      = document.getElementById('sbDot');
const sbDevice   = document.getElementById('sbDevice');
const sbRes      = document.getElementById('sbRes');
const sbFps      = document.getElementById('sbFps');
const bgBlurToggle = document.getElementById('bgBlurToggle');

// ── Disable smoothing only once ──
ctx.imageSmoothingEnabled = false;

const filters = {
  bgBlur:     document.getElementById('bgBlur'),
  feather:    document.getElementById('feather'),
  brightness: document.getElementById('brightness'),
  contrast:   document.getElementById('contrast'),
  saturate:   document.getElementById('saturate'),
};
const vals = {
  bgBlur:     document.getElementById('bgBlurVal'),
  feather:    document.getElementById('featherVal'),
  brightness: document.getElementById('brightnessVal'),
  contrast:   document.getElementById('contrastVal'),
  saturate:   document.getElementById('saturateVal'),
};

// ── State ──
let currentStream   = null;
let selfieSegmentation = null;
let isRunning       = false;
let isProcessing    = false;
let animationFrameId = null;
let targetFps       = 30;
let frameInterval   = 1000 / 30;
let lastFrameTime   = 0;
let fpsCount        = 0;
let lastFpsUpdate   = performance.now();

// ── Offscreen canvases (created once, resized as needed) ──
const maskCanvas   = new OffscreenCanvas(1, 1);
const maskCtx      = maskCanvas.getContext('2d');
const personCanvas = new OffscreenCanvas(1, 1);
const personCtx    = personCanvas.getContext('2d');
const bgCanvas     = new OffscreenCanvas(1, 1);
const bgCtx        = bgCanvas.getContext('2d');

// ── Cached filter string ──
let cachedCssFilter = '';
let cachedBrightness = '100', cachedContrast = '100', cachedSaturate = '100';

function getCssFilter() {
  const b = filters.brightness.value;
  const c = filters.contrast.value;
  const s = filters.saturate.value;
  if (b === cachedBrightness && c === cachedContrast && s === cachedSaturate) return cachedCssFilter;
  cachedBrightness = b; cachedContrast = c; cachedSaturate = s;
  cachedCssFilter = (b === '100' && c === '100' && s === '100')
    ? '' : `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;
  return cachedCssFilter;
}

// ── Resize offscreen canvases only when dimensions change ──
let lastW = 0, lastH = 0;
function resizeOffscreen(w, h) {
  if (w === lastW && h === lastH) return;
  lastW = w; lastH = h;
  maskCanvas.width   = personCanvas.width   = bgCanvas.width   = w;
  maskCanvas.height  = personCanvas.height  = bgCanvas.height  = h;
}

// ── Segmentation callback ──
function onSegmentationResults(results) {
  if (!isRunning) return;

  const w = canvas.width;
  const h = canvas.height;
  resizeOffscreen(w, h);

  const cssFilter  = getCssFilter();
  const useBgBlur  = bgBlurToggle.checked;

  // Fast path: no effects
  if (!useBgBlur && !cssFilter) {
    if (window._flipEnabled) { ctx.save(); ctx.scale(-1,1); ctx.drawImage(results.image, -w, 0, w, h); ctx.restore(); }
    else ctx.drawImage(results.image, 0, 0, w, h);
    updateFps();
    return;
  }

  // CSS filters only (no segmentation needed)
  if (!useBgBlur) {
    ctx.filter = cssFilter;
    if (window._flipEnabled) { ctx.save(); ctx.scale(-1,1); ctx.drawImage(results.image, -w, 0, w, h); ctx.restore(); }
    else ctx.drawImage(results.image, 0, 0, w, h);
    ctx.filter = 'none';
    updateFps();
    return;
  }

  // Full pipeline: segmentation + blur
  const featherPx = parseInt(filters.feather.value);
  const blurPx    = parseInt(filters.bgBlur.value);

  // 1. Mask with feathering
  maskCtx.clearRect(0, 0, w, h);
  if (featherPx > 0) {
    maskCtx.filter = `blur(${featherPx}px)`;
  } else {
    maskCtx.filter = 'none';
  }
  maskCtx.drawImage(results.segmentationMask, 0, 0, w, h);
  maskCtx.filter = 'none';

  // 2. Person layer
  personCtx.clearRect(0, 0, w, h);
  personCtx.drawImage(results.image, 0, 0, w, h);
  personCtx.globalCompositeOperation = 'destination-in';
  personCtx.drawImage(maskCanvas, 0, 0, w, h);
  personCtx.globalCompositeOperation = 'source-over';

  // 3. Blurred background
  bgCtx.filter = blurPx > 0 ? `blur(${blurPx}px)` : 'none';
  bgCtx.drawImage(results.image, 0, 0, w, h);
  bgCtx.filter = 'none';

  // 4. Composite onto main canvas
  if (cssFilter) ctx.filter = cssFilter;
  ctx.drawImage(bgCanvas, 0, 0, w, h);
  ctx.drawImage(personCanvas, 0, 0, w, h);
  if (cssFilter) ctx.filter = 'none';

  updateFps();
}

function updateFps() {
  fpsCount++;
  const now = performance.now();
  const elapsed = now - lastFpsUpdate;
  if (elapsed >= 1000) {
    const fps = Math.round(fpsCount * 1000 / elapsed);
    fpsBadge.textContent = `FPS ${fps}`;
    sbFps.textContent = `FPS ${fps}`;
    fpsCount = 0;
    lastFpsUpdate = now;
  }
}

// ── Animation loop: throttled by frameInterval ──
function processFrame(timestamp) {
  if (!isRunning) return;
  animationFrameId = requestAnimationFrame(processFrame);

  if (timestamp - lastFrameTime < frameInterval) return;
  if (isProcessing) return;
  if (video.readyState < 2) return;

  lastFrameTime = timestamp;
  isProcessing = true;

  selfieSegmentation.send({ image: video })
    .catch(console.error)
    .finally(() => { isProcessing = false; });
}

// ── Init segmentation (lazy) ──
function initSegmentation() {
  selfieSegmentation = new SelfieSegmentation({
    locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/${f}`,
  });
  // modelSelection: 0 = fast landscape, 1 = general (more accurate but heavier)
  selfieSegmentation.setOptions({ modelSelection: 0, selfieMode: true });
  selfieSegmentation.onResults(onSegmentationResults);
}

// ── Load cameras ──
async function loadCameras() {
  try {
    const temp = await navigator.mediaDevices.getUserMedia({ video: true });
    temp.getTracks().forEach(t => t.stop());
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter(d => d.kind === 'videoinput');
    cameraSelect.innerHTML = '';
    cameras.forEach((cam, i) => {
      const opt = document.createElement('option');
      opt.value = cam.deviceId;
      opt.textContent = cam.label || `كاميرا ${i + 1}`;
      cameraSelect.appendChild(opt);
    });
    sbDevice.textContent = cameras[0]?.label || 'كاميرا';
    sbDot.style.background = 'var(--green)';
  } catch (err) {
    statusText.textContent = 'فشل الوصول: ' + err.message;
  }
}

// ── Start ──
startBtn.addEventListener('click', async () => {
  try {
    if (currentStream) currentStream.getTracks().forEach(t => t.stop());

    statusText.textContent = 'جاري التشغيل...';
    statusDot.className = 'status-dot';

    const deviceId = cameraSelect.value;
    const [w, h]   = qualitySelect.value.split('x').map(Number);
    targetFps      = parseInt(fpsSelect.value);
    frameInterval  = 1000 / targetFps;

    currentStream = await navigator.mediaDevices.getUserMedia({
      video: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        width:     { ideal: w, max: w },
        height:    { ideal: h, max: h },
        frameRate: { ideal: targetFps, max: targetFps },
      },
    });

    video.srcObject = currentStream;
    await new Promise(resolve => { video.onloadedmetadata = resolve; });

    canvas.width  = video.videoWidth;
    canvas.height = video.videoHeight;

    placeholder.style.display = 'none';
    fpsBadge.style.display    = 'block';

    if (!selfieSegmentation) initSegmentation();

    isRunning    = true;
    isProcessing = false;
    lastFrameTime = 0;
    window._cameraRunning = true;
    requestAnimationFrame(processFrame);

    statusText.textContent     = `${video.videoWidth}×${video.videoHeight}`;
    statusDot.classList.add('live');
    sbDevice.textContent       = cameraSelect.options[cameraSelect.selectedIndex]?.text || 'كاميرا';
    sbRes.textContent          = `${video.videoWidth}×${video.videoHeight}`;
    sbFps.textContent          = `${targetFps} FPS`;
    sbDot.style.background     = 'var(--green)';

  } catch (err) {
    statusText.textContent = 'خطأ: ' + err.message;
  }
});

// ── Stop ──
stopBtn.addEventListener('click', () => {
  isRunning = false;
  window._cameraRunning = false;
  if (animationFrameId) { cancelAnimationFrame(animationFrameId); animationFrameId = null; }
  if (currentStream)    { currentStream.getTracks().forEach(t => t.stop()); currentStream = null; }
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  placeholder.style.display  = 'block';
  fpsBadge.style.display     = 'none';
  statusText.textContent     = 'استعداد';
  statusDot.className        = 'status-dot';
  sbRes.textContent          = '—';
  sbFps.textContent          = '—';
});

// ── Labels ──
function updateLabels() {
  vals.bgBlur.textContent     = filters.bgBlur.value     + 'px';
  vals.feather.textContent    = filters.feather.value    + 'px';
  vals.brightness.textContent = filters.brightness.value + '%';
  vals.contrast.textContent   = filters.contrast.value   + '%';
  vals.saturate.textContent   = filters.saturate.value   + '%';
}
Object.values(filters).forEach(el => el.addEventListener('input', updateLabels));

// ── Reset ──
resetBtn.addEventListener('click', () => {
  filters.bgBlur.value     = 15;
  filters.feather.value    = 3;
  filters.brightness.value = 100;
  filters.contrast.value   = 100;
  filters.saturate.value   = 100;
  bgBlurToggle.checked     = false;
  updateLabels();
});

// ── Init ──
updateLabels();
loadCameras();
