/**
 * IrisFiles - UI controller
 * Handles drag-drop, file queue, progress bars, quality slider, batch operations.
 */

import {
  detectFormat, needsHeicDecoder, convertWithCanvas, convertHeic,
  outputFilename, downloadBlob, downloadAsZip, formatSize,
  validateFile, MAX_BATCH_SIZE, snapTo
} from './converter.js';
import { animatedImageKind } from './animation.js';
import { loadPendingFiles } from './smart-drop.js';
import { checkWorkload } from './device-tier.js';
import { showPersistentNotice } from './notice-ui.js';
import { proIsLive } from './pro-config.js';

// Populated by each page's inline script
let PAGE_CONFIG = {
  sourceFormats: [],     // accepted source mimes, e.g. ['image/heic']
  targetMime: '',        // e.g. 'image/jpeg'
  targetExt: '',         // e.g. 'jpg'
  mode: 'convert',       // 'convert' or 'compress'
};

const CONCURRENCY = 2;
const fileQueue = [];
let activeCount = 0;

// DOM elements (set in init)
let dropZone, fileInput, fileList, downloadAllBtn, clearAllBtn, qualitySlider, qualityValue;

export function configure(config) {
  Object.assign(PAGE_CONFIG, config);
}

export function init() {
  // Auto-configure from data attributes on #converter-config element
  const configEl = document.getElementById('converter-config');
  if (configEl) {
    const src = configEl.dataset.sourceFormats;
    configure({
      sourceFormats: src ? src.split(',') : [],
      targetMime: configEl.dataset.targetMime || '',
      targetExt: configEl.dataset.targetExt || '',
      mode: configEl.dataset.mode || 'convert',
    });
  }

  dropZone = document.getElementById('drop-zone');
  fileInput = document.getElementById('file-input');
  fileList = document.getElementById('file-list');
  downloadAllBtn = document.getElementById('download-all');
  clearAllBtn = document.getElementById('clear-all');
  qualitySlider = document.getElementById('quality-slider');
  qualityValue = document.getElementById('quality-value');

  if (!dropZone || !fileInput) return;

  // Drop zone events
  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    handleFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', () => {
    handleFiles(fileInput.files);
    fileInput.value = '';
  });

  // Quality slider with localStorage persistence + snap points
  const qualitySnaps = [10, 25, 50, 75, 80, 90, 100];
  const qualityNote = document.getElementById('quality-note');
  if (qualitySlider && qualityValue) {
    const saved = parseInt(localStorage.getItem('cf-quality'), 10);
    if (saved >= 10 && saved <= 100) {
      qualitySlider.value = saved;
      qualityValue.textContent = saved + '%';
      if (qualityNote) qualityNote.textContent = saved >= 100
        ? 'Full quality. Converting between formats may still affect encoding.' : '';
    }
    qualitySlider.addEventListener('input', () => {
      const v = snapTo(parseInt(qualitySlider.value, 10), qualitySnaps, 90);
      qualitySlider.value = v;
      qualityValue.textContent = v + '%';
      localStorage.setItem('cf-quality', v);
      if (qualityNote) qualityNote.textContent = v >= 100
        ? 'Full quality. Converting between formats may still affect encoding.' : '';
      for (const entry of fileQueue) {
        if (entry.status === 'done') {
          entry.outputBlob = null;
          entry.progress = 0;
          entry.status = 'queued';
          const div = document.getElementById(`file-${entry.id}`);
          const actions = div?.querySelector('.file-item__actions');
          if (actions) actions.innerHTML = '<span class="file-item__status">Queued</span>';
        } else if (entry.status === 'processing') {
          // The current pass already captured the old quality. Let it finish,
          // discard that result, then immediately rerun with the latest value.
          entry.reprocessAfterCurrent = true;
        }
      }
      processQueue();
    });
  }

  // Batch actions
  if (downloadAllBtn) {
    downloadAllBtn.addEventListener('click', handleDownloadAll);
  }
  if (clearAllBtn) {
    clearAllBtn.addEventListener('click', handleClearAll);
  }

  // FAQ accordion
  document.querySelectorAll('.faq-question').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = btn.parentElement;
      const answer = item.querySelector('.faq-answer');
      const isOpen = item.classList.contains('open');
      // Close all
      document.querySelectorAll('.faq-item.open').forEach(el => {
        el.classList.remove('open');
        const a = el.querySelector('.faq-answer');
        if (a) a.style.maxHeight = null;
      });
      if (!isOpen && answer) {
        item.classList.add('open');
        if (answer.scrollHeight) answer.style.maxHeight = answer.scrollHeight + 'px';
      }
    });
  });

  // Auto-load files passed from landing page smart drop
  loadPendingFiles().then(files => {
    if (files && files.length > 0) handleFiles(files);
  }).catch(() => {});

  // Paid tier, off unless pro-config.js is switched on: folder mode. It runs
  // each file through convertOne(), the same path a dropped file takes.
  if (proIsLive()) {
    import('./folder-mode.js').then(({ initFolderMode }) => initFolderMode({
      acceptList: (fileInput.getAttribute('accept') || '').split(','),
      targetExt: PAGE_CONFIG.targetExt,
      convertOne: async (file) => {
        validateFile(file);
        const { blob, format } = await convertOne(file, getQuality());
        return PAGE_CONFIG.mode === 'compress' ? { data: blob, ext: format.ext } : blob;
      },
    })).catch(() => {});
  }
}

function handleFiles(files) {
  const remaining = MAX_BATCH_SIZE - fileQueue.length;
  if (remaining <= 0) {
    showNotice(`Batch limit reached (${MAX_BATCH_SIZE} files). Clear some files first.`);
    return;
  }
  const toAdd = Array.from(files).slice(0, remaining);
  if (toAdd.length < files.length) {
    showNotice(`Only added ${toAdd.length} of ${files.length} files (batch limit: ${MAX_BATCH_SIZE}).`);
  }
  const largest = toAdd.reduce((mx, f) => Math.max(mx, f.size), 0);
  const warn = checkWorkload({
    fileSizeMb: largest / 1e6,
    batchSize: toAdd.length,
    isVideo: PAGE_CONFIG.targetMime?.startsWith('video/'),
  });
  if (warn) showNotice(warn);

  for (const file of toAdd) {
    addFile(file);
  }
}

async function addFile(file) {
  const entry = {
    id: crypto.randomUUID(),
    file,
    status: 'queued',
    progress: 0,
    outputBlob: null,
    outputName: null,
    detectedFormat: null,
    durationMs: null,
    savings: null,
    reprocessAfterCurrent: false,
  };

  // Pre-validate file size
  try {
    validateFile(file);
  } catch (err) {
    entry.status = 'error';
    entry.errorMsg = err.message;
    fileQueue.push(entry);
    renderFileItem(entry);
    updateFileItem(entry);
    updateBatchActions();
    return;
  }

  fileQueue.push(entry);
  renderFileItem(entry);
  processQueue();
}

function getQuality() {
  return qualitySlider ? parseInt(qualitySlider.value) / 100 : 1.0;
}

async function processQueue() {
  while (activeCount < CONCURRENCY) {
    const next = fileQueue.find(f => f.status === 'queued');
    if (!next) break;
    activeCount++;
    next.status = 'processing';
    const t0 = performance.now();
    try {
      updateFileItem(next);
      await processFile(next);
      next.durationMs = Math.round(performance.now() - t0);
      if (next.reprocessAfterCurrent) {
        next.reprocessAfterCurrent = false;
        next.outputBlob = null;
        next.progress = 0;
        next.savings = null;
        next.statusText = null;
        next.status = 'queued';
      } else {
        next.status = 'done';
        next.progress = 100;
        if (next.outputBlob) {
          const saved = 1 - (next.outputBlob.size / next.file.size);
          next.savings = Math.round(saved * 100);
        }
      }
    } catch (err) {
      next.status = 'error';
      next.errorMsg = err.message;
      console.error('Conversion error:', err);
    } finally {
      activeCount--;
      updateFileItem(next);
      updateBatchActions();
    }
  }
  // Continue processing if more in queue (use setTimeout to avoid stack growth)
  if (fileQueue.some(f => f.status === 'queued')) {
    setTimeout(processQueue, 0);
  }
}

const FORMAT_NAMES = {
  'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WebP', 'image/gif': 'GIF',
  'image/bmp': 'BMP', 'image/avif': 'AVIF', 'image/heic': 'HEIC', 'image/heif': 'HEIC',
  'image/tiff': 'TIFF', 'image/x-icon': 'ICO', 'image/svg+xml': 'SVG',
};

function formatName(mime) {
  return FORMAT_NAMES[mime] || String(mime).replace(/^[a-z]+\//, '').toUpperCase();
}

/**
 * A visitor who drops the wrong file should read what it is and where to go,
 * not a pair of mime types. The "links above" are the current-file panel that
 * file-focus.js renders over the drop zone for any recognised file.
 */
export function wrongFormatMessage(gotMime, acceptedMimes) {
  const accepted = [...new Set(acceptedMimes.map(formatName))].join(' or ');
  return `This is a ${formatName(gotMime)} file, and this page converts ${accepted}. Use the links above to convert it.`;
}

/**
 * Convert one file with this page's settings. The page queue and folder mode
 * both go through here, so a folder converts exactly as a dropped file does.
 * @returns {Promise<{blob: Blob, name: string, format: {mime: string, ext: string}}>}
 */
export async function convertOne(file, quality, { onFormat, onStatus, onProgress } = {}) {
  const fmt = await detectFormat(file);
  onFormat?.(fmt);

  if (!fmt) {
    throw new Error('Unrecognized image format');
  }

  // For compress mode, keep the same format
  const targetMime = PAGE_CONFIG.mode === 'compress' ? fmt.mime : PAGE_CONFIG.targetMime;
  const targetExt = PAGE_CONFIG.mode === 'compress' ? fmt.ext : PAGE_CONFIG.targetExt;

  // Canvas keeps only the first frame, so re-encoding an animated source would come
  // out as a still with no warning. Same refusal as Resize Image.
  if (PAGE_CONFIG.mode === 'compress') {
    const animated = await animatedImageKind(file);
    if (animated) {
      throw new Error(`Animated ${animated} cannot be compressed without discarding frames. Use a single-frame image instead.`);
    }
  }

  // Validate source format (skip in compress mode)
  if (PAGE_CONFIG.mode !== 'compress' && PAGE_CONFIG.sourceFormats.length > 0) {
    if (!PAGE_CONFIG.sourceFormats.includes(fmt.mime)) {
      throw new Error(wrongFormatMessage(fmt.mime, PAGE_CONFIG.sourceFormats));
    }
  }

  const name = outputFilename(file.name, targetExt);
  let blob;
  if (needsHeicDecoder(fmt.mime)) {
    onStatus?.('Loading HEIC engine...');
    blob = await convertHeic(file, targetMime, quality, (pct) => {
      onStatus?.(null);
      onProgress?.(pct);
    });
  } else {
    onProgress?.(30);
    blob = await convertWithCanvas(file, targetMime, quality);
    onProgress?.(100);
  }
  return { blob, name, format: fmt };
}

async function processFile(entry) {
  const { blob, name } = await convertOne(entry.file, getQuality(), {
    onFormat: (fmt) => { entry.detectedFormat = fmt; },
    onStatus: (text) => { entry.statusText = text; updateFileItem(entry); },
    onProgress: (pct) => { entry.progress = pct; updateFileItem(entry); },
  });
  entry.outputName = name;
  entry.outputBlob = blob;
}

function renderFileItem(entry) {
  const div = document.createElement('div');
  div.className = 'file-item';
  div.id = `file-${entry.id}`;
  const isImage = entry.file.type && entry.file.type.startsWith('image/');
  div.innerHTML = `
    ${isImage ? '<div class="file-item__thumb"></div>' : ''}
    <div class="file-item__info">
      <div class="file-item__name">${escapeHtml(entry.file.name)}</div>
      <div class="file-item__meta">${formatSize(entry.file.size)}</div>
    </div>
    <div class="file-item__progress">
      <div class="file-item__progress-bar" style="width: 0%"></div>
    </div>
    <div class="file-item__actions">
      <span class="file-item__status">Queued</span>
    </div>
  `;
  if (isImage) {
    const thumb = div.querySelector('.file-item__thumb');
    const url = URL.createObjectURL(entry.file);
    const img = document.createElement('img');
    img.src = url;
    img.onload = () => URL.revokeObjectURL(url);
    img.onerror = () => URL.revokeObjectURL(url);
    thumb.appendChild(img);
  }
  fileList.appendChild(div);
  updateBatchActions();
}

function updateFileItem(entry) {
  const div = document.getElementById(`file-${entry.id}`);
  if (!div) return;

  const bar = div.querySelector('.file-item__progress-bar');
  const status = div.querySelector('.file-item__status');
  const actions = div.querySelector('.file-item__actions');
  const meta = div.querySelector('.file-item__meta');

  div.className = 'file-item' + (entry.status === 'done' ? ' done' : '');
  bar.style.width = entry.progress + '%';
  bar.className = 'file-item__progress-bar'
    + (entry.status === 'done' ? ' done' : '')
    + (entry.status === 'error' ? ' error' : '');

  if (entry.status === 'queued') {
    status.textContent = 'Queued';
    status.className = 'file-item__status';
  } else if (entry.status === 'processing') {
    status.textContent = entry.statusText || 'Converting...';
    status.className = 'file-item__status';
  } else if (entry.status === 'done') {
    // Build rich meta line: size change, savings %, duration
    let metaParts = [formatSize(entry.file.size)];
    if (entry.outputBlob) {
      metaParts.push('\u2192 ' + formatSize(entry.outputBlob.size));
      if (entry.savings > 0) {
        metaParts.push(`(${entry.savings}% smaller)`);
      } else if (entry.savings < 0) {
        metaParts.push(`(${Math.abs(entry.savings)}% larger)`);
      } else if (entry.savings === 0) {
        metaParts.push('(same size)');
      }
    }
    if (entry.durationMs !== null) {
      const dur = entry.durationMs < 1000
        ? entry.durationMs + 'ms'
        : (entry.durationMs / 1000).toFixed(1) + 's';
      metaParts.push('\u00b7 ' + dur);
    }
    meta.textContent = metaParts.join(' ');
    const isImage = entry.file.type && entry.file.type.startsWith('image/');
    actions.innerHTML = `
      <button class="btn btn--success btn-download" style="padding:0.4rem 0.8rem;font-size:0.8rem">Download</button>
      ${isImage ? '<button class="btn btn--secondary btn-details" style="padding:0.4rem 0.8rem;font-size:0.8rem">Details</button>' : ''}
      <button class="btn btn--danger btn-remove">Remove</button>
    `;
    const downloadBtn = actions.querySelector('.btn-download');
    downloadBtn.setAttribute('aria-label', `Download ${entry.outputName}`);
    downloadBtn.addEventListener('click', () => {
      downloadBlob(entry.outputBlob, entry.outputName);
    });
    const detailsBtn = actions.querySelector('.btn-details');
    if (detailsBtn) {
      detailsBtn.setAttribute('aria-label', `Show details for ${entry.file.name}`);
      detailsBtn.addEventListener('click', () => toggleMetaPanel(entry, div, detailsBtn));
    }
    const removeBtn = actions.querySelector('.btn-remove');
    removeBtn.setAttribute('aria-label', `Remove ${entry.file.name}`);
    removeBtn.addEventListener('click', () => {
      removeFile(entry.id);
    });
  } else if (entry.status === 'error') {
    bar.style.width = '100%';
    actions.innerHTML = `
      <span class="file-item__status error">${escapeHtml(entry.errorMsg || 'Error')}</span>
      <button class="btn btn--danger btn-remove">Remove</button>
    `;
    const removeBtn = actions.querySelector('.btn-remove');
    removeBtn.setAttribute('aria-label', `Remove ${entry.file.name}`);
    removeBtn.addEventListener('click', () => {
      removeFile(entry.id);
    });
  }
}

async function toggleMetaPanel(entry, fileDiv, btn) {
  const existingPanel = fileDiv.nextElementSibling;
  if (existingPanel && existingPanel.classList.contains('inline-meta-panel')) {
    const isHidden = existingPanel.style.display === 'none';
    existingPanel.style.display = isHidden ? '' : 'none';
    btn.textContent = isHidden ? 'Hide Details' : 'Details';
    btn.setAttribute('aria-label', `${isHidden ? 'Hide' : 'Show'} details for ${entry.file.name}`);
    return;
  }
  btn.textContent = 'Loading...';
  btn.setAttribute('aria-label', `Loading details for ${entry.file.name}`);
  btn.disabled = true;
  try {
    const { createMetadataPanel } = await import('./meta-panel.js');
    const { container, promise } = createMetadataPanel(entry.file, { inline: true });
    fileDiv.after(container);
    await promise;
    btn.textContent = 'Hide Details';
    btn.setAttribute('aria-label', `Hide details for ${entry.file.name}`);
  } catch (err) {
    console.error('Metadata panel error:', err);
    btn.textContent = 'Details';
    btn.setAttribute('aria-label', `Show details for ${entry.file.name}`);
  }
  btn.disabled = false;
}

function removeFile(id) {
  const idx = fileQueue.findIndex(f => f.id === id);
  if (idx !== -1) fileQueue.splice(idx, 1);
  const el = document.getElementById(`file-${id}`);
  if (el) {
    const next = el.nextElementSibling;
    if (next && next.classList.contains('inline-meta-panel')) next.remove();
    el.remove();
  }
  updateBatchActions();
}

function updateBatchActions() {
  const doneFiles = fileQueue.filter(f => f.status === 'done');
  if (downloadAllBtn) {
    downloadAllBtn.style.display = doneFiles.length >= 2 ? '' : 'none';
  }
  if (clearAllBtn) {
    clearAllBtn.style.display = fileQueue.length > 0 ? '' : 'none';
  }
  if (dropZone) {
    dropZone.classList.toggle('compact', fileQueue.length > 0);
  }
  updateBatchSummary();
}

async function handleDownloadAll() {
  const doneFiles = fileQueue.filter(f => f.status === 'done' && f.outputBlob);
  if (doneFiles.length < 2) return;

  downloadAllBtn.disabled = true;
  downloadAllBtn.textContent = 'Zipping...';

  try {
    const entries = await Promise.all(doneFiles.map(async f => ({
      name: f.outputName,
      data: new Uint8Array(await f.outputBlob.arrayBuffer())
    })));
    await downloadAsZip(entries, 'irisfiles-batch.zip');
  } catch (err) {
    showNotice(err.message || 'Could not create ZIP. Please try again.');
  } finally {
    downloadAllBtn.disabled = false;
    downloadAllBtn.textContent = 'Download All as ZIP';
  }
}

function handleClearAll() {
  fileQueue.length = 0;
  fileList.innerHTML = '';
  updateBatchActions();
}

function showNotice(msg) {
  showPersistentNotice(dropZone, msg, { id: 'cf-notice', kind: 'warning' });
}

function updateBatchSummary() {
  const doneFiles = fileQueue.filter(f => f.status === 'done' && f.outputBlob);
  let summary = document.getElementById('batch-summary');
  if (doneFiles.length < 2) {
    if (summary) summary.style.display = 'none';
    return;
  }
  if (!summary) {
    summary = document.createElement('div');
    summary.id = 'batch-summary';
    summary.className = 'batch-summary';
    const batchActions = document.querySelector('.batch-actions');
    if (batchActions) batchActions.parentElement.insertBefore(summary, batchActions);
  }
  const totalIn = doneFiles.reduce((s, f) => s + f.file.size, 0);
  const totalOut = doneFiles.reduce((s, f) => s + f.outputBlob.size, 0);
  const totalSavings = totalIn > 0 ? Math.round((1 - totalOut / totalIn) * 100) : 0;
  const avgMs = Math.round(doneFiles.reduce((s, f) => s + (f.durationMs || 0), 0) / doneFiles.length);
  const avgDur = avgMs < 1000 ? avgMs + 'ms' : (avgMs / 1000).toFixed(1) + 's';
  let savingsText = '';
  if (totalSavings > 0) savingsText = ` (${totalSavings}% smaller)`;
  else if (totalSavings < 0) savingsText = ` (${Math.abs(totalSavings)}% larger)`;
  summary.textContent = `${doneFiles.length} files: ${formatSize(totalIn)} \u2192 ${formatSize(totalOut)}${savingsText} \u00b7 avg ${avgDur}/file`;
  summary.style.display = '';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
