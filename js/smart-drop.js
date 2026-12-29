/**
 * IrisFiles - Smart Drop (landing page)
 * Detects file types via magic bytes, stores in IndexedDB, routes to the right converter.
 */

import { storePendingFiles, takePendingFiles, clearPendingFiles } from './pending-store.js';
import { notifyDownload } from './result-moment.js';

const SIGS = [
  { mime: 'image/heic', ext: 'heic', label: 'HEIC', offsets: [[4,[0x66,0x74,0x79,0x70,0x68,0x65,0x69,0x63]],[4,[0x66,0x74,0x79,0x70,0x68,0x65,0x69,0x78]],[4,[0x66,0x74,0x79,0x70,0x68,0x65,0x76,0x63]],[4,[0x66,0x74,0x79,0x70,0x6d,0x69,0x66,0x31]],[4,[0x66,0x74,0x79,0x70,0x6d,0x73,0x66,0x31]],[4,[0x66,0x74,0x79,0x70,0x68,0x65,0x69,0x66]],[4,[0x66,0x74,0x79,0x70,0x68,0x65,0x76,0x78]]] },
  { mime: 'image/avif', ext: 'avif', label: 'AVIF', offsets: [[4,[0x66,0x74,0x79,0x70,0x61,0x76,0x69,0x66]],[4,[0x66,0x74,0x79,0x70,0x61,0x76,0x69,0x73]]] },
  { mime: 'image/png',  ext: 'png',  label: 'PNG',  offsets: [[0,[0x89,0x50,0x4E,0x47]]] },
  { mime: 'image/jpeg', ext: 'jpg',  label: 'JPG',  offsets: [[0,[0xFF,0xD8,0xFF]]] },
  { mime: 'image/webp', ext: 'webp', label: 'WebP', offsets: [[8,[0x57,0x45,0x42,0x50]]] },
  { mime: 'image/gif',  ext: 'gif',  label: 'GIF',  offsets: [[0,[0x47,0x49,0x46]]] },
  { mime: 'image/bmp',  ext: 'bmp',  label: 'BMP',  offsets: [[0,[0x42,0x4D]]] },
  { mime: 'image/tiff', ext: 'tiff', label: 'TIFF', offsets: [[0,[0x49,0x49,0x2A,0x00]],[0,[0x4D,0x4D,0x00,0x2A]]] },
  { mime: 'image/x-icon', ext: 'ico', label: 'ICO', offsets: [[0,[0x00,0x00,0x01,0x00]]] },
  { mime: 'image/svg+xml', ext: 'svg', label: 'SVG', offsets: [] },
  { mime: 'application/pdf', ext: 'pdf', label: 'PDF', offsets: [[0,[0x25,0x50,0x44,0x46]]] },
  { mime: 'video/mp4',  ext: 'mp4',  label: 'MP4',  offsets: [[4,[0x66,0x74,0x79,0x70]]] },
  { mime: 'video/webm', ext: 'webm', label: 'WebM', offsets: [[0,[0x1A,0x45,0xDF,0xA3]]] },
  { mime: 'audio/wav',  ext: 'wav',  label: 'WAV',  offsets: [[8,[0x57,0x41,0x56,0x45]]] },
  { mime: 'audio/ogg',  ext: 'ogg',  label: 'OGG',  offsets: [[0,[0x4F,0x67,0x67,0x53]]] },
  { mime: 'audio/flac', ext: 'flac', label: 'FLAC', offsets: [[0,[0x66,0x4C,0x61,0x43]]] },
  { mime: 'audio/mpeg', ext: 'mp3',  label: 'MP3',  offsets: [[0,[0x49,0x44,0x33]],[0,[0xFF,0xFB]],[0,[0xFF,0xF3]],[0,[0xFF,0xF2]]] },
  { mime: 'font/ttf',   ext: 'ttf',  label: 'TTF',  offsets: [[0,[0x00,0x01,0x00,0x00]]] },
  { mime: 'font/otf',   ext: 'otf',  label: 'OTF',  offsets: [[0,[0x4F,0x54,0x54,0x4F]]] },
  { mime: 'font/woff',  ext: 'woff', label: 'WOFF', offsets: [[0,[0x77,0x4F,0x46,0x46]]] },
];

// Format -> available conversion targets
const ROUTES = {
  'image/heic':  [{ label: 'Convert to JPG', href: '/heic-to-jpg' }, { label: 'Convert to PNG', href: '/heic-to-png' }, { label: 'Convert to WebP', href: '/heic-to-webp' }, { label: 'Convert to PDF', href: '/heic-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'image/png':   [{ label: 'Convert to JPG', href: '/png-to-jpg' }, { label: 'Convert to WebP', href: '/png-to-webp' }, { label: 'Convert to GIF', href: '/png-to-gif' }, { label: 'Convert to PDF', href: '/png-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'image/jpeg':  [{ label: 'Convert to WebP', href: '/jpg-to-webp' }, { label: 'Convert to PNG', href: '/jpg-to-png' }, { label: 'Convert to GIF', href: '/jpg-to-gif' }, { label: 'Convert to PDF', href: '/jpg-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'image/webp':  [{ label: 'Convert to JPG', href: '/webp-to-jpg' }, { label: 'Convert to PNG', href: '/webp-to-png' }, { label: 'Convert to GIF', href: '/webp-to-gif' }, { label: 'Convert to PDF', href: '/webp-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'image/gif':   [{ label: 'Convert to JPG', href: '/gif-to-jpg' }, { label: 'Convert to PNG', href: '/gif-to-png' }, { label: 'Convert to WebP', href: '/gif-to-webp' }, { label: 'Convert to PDF', href: '/gif-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'image/bmp':   [{ label: 'Convert to JPG', href: '/bmp-to-jpg' }, { label: 'Convert to PNG', href: '/bmp-to-png' }, { label: 'Convert to WebP', href: '/bmp-to-webp' }, { label: 'Convert to PDF', href: '/bmp-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'image/avif':  [{ label: 'Convert to JPG', href: '/avif-to-jpg' }, { label: 'Convert to PNG', href: '/avif-to-png' }, { label: 'Convert to WebP', href: '/avif-to-webp' }, { label: 'Convert to PDF', href: '/avif-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'image/tiff':  [{ label: 'Convert to JPG', href: '/tiff-to-jpg' }, { label: 'Convert to PNG', href: '/tiff-to-png' }, { label: 'Convert to WebP', href: '/tiff-to-webp' }, { label: 'Convert to PDF', href: '/tiff-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'image/x-icon': [{ label: 'Convert to JPG', href: '/ico-to-jpg' }, { label: 'Convert to PNG', href: '/ico-to-png' }, { label: 'Convert to WebP', href: '/ico-to-webp' }, { label: 'Convert to PDF', href: '/ico-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'image/svg+xml': [{ label: 'Convert to JPG', href: '/svg-to-jpg' }, { label: 'Convert to PNG', href: '/svg-to-png' }, { label: 'Convert to WebP', href: '/svg-to-webp' }, { label: 'Convert to PDF', href: '/svg-to-pdf' }, { label: 'View Metadata', href: '/image-metadata' }, { label: 'Compress', href: '/compress' }, { label: 'Resize', href: '/resize-image' }, { label: 'Strip EXIF', href: '/strip-exif' }],
  'application/pdf': [{ label: 'Convert to JPG', href: '/pdf-to-jpg' }, { label: 'Convert to PNG', href: '/pdf-to-png' }, { label: 'Merge PDFs', href: '/merge-pdf' }, { label: 'Split PDF', href: '/split-pdf' }, { label: 'Extract Text (OCR)', href: '/pdf-ocr' }],
  'video/mp4':       [{ label: 'Convert to WebM', href: '/mp4-to-webm' }, { label: 'Convert to MOV', href: '/mp4-to-mov' }, { label: 'Convert to AVI', href: '/mp4-to-avi' }, { label: 'Convert to MKV', href: '/mp4-to-mkv' }, { label: 'Convert to GIF', href: '/mp4-to-gif' }, { label: 'View Metadata', href: '/video-metadata' }, { label: 'Compress', href: '/compress-video' }, { label: 'Time Lapse', href: '/video-speed' }, { label: 'Slow Motion', href: '/video-speed' }],
  'video/webm':      [{ label: 'Convert to MP4', href: '/webm-to-mp4' }, { label: 'Convert to MOV', href: '/webm-to-mov' }, { label: 'Convert to AVI', href: '/webm-to-avi' }, { label: 'Convert to MKV', href: '/webm-to-mkv' }, { label: 'Convert to GIF', href: '/webm-to-gif' }, { label: 'View Metadata', href: '/video-metadata' }, { label: 'Compress', href: '/compress-video' }, { label: 'Time Lapse', href: '/video-speed' }, { label: 'Slow Motion', href: '/video-speed' }],
  'video/quicktime': [{ label: 'Convert to MP4', href: '/mov-to-mp4' }, { label: 'Convert to WebM', href: '/mov-to-webm' }, { label: 'Convert to AVI', href: '/mov-to-avi' }, { label: 'Convert to MKV', href: '/mov-to-mkv' }, { label: 'Convert to GIF', href: '/mov-to-gif' }, { label: 'View Metadata', href: '/video-metadata' }, { label: 'Compress', href: '/compress-video' }, { label: 'Time Lapse', href: '/video-speed' }, { label: 'Slow Motion', href: '/video-speed' }],
  'video/x-msvideo': [{ label: 'Convert to MP4', href: '/avi-to-mp4' }, { label: 'Convert to WebM', href: '/avi-to-webm' }, { label: 'Convert to MOV', href: '/avi-to-mov' }, { label: 'Convert to MKV', href: '/avi-to-mkv' }, { label: 'Convert to GIF', href: '/avi-to-gif' }, { label: 'View Metadata', href: '/video-metadata' }, { label: 'Compress', href: '/compress-video' }, { label: 'Time Lapse', href: '/video-speed' }, { label: 'Slow Motion', href: '/video-speed' }],
  'video/x-matroska':[{ label: 'Convert to MP4', href: '/mkv-to-mp4' }, { label: 'Convert to WebM', href: '/mkv-to-webm' }, { label: 'Convert to MOV', href: '/mkv-to-mov' }, { label: 'Convert to AVI', href: '/mkv-to-avi' }, { label: 'Convert to GIF', href: '/mkv-to-gif' }, { label: 'View Metadata', href: '/video-metadata' }, { label: 'Compress', href: '/compress-video' }, { label: 'Time Lapse', href: '/video-speed' }, { label: 'Slow Motion', href: '/video-speed' }],
  'image/gif-video': [{ label: 'Convert to MP4', href: '/gif-to-mp4' }, { label: 'Convert to WebM', href: '/gif-to-webm' }, { label: 'Convert to MOV', href: '/gif-to-mov' }, { label: 'Convert to AVI', href: '/gif-to-avi' }, { label: 'Convert to MKV', href: '/gif-to-mkv' }],
  'audio/mpeg': [{ label: 'Convert to WAV', href: '/mp3-to-wav' }, { label: 'Convert to OGG', href: '/mp3-to-ogg' }, { label: 'Convert to FLAC', href: '/mp3-to-flac' }, { label: 'Convert to M4A', href: '/mp3-to-m4a' }, { label: 'Convert to AAC', href: '/mp3-to-aac' }, { label: 'Compress', href: '/compress-audio' }],
  'audio/wav':  [{ label: 'Convert to MP3', href: '/wav-to-mp3' }, { label: 'Convert to OGG', href: '/wav-to-ogg' }, { label: 'Convert to FLAC', href: '/wav-to-flac' }, { label: 'Convert to M4A', href: '/wav-to-m4a' }, { label: 'Convert to AAC', href: '/wav-to-aac' }, { label: 'Compress', href: '/compress-audio' }],
  'audio/ogg':  [{ label: 'Convert to WAV', href: '/ogg-to-wav' }, { label: 'Convert to MP3', href: '/ogg-to-mp3' }, { label: 'Convert to FLAC', href: '/ogg-to-flac' }, { label: 'Convert to M4A', href: '/ogg-to-m4a' }, { label: 'Convert to AAC', href: '/ogg-to-aac' }, { label: 'Compress', href: '/compress-audio' }],
  'audio/flac': [{ label: 'Convert to WAV', href: '/flac-to-wav' }, { label: 'Convert to MP3', href: '/flac-to-mp3' }, { label: 'Convert to OGG', href: '/flac-to-ogg' }, { label: 'Convert to M4A', href: '/flac-to-m4a' }, { label: 'Convert to AAC', href: '/flac-to-aac' }, { label: 'Compress', href: '/compress-audio' }],
  'audio/mp4':  [{ label: 'Convert to WAV', href: '/m4a-to-wav' }, { label: 'Convert to MP3', href: '/m4a-to-mp3' }, { label: 'Convert to OGG', href: '/m4a-to-ogg' }, { label: 'Convert to FLAC', href: '/m4a-to-flac' }, { label: 'Convert to AAC', href: '/m4a-to-aac' }, { label: 'Compress', href: '/compress-audio' }],
  'audio/aac':  [{ label: 'Convert to WAV', href: '/aac-to-wav' }, { label: 'Convert to MP3', href: '/aac-to-mp3' }, { label: 'Convert to OGG', href: '/aac-to-ogg' }, { label: 'Convert to FLAC', href: '/aac-to-flac' }, { label: 'Convert to M4A', href: '/aac-to-m4a' }, { label: 'Compress', href: '/compress-audio' }],
  'application/epub+zip': [{ label: 'Convert to TXT', href: '/epub-to-txt' }, { label: 'Convert to PDF', href: '/epub-to-pdf' }],
  'application/rtf': [{ label: 'Convert to TXT', href: '/rtf-to-txt' }, { label: 'Convert to PDF', href: '/rtf-to-pdf' }],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [{ label: 'Convert to TXT', href: '/docx-to-txt' }, { label: 'Convert to PDF', href: '/docx-to-pdf' }],
  'application/x-mobipocket-ebook': [{ label: 'Convert to TXT', href: '/mobi-to-txt' }, { label: 'Convert to PDF', href: '/mobi-to-pdf' }],
  'font/ttf':  [{ label: 'Convert to OTF', href: '/ttf-to-otf' }, { label: 'Convert to WOFF', href: '/ttf-to-woff' }],
  'font/otf':  [{ label: 'Convert to TTF', href: '/otf-to-ttf' }, { label: 'Convert to WOFF', href: '/otf-to-woff' }],
  'font/woff': [{ label: 'Convert to TTF', href: '/woff-to-ttf' }, { label: 'Convert to OTF', href: '/woff-to-otf' }],
  'application/zip': [{ label: 'Extract Files', href: '/extract-zip' }],
};

function readFourCC(bytes, offset) {
  if (offset + 4 > bytes.length) return '';
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

function detectIsoBmff(bytes) {
  if (bytes.length < 16 || readFourCC(bytes, 4) !== 'ftyp') return null;

  const declaredSize = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  const end = declaredSize >= 16 ? Math.min(declaredSize, bytes.length) : bytes.length;
  const brands = [readFourCC(bytes, 8)];
  for (let offset = 16; offset + 4 <= end; offset += 4) {
    brands.push(readFourCC(bytes, offset));
  }

  if (brands.includes('avif') || brands.includes('avis')) {
    return SIGS.find(s => s.mime === 'image/avif');
  }
  if (brands.some(brand => ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heif'].includes(brand))) {
    return SIGS.find(s => s.mime === 'image/heic');
  }
  if (brands.some(brand => ['M4A ', 'M4B ', 'M4P ', 'M4R ', 'F4A ', 'F4B '].includes(brand))) {
    return { mime: 'audio/mp4', ext: 'm4a', label: 'M4A' };
  }
  if (brands.includes('qt  ')) {
    return { mime: 'video/quicktime', ext: 'mov', label: 'MOV' };
  }
  return SIGS.find(s => s.mime === 'video/mp4');
}

function readEbmlSize(bytes, offset) {
  const first = bytes[offset];
  if (!first) return null;
  let length = 1;
  while (length <= 8 && (first & (0x80 >> (length - 1))) === 0) length++;
  if (length > 8 || offset + length > bytes.length) return null;

  let value = first & (0xff >> length);
  for (let i = 1; i < length; i++) value = value * 256 + bytes[offset + i];
  return { length, value };
}

function detectEbml(bytes) {
  if (bytes.length < 5 || ![0x1A,0x45,0xDF,0xA3].every((b, i) => bytes[i] === b)) return null;

  const headerSize = readEbmlSize(bytes, 4);
  const start = 4 + (headerSize?.length || 1);
  const end = Math.min(bytes.length, start + (headerSize?.value || bytes.length));
  for (let offset = start; offset + 3 <= end; offset++) {
    if (bytes[offset] !== 0x42 || bytes[offset + 1] !== 0x82) continue;
    const size = readEbmlSize(bytes, offset + 2);
    if (!size) break;
    const valueStart = offset + 2 + size.length;
    const valueEnd = valueStart + size.value;
    if (valueEnd > end) break;
    const docType = new TextDecoder().decode(bytes.subarray(valueStart, valueEnd)).toLowerCase();
    if (docType === 'matroska') return { mime: 'video/x-matroska', ext: 'mkv', label: 'MKV' };
    if (docType === 'webm') return SIGS.find(s => s.mime === 'video/webm');
  }
  return SIGS.find(s => s.mime === 'video/webm');
}

async function detect(file) {
  const buf = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const container = detectIsoBmff(buf) || detectEbml(buf);
  if (container) return container;

  for (const fmt of SIGS) {
    for (const [offset, sig] of fmt.offsets) {
      if (buf.length >= offset + sig.length && sig.every((b, i) => buf[offset + i] === b)) {
        return fmt;
      }
    }
  }
  // SVG: check extension or sniff text content
  const ext = (file.name || '').split('.').pop().toLowerCase();
  if (ext === 'svg' || file.type === 'image/svg+xml') {
    return SIGS.find(s => s.mime === 'image/svg+xml');
  }
  // ICO/TIFF: fallback on extension if magic bytes missed
  if (ext === 'ico') return SIGS.find(s => s.mime === 'image/x-icon');
  if (ext === 'tif' || ext === 'tiff') return SIGS.find(s => s.mime === 'image/tiff');
  if (ext === 'avif') return SIGS.find(s => s.mime === 'image/avif');
  // Audio fallbacks
  if (ext === 'mp3') return SIGS.find(s => s.mime === 'audio/mpeg');
  if (ext === 'wav') return SIGS.find(s => s.mime === 'audio/wav');
  if (ext === 'ogg') return SIGS.find(s => s.mime === 'audio/ogg');
  if (ext === 'flac') return SIGS.find(s => s.mime === 'audio/flac');
  if (ext === 'm4a') return { mime: 'audio/mp4', ext: 'm4a', label: 'M4A' };
  if (ext === 'aac') return { mime: 'audio/aac', ext: 'aac', label: 'AAC' };
  // Document fallbacks
  if (ext === 'epub') return { mime: 'application/epub+zip', ext: 'epub', label: 'EPUB' };
  if (ext === 'docx') return { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx', label: 'DOCX' };
  if (ext === 'rtf') return { mime: 'application/rtf', ext: 'rtf', label: 'RTF' };
  if (ext === 'mobi' || ext === 'prc') return { mime: 'application/x-mobipocket-ebook', ext: 'mobi', label: 'MOBI' };
  // Font fallbacks
  if (ext === 'ttf') return SIGS.find(s => s.mime === 'font/ttf');
  if (ext === 'otf') return SIGS.find(s => s.mime === 'font/otf');
  if (ext === 'woff') return SIGS.find(s => s.mime === 'font/woff');
  // Video fallbacks
  if (ext === 'mov') return { mime: 'video/quicktime', ext: 'mov', label: 'MOV' };
  if (ext === 'avi') return { mime: 'video/x-msvideo', ext: 'avi', label: 'AVI' };
  if (ext === 'mkv') return { mime: 'video/x-matroska', ext: 'mkv', label: 'MKV' };
  // Archive fallback
  if (ext === 'zip') return { mime: 'application/zip', ext: 'zip', label: 'ZIP' };
  return null;
}

// Extended file type identification (for files not in SIGS)
let _fileTypesDB = null;

async function loadFileTypesDB() {
  if (_fileTypesDB) return _fileTypesDB;
  try {
    const resp = await fetch('/data/file-signatures.json');
    if (!resp.ok) return [];
    _fileTypesDB = await resp.json();
    return _fileTypesDB;
  } catch {
    return [];
  }
}

async function getClassificationTooltip(ext) {
  try {
    const db = await loadFileTypesDB();
    const e = ext.toLowerCase();
    const match = db.find(entry => entry.ext.includes(e));
    if (!match) return '';
    return match.label + ' | ' + match.category + ' | ' + match.description;
  } catch { return ''; }
}

async function identifyFileType(file) {
  const db = await loadFileTypesDB();
  const buf = new Uint8Array(await file.slice(0, 32770).arrayBuffer());
  const hex = [...buf].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();

  for (const entry of db) {
    const sigHex = entry.magic.toUpperCase();
    const offset = (entry.offset || 0) * 2;
    if (hex.length >= offset + sigHex.length && hex.substring(offset, offset + sigHex.length) === sigHex) {
      return entry;
    }
  }

  // Extension fallback
  const ext = (file.name || '').split('.').pop().toLowerCase();
  if (ext) {
    const match = db.find(e => e.ext.includes(ext));
    if (match) return match;
  }

  return null;
}

// Kept as the name 23 UI modules already import.
export async function loadPendingFiles() {
  return takePendingFiles();
}

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function snapTo(val, snaps, range) {
  const threshold = range * 0.03;
  for (const s of snaps) {
    if (Math.abs(val - s) <= threshold) return s;
  }
  return val;
}

function formatDuration(s) {
  const min = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return min + ':' + String(sec).padStart(2, '0');
}

function getFileExt(name) {
  const i = (name || '').lastIndexOf('.');
  return i > -1 ? name.slice(i + 1).toLowerCase() : '';
}

function getTypeLabel(mime) {
  if (!mime) return 'File';
  if (mime.startsWith('image/')) return 'Image';
  if (mime.startsWith('video/')) return 'Video';
  if (mime.startsWith('audio/')) return 'Audio';
  if (mime.startsWith('font/')) return 'Font';
  if (mime === 'application/pdf') return 'PDF';
  if (mime.includes('zip') || mime === 'application/zip') return 'Archive';
  if (mime.includes('wordprocessingml') || mime.includes('epub') || mime.includes('rtf') || mime.includes('mobipocket')) return 'Document';
  return 'File';
}

function formatMetaDate(ms) {
  if (!ms) return 'Unknown';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function makeFileTile(file, mime, className) {
  const tile = document.createElement('div');
  tile.className = className;

  const typeEl = document.createElement('span');
  typeEl.className = className + '__type';
  typeEl.textContent = getTypeLabel(mime);

  const extEl = document.createElement('span');
  extEl.className = className + '__ext';
  extEl.textContent = (getFileExt(file.name) || 'file').toUpperCase();

  tile.appendChild(typeEl);
  tile.appendChild(extEl);
  return tile;
}

async function getMediaMeta(file, mime) {
  const meta = [];
  try {
    if (mime.startsWith('image/')) {
      const { readMetadata } = await import('./exif-engine.js');
      const md = await readMetadata(file);
      let w = md.basic?.['Width'], h = md.basic?.['Height'];
      // Fallback: get dimensions from browser Image API (works for all formats)
      if (!w || !h) {
        try {
          const dims = await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => { resolve({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(img.src); };
            img.onerror = () => { URL.revokeObjectURL(img.src); reject(); };
            img.src = URL.createObjectURL(file);
          });
          w = dims.w; h = dims.h;
        } catch {}
      }
      if (w && h) meta.push(w + ' x ' + h);
      const model = md.camera?.['Model'];
      if (model) meta.push(model.trim());
      const date = md.dates?.['Date Taken'];
      if (date) meta.push(date.split(' ')[0].replace(/:/g, '-'));
      const lat = md.gps?.['Latitude'], lon = md.gps?.['Longitude'];
      if (lat != null && lon != null) {
        const { nearestCity } = await import('./cities-geo.js');
        const loc = nearestCity(lat, lon);
        if (loc) {
          const place = loc.region
            ? loc.city + ', ' + loc.region + ', ' + loc.country
            : loc.city + ', ' + loc.country;
          meta.push(loc.distance < 10 ? place : 'near ' + place);
        }
      }
    } else if (mime.startsWith('video/')) {
      // Fast path: <video> element for resolution + duration
      const info = await new Promise((resolve, reject) => {
        const v = document.createElement('video');
        v.preload = 'metadata';
        const timeout = setTimeout(() => { URL.revokeObjectURL(v.src); resolve({ dur: 0, w: 0, h: 0 }); }, 5000);
        v.onloadedmetadata = () => {
          clearTimeout(timeout);
          resolve({ dur: v.duration, w: v.videoWidth, h: v.videoHeight });
          URL.revokeObjectURL(v.src);
        };
        v.onerror = () => { clearTimeout(timeout); URL.revokeObjectURL(v.src); reject(); };
        v.src = URL.createObjectURL(file);
      });
      if (info.w && info.h) meta.push(info.w + ' x ' + info.h);
      if (info.dur && isFinite(info.dur)) meta.push(formatDuration(info.dur));
      const codec = await detectVideoCodec(file);
      if (codec) meta.push(codec);
      // _videoFile flag tells the caller to enhance with mediainfo later
      meta._videoFile = file;
    } else if (mime === 'application/pdf') {
      const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/build/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc =
        'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/build/pdf.worker.min.mjs';
      const data = new Uint8Array(await file.arrayBuffer());
      const pdf = await pdfjs.getDocument({ data }).promise;
      meta.push(pdf.numPages + (pdf.numPages === 1 ? ' page' : ' pages'));
    } else if (mime.startsWith('audio/')) {
      const dur = await new Promise((resolve, reject) => {
        const a = document.createElement('audio');
        a.preload = 'metadata';
        const timeout = setTimeout(() => { URL.revokeObjectURL(a.src); resolve(0); }, 5000);
        a.onloadedmetadata = () => { clearTimeout(timeout); resolve(a.duration); URL.revokeObjectURL(a.src); };
        a.onerror = () => { clearTimeout(timeout); URL.revokeObjectURL(a.src); reject(); };
        a.src = URL.createObjectURL(file);
      });
      if (dur && isFinite(dur)) meta.push(formatDuration(dur));
    }
  } catch { /* graceful failure */ }
  return meta;
}


async function renderPdfPreview(file, container) {
  try {
    const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc =
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/build/pdf.worker.min.mjs';
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data }).promise;
    const page = await pdf.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const scale = 200 / vp.width;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.className = 'route-preview-img';
    canvas.style.background = '#fff';
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not get canvas context');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    container.appendChild(canvas);
  } catch { /* graceful failure */ }
}

// Parse GPS from any string value. Tries multiple formats:
// - Degree notation: "37.7426°N 122.4136°W"
// - ISO 6709: "+34.4208-119.6982+089.373/"
// - Decimal pair: "34.4208, -119.6982"
function parseGpsString(s) {
  if (!s || typeof s !== 'string') return null;
  // "37.7426°N 122.4136°W" (with or without degree symbol, N/S/E/W)
  const dms = s.match(/([\d.]+)\s*°?\s*([NS])[\s,]+([\d.]+)\s*°?\s*([EW])/i);
  if (dms) {
    const lat = parseFloat(dms[1]) * (/s/i.test(dms[2]) ? -1 : 1);
    const lon = parseFloat(dms[3]) * (/w/i.test(dms[4]) ? -1 : 1);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) return { lat, lon };
  }
  // ISO 6709: "+34.4208-119.6982" (two signed decimals back to back)
  const iso = s.match(/([+-]\d{1,3}\.\d+)([+-]\d{1,4}\.\d+)/);
  if (iso) {
    const lat = parseFloat(iso[1]), lon = parseFloat(iso[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) return { lat, lon };
  }
  return null;
}

// Scan all string values in the raw general track for GPS coordinates.
// Searches top-level fields and nested extra fields.
function extractVideoGps(gen) {
  if (!gen) return null;
  const strings = [];
  for (const [, v] of Object.entries(gen)) {
    if (typeof v === 'string') strings.push(v);
    else if (v && typeof v === 'object') {
      for (const [, sv] of Object.entries(v)) {
        if (typeof sv === 'string') strings.push(sv);
      }
    }
  }
  for (const s of strings) {
    const result = parseGpsString(s);
    if (result) return result;
  }
  return null;
}

function detectVideoCodec(file) {
  return file.slice(0, 64).arrayBuffer().then(ab => {
    const b = new Uint8Array(ab);
    const str = String.fromCharCode(...b);
    // MP4 ftyp brands
    if (str.includes('avc1') || str.includes('isom')) return 'H.264';
    if (str.includes('hev1') || str.includes('hvc1')) return 'H.265';
    if (str.includes('av01')) return 'AV1';
    // WebM: usually VP8/VP9/AV1 but can't tell from first 64 bytes easily
    if (str.includes('\x1a\x45\xdf\xa3')) return 'VP8/VP9';
    return null;
  }).catch(() => null);
}

async function extractVideoFrames(file, container, count) {
  count = count || 6;
  try {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'auto';
    v.muted = true;
    v.src = url;
    await new Promise((resolve, reject) => {
      v.onloadeddata = resolve;
      v.onerror = reject;
    });
    const dur = v.duration;
    if (!dur || !isFinite(dur) || !v.videoWidth) { URL.revokeObjectURL(url); return; }
    // Size frames to fill container, works for landscape and portrait
    const gap = 3;
    const containerW = container.offsetWidth || 700;
    const aspect = v.videoWidth / v.videoHeight;
    const frameW = Math.floor((containerW - gap * (count - 1)) / count);
    const frameH = Math.round(frameW / aspect);
    for (let i = 0; i < count; i++) {
      const t = dur * ((i + 1) / (count + 1));
      v.currentTime = t;
      await new Promise((resolve) => {
        const timeout = setTimeout(() => { v.removeEventListener('seeked', onSeeked); resolve(); }, 5000);
        const onSeeked = () => { clearTimeout(timeout); v.removeEventListener('seeked', onSeeked); resolve(); };
        v.addEventListener('seeked', onSeeked);
      });
      if (!v.videoWidth) continue;
      const canvas = document.createElement('canvas');
      canvas.width = frameW;
      canvas.height = frameH;
      canvas.className = 'route-frame';
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.drawImage(v, 0, 0, frameW, frameH);
      container.appendChild(canvas);
    }
    URL.revokeObjectURL(url);
  } catch { /* graceful failure: filmstrip stays empty */ }
}

// --- Inline conversion support ---

const INLINE_MIME_MAP = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  gif: 'image/gif', bmp: 'image/bmp', pdf: 'application/pdf',
  mp4: 'video/mp4', webm: 'video/webm', avi: 'video/x-msvideo',
  mkv: 'video/x-matroska', mov: 'video/quicktime',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
  flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac',
  ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff',
  txt: 'text/plain',
};

function resolveEngine(sourceMime, href) {
  const m = href.match(/\/(\w+)-to-(\w+)/);
  if (!m) return null;
  const [, src, tgt] = m;
  const targetMime = INLINE_MIME_MAP[tgt];
  if (!targetMime) return null;
  if (sourceMime === 'image/heic' && targetMime.startsWith('image/'))
    return { type: 'heic', targetMime, targetExt: tgt };
  if (sourceMime.startsWith('image/') && sourceMime !== 'image/gif-video' && targetMime.startsWith('image/'))
    return { type: 'image', targetMime, targetExt: tgt };
  if (sourceMime.startsWith('image/') && tgt === 'pdf')
    return { type: 'img-to-pdf', targetExt: 'pdf' };
  if (sourceMime === 'application/pdf' && targetMime.startsWith('image/'))
    return { type: 'pdf-to-img', targetMime, targetExt: tgt };
  if (sourceMime === 'image/gif-video')
    return { type: 'gif-to-video', targetExt: tgt, targetFormat: tgt };
  if (sourceMime.startsWith('video/') && tgt === 'gif')
    return { type: 'vid-to-gif', targetExt: 'gif' };
  if (sourceMime.startsWith('video/'))
    return { type: 'video', targetExt: tgt, targetFormat: tgt };
  if (sourceMime.startsWith('audio/') && (tgt === 'mp3' || tgt === 'wav'))
    return { type: 'audio', targetExt: tgt, targetFormat: tgt };
  if (sourceMime.startsWith('audio/'))
    return { type: 'audio-ff', targetExt: tgt, targetFormat: tgt };
  if (sourceMime.startsWith('font/'))
    return { type: 'font', targetExt: tgt, targetFormat: tgt };
  if (['epub', 'rtf', 'docx', 'mobi'].includes(src))
    return { type: 'doc', targetExt: tgt, srcFmt: src, tgtFmt: tgt };
  return null;
}

function inlineOutputName(name, ext) {
  return name.replace(/\.[^.]+$/, '') + '.' + ext;
}

async function loadFileMeta(file, mime) {
  if (mime.startsWith('image/')) {
    return new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve({ width: img.naturalWidth, height: img.naturalHeight }); };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }
  if (mime.startsWith('video/')) {
    return new Promise((resolve, reject) => {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      const url = URL.createObjectURL(file);
      v.onloadedmetadata = () => {
        resolve({ duration: v.duration, width: v.videoWidth, height: v.videoHeight });
        URL.revokeObjectURL(url);
      };
      v.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Cannot read video')); };
      v.src = url;
    });
  }
  if (mime.startsWith('audio/')) {
    return new Promise((resolve) => {
      const a = new Audio();
      const url = URL.createObjectURL(file);
      a.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve({ duration: a.duration }); };
      a.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      a.src = url;
    });
  }
  if (mime === 'application/pdf') {
    try {
      const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/build/pdf.min.mjs');
      const data = new Uint8Array(await file.arrayBuffer());
      const pdf = await pdfjs.getDocument({ data }).promise;
      return { pageCount: pdf.numPages };
    } catch { return null; }
  }
  return {};
}

// Input format to "equivalent JPEG at q=0.85" bytes-per-pixel ratio
const BPP_TO_JPG = {
  'image/jpeg': 1.0, 'image/png': 0.15, 'image/webp': 1.15,
  'image/bmp': 0.05, 'image/gif': 0.8, 'image/heic': 1.8,
  'image/tiff': 0.12, 'image/avif': 2.0, 'image/x-icon': 0.3,
};

function estimateOutputSize(resolved, settings, meta, inputSize, sourceMime) {
  switch (resolved.type) {
    case 'image':
    case 'heic': {
      if (!meta?.width) return null;
      const px = meta.width * meta.height;
      const inputBpp = inputSize / px;
      const q = (settings.quality || 90) / 100;
      // Anchor on input content complexity
      const ratio = BPP_TO_JPG[sourceMime] || 0.2;
      const refBpp = Math.max(0.03, inputBpp * ratio);
      // Quality scaling relative to q=0.85: (0.3q + 0.7q^3) / 0.684
      const qScale = (0.3 * q + 0.7 * q * q * q) / 0.684;
      if (resolved.targetMime === 'image/jpeg') {
        const est = px * refBpp * qScale;
        return { low: Math.round(est * 0.7), high: Math.round(est * 1.3) };
      }
      if (resolved.targetMime === 'image/webp') {
        const est = px * refBpp * qScale * 0.75;
        return { low: Math.round(est * 0.7), high: Math.round(est * 1.3) };
      }
      if (resolved.targetMime === 'image/png') {
        const est = px * refBpp * 6;
        return { low: Math.round(est * 0.6), high: Math.round(est * 1.4) };
      }
      if (resolved.targetMime === 'image/bmp') {
        return { estimate: px * 3 + 54 };
      }
      return null;
    }
    case 'img-to-pdf': {
      if (sourceMime === 'image/png') return { estimate: Math.round(inputSize * 1.05) };
      const q = (settings.quality || 90) / 100;
      const qScale = (0.3 * q + 0.7 * q * q * q) / 0.684;
      return { estimate: Math.round(inputSize * qScale * 1.05) };
    }
    case 'pdf-to-img': {
      if (!meta?.pageCount) return null;
      const q = (settings.quality || 90) / 100;
      const perPageInput = inputSize / meta.pageCount;
      if (resolved.targetMime === 'image/jpeg') {
        const est = perPageInput * (1.5 + q * 2.5) * meta.pageCount;
        return { low: Math.round(est * 0.5), high: Math.round(est * 1.5) };
      }
      const est = perPageInput * 6 * meta.pageCount;
      return { low: Math.round(est * 0.5), high: Math.round(est * 1.5) };
    }
    case 'vid-to-gif': {
      if (!meta?.width || !meta?.duration) return null;
      const clip = Math.min(meta.duration, 60);
      const mw = settings.maxWidth || 480;
      const fps = settings.fps || 10;
      const scale = Math.min(1, mw / meta.width);
      const w = Math.round(meta.width * scale);
      const h = Math.round(meta.height * scale);
      const frames = Math.ceil(clip * fps);
      return { estimate: Math.round(w * h * 0.5 * frames * 0.8) };
    }
    case 'video': {
      if (!meta?.duration || !meta?.width) {
        const qf = settings.videoQuality === 'low' ? 0.25 : settings.videoQuality === 'medium' ? 0.5 : 1.0;
        return { low: Math.round(inputSize * 0.3 * qf), high: Math.round(inputSize * 0.8 * qf) };
      }
      const px = meta.width * meta.height;
      let bps = px * 2.5; // typical CRF 23 bits per pixel per second
      if (settings.videoQuality === 'medium') bps *= 0.55;
      else if (settings.videoQuality === 'low') bps *= 0.3;
      const est = meta.duration * (bps + 128000) / 8;
      if (resolved.targetFormat === 'webm') {
        const capBps = (settings.videoQuality === 'low' ? 350000 : settings.videoQuality === 'medium' ? 600000 : 1000000);
        const capEst = meta.duration * (capBps + 128000) / 8;
        const e = Math.min(est, capEst);
        return { low: Math.round(e * 0.6), high: Math.round(e * 1.4) };
      }
      return { low: Math.round(est * 0.6), high: Math.round(est * 1.4) };
    }
    case 'gif-to-video': {
      const qf = settings.videoQuality === 'low' ? 0.15 : settings.videoQuality === 'medium' ? 0.25 : 0.4;
      return { low: Math.round(inputSize * qf * 0.6), high: Math.round(inputSize * qf * 1.5) };
    }
    case 'audio': {
      if (!meta?.duration) return null;
      if (resolved.targetFormat === 'wav') {
        return { estimate: Math.round(meta.duration * 44100 * 2 * 2 + 44) };
      }
      if (resolved.targetFormat === 'mp3') {
        const kbps = settings.bitrate || 128;
        return { estimate: Math.round(meta.duration * kbps * 1000 / 8) };
      }
      return null;
    }
    case 'audio-ff': {
      if (!meta?.duration) return null;
      if (resolved.targetFormat === 'flac') {
        const wav = meta.duration * 44100 * 2 * 2;
        return { low: Math.round(wav * 0.4), high: Math.round(wav * 0.7) };
      }
      const kbps = settings.bitrate || 128;
      return { estimate: Math.round(meta.duration * kbps * 1000 / 8) };
    }
    case 'font': {
      if (resolved.targetFormat === 'woff') {
        return { low: Math.round(inputSize * 0.4), high: Math.round(inputSize * 0.65) };
      }
      return { estimate: Math.round(inputSize * 0.95) };
    }
    case 'doc': {
      if (resolved.tgtFmt === 'txt') {
        return { low: Math.round(inputSize * 0.15), high: Math.round(inputSize * 0.5) };
      }
      if (resolved.tgtFmt === 'pdf') {
        return { low: Math.round(inputSize * 0.2), high: Math.round(inputSize * 0.6) };
      }
      return null;
    }
  }
  return null;
}

function getConversionSettings(resolved, sourceMime) {
  const settings = [];
  const lossy = resolved.targetMime === 'image/jpeg' || resolved.targetMime === 'image/webp';

  // Image/HEIC/PDF → lossy image: quality (continuous with snaps)
  if ((resolved.type === 'image' || resolved.type === 'heic' || resolved.type === 'pdf-to-img') && lossy) {
    const saved = parseInt(localStorage.getItem('cf-quality'), 10);
    const def = saved >= 10 && saved <= 100 ? saved : 90;
    settings.push({
      key: 'quality', label: 'Quality', type: 'range',
      min: 10, max: 100, step: 1, default: def, unit: '%',
      ticks: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
      snaps: [10, 25, 50, 75, 80, 90, 100], snapRange: 90,
    });
  }

  // Image → PDF: quality (for embedded JPEG compression, not for PNG sources)
  if (resolved.type === 'img-to-pdf' && sourceMime !== 'image/png') {
    settings.push({
      key: 'quality', label: 'Image quality', type: 'range',
      min: 10, max: 100, step: 1, default: 90, unit: '%',
      ticks: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
      snaps: [10, 25, 50, 75, 80, 90, 100], snapRange: 90,
    });
  }

  // Video → GIF: max width + frame rate (continuous with snaps)
  if (resolved.type === 'vid-to-gif') {
    settings.push({
      key: 'maxWidth', label: 'Max width', type: 'range',
      min: 160, max: 800, step: 1, default: 480, unit: 'px',
      snaps: [160, 240, 320, 480, 640, 800], snapRange: 640,
    });
    settings.push({
      key: 'fps', label: 'Frame rate', type: 'range',
      min: 4, max: 20, step: 1, default: 10, unit: ' fps',
      snaps: [4, 8, 10, 12, 15, 20], snapRange: 16,
    });
  }

  // Video → video / GIF → video: quality (segmented control)
  if (resolved.type === 'video' || resolved.type === 'gif-to-video') {
    settings.push({
      key: 'videoQuality', label: 'Quality', type: 'segment',
      options: [
        { value: 'low', label: 'Small file' },
        { value: 'medium', label: 'Balanced' },
        { value: 'high', label: 'High quality' },
      ],
      default: 'high',
    });
  }

  // Audio → MP3: bitrate
  if (resolved.type === 'audio' && resolved.targetFormat === 'mp3') {
    settings.push({
      key: 'bitrate', label: 'Bitrate', type: 'range',
      min: 0, max: 5, step: 1, default: 2,
      values: [64, 96, 128, 192, 256, 320], unit: ' kbps',
    });
  }

  // Audio (FFmpeg) → OGG/M4A/AAC: bitrate (FLAC is lossless, no setting)
  if (resolved.type === 'audio-ff' && resolved.targetFormat !== 'flac') {
    settings.push({
      key: 'bitrate', label: 'Bitrate', type: 'range',
      min: 0, max: 5, step: 1, default: 2,
      values: [64, 96, 128, 192, 256, 320], unit: ' kbps',
    });
  }

  return settings;
}

async function executeConversion(file, sourceMime, resolved, settings, onProgress, onStatus) {
  const quality = (settings.quality || 90) / 100;

  switch (resolved.type) {
    case 'image': {
      onProgress(20);
      const { convertWithCanvas } = await import('./converter.js');
      onProgress(50);
      const blob = await convertWithCanvas(file, resolved.targetMime, quality);
      return { blob, name: inlineOutputName(file.name, resolved.targetExt) };
    }
    case 'heic': {
      const { convertHeic } = await import('./converter.js');
      const blob = await convertHeic(file, resolved.targetMime, quality, onProgress);
      return { blob, name: inlineOutputName(file.name, resolved.targetExt) };
    }
    case 'img-to-pdf': {
      let imgBlob = file, imgMime = sourceMime;
      if (sourceMime === 'image/heic') {
        const { convertHeic } = await import('./converter.js');
        imgBlob = await convertHeic(file, 'image/jpeg', quality, p => onProgress(Math.round(p * 0.5)));
        imgMime = 'image/jpeg';
      }
      const { imagesToPdf } = await import('./pdf-engine.js');
      const blob = await imagesToPdf(
        [{ blob: imgBlob, mime: imgMime }],
        p => onProgress(sourceMime === 'image/heic' ? 50 + Math.round(p * 0.5) : p),
        quality
      );
      return { blob, name: inlineOutputName(file.name, 'pdf') };
    }
    case 'pdf-to-img': {
      const { pdfToImages } = await import('./pdf-engine.js');
      const pages = await pdfToImages(file, resolved.targetMime, quality, onProgress);
      if (pages.length === 1) return { blob: pages[0].blob, name: pages[0].name };
      return { pages };
    }
    case 'vid-to-gif': {
      if (!window.gifenc) {
        onStatus('Loading GIF encoder\u2026');
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = '/js/gifenc.min.js';
          s.onload = resolve;
          s.onerror = () => reject(new Error('Failed to load GIF encoder'));
          document.head.appendChild(s);
        });
      }
      const { videoToGif } = await import('./gif-engine.js');
      const blob = await videoToGif(file, {
        maxWidth: settings.maxWidth || 480,
        fps: settings.fps || 10,
        onProgress: (pct, msg) => { onProgress(pct); if (msg) onStatus(msg); },
      });
      return { blob, name: inlineOutputName(file.name, 'gif') };
    }
    case 'gif-to-video': {
      const { gifToVideo } = await import('./vidconv-engine.js');
      const blob = await gifToVideo(file, resolved.targetFormat, onProgress, onStatus,
        { quality: settings.videoQuality || 'high' });
      return { blob, name: inlineOutputName(file.name, resolved.targetExt) };
    }
    case 'video': {
      const { convertVideo } = await import('./vidconv-engine.js');
      const blob = await convertVideo(file, resolved.targetFormat, onProgress, onStatus,
        { quality: settings.videoQuality || 'high' });
      return { blob, name: inlineOutputName(file.name, resolved.targetExt) };
    }
    case 'audio': {
      const { convertAudio } = await import('./audio-engine.js');
      const blob = await convertAudio(file, resolved.targetFormat, onProgress,
        { bitrate: settings.bitrate || 128 });
      return { blob, name: inlineOutputName(file.name, resolved.targetExt) };
    }
    case 'audio-ff': {
      const { convertAudioFFmpeg } = await import('./audio-engine.js');
      const blob = await convertAudioFFmpeg(file, resolved.targetFormat, onProgress,
        { bitrate: settings.bitrate || 128 });
      return { blob, name: inlineOutputName(file.name, resolved.targetExt) };
    }
    case 'font': {
      const { convertFont } = await import('./font-engine.js');
      const blob = await convertFont(file, resolved.targetFormat, onProgress);
      return { blob, name: inlineOutputName(file.name, resolved.targetExt) };
    }
    case 'doc': {
      const mod = await import('./doc-engine.js');
      const fnName = resolved.srcFmt + 'To' + (resolved.tgtFmt === 'txt' ? 'Text' : 'Pdf');
      const fn = mod[fnName];
      if (!fn) throw new Error('Conversion not supported');
      const blob = await fn(file, onProgress);
      return { blob, name: inlineOutputName(file.name, resolved.targetExt) };
    }
  }
  throw new Error('Unknown conversion type');
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  notifyDownload();
}

async function runInlineConversion(file, sourceMime, resolved, routePanel, onDismiss) {
  routePanel.querySelectorAll('.route-section').forEach(s => s.style.display = 'none');
  const prev = routePanel.querySelector('.route-inline-convert');
  if (prev) prev.remove();

  const wrap = document.createElement('div');
  wrap.className = 'route-inline-convert';
  routePanel.appendChild(wrap);

  // --- Phase 1: Settings ---
  const descriptors = getConversionSettings(resolved, sourceMime);
  const settingValues = {};

  if (resolved.notice) {
    const noticeEl = document.createElement('div');
    noticeEl.className = 'route-convert-notice';
    noticeEl.textContent = resolved.notice;
    wrap.appendChild(noticeEl);
  }

  if (descriptors.length > 0) {
    const settingsWrap = document.createElement('div');
    settingsWrap.className = 'route-convert-settings';

    for (const desc of descriptors) {
      const row = document.createElement('div');
      row.className = 'route-convert-setting';

      const labelEl = document.createElement('label');
      labelEl.className = 'route-convert-setting-label';
      labelEl.textContent = desc.label;
      row.appendChild(labelEl);

      if (desc.type === 'segment') {
        // Segmented control for limited discrete options
        settingValues[desc.key] = desc.default;
        const segWrap = document.createElement('div');
        segWrap.className = 'route-convert-segments';
        for (const opt of desc.options) {
          const btn = document.createElement('button');
          btn.className = 'route-convert-segment' + (opt.value === desc.default ? ' active' : '');
          btn.textContent = opt.label;
          btn.type = 'button';
          btn.addEventListener('click', () => {
            segWrap.querySelectorAll('.route-convert-segment').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            settingValues[desc.key] = opt.value;
            if (updateEstimate) updateEstimate();
          });
          segWrap.appendChild(btn);
        }
        row.appendChild(segWrap);
      } else {
        // Range slider
        const isIndexed = !!desc.values;
        settingValues[desc.key] = isIndexed ? desc.values[desc.default] : desc.default;

        const rangeWrap = document.createElement('div');
        rangeWrap.className = 'route-convert-setting-range-wrap';

        const range = document.createElement('input');
        range.type = 'range';
        range.className = 'route-convert-setting-range';
        range.min = desc.min;
        range.max = desc.max;
        range.step = desc.step;
        range.value = desc.default;

        // Add tick marks via datalist
        if (desc.ticks || desc.snaps || isIndexed) {
          const listId = 'sd-ticks-' + desc.key;
          range.setAttribute('list', listId);
          const datalist = document.createElement('datalist');
          datalist.id = listId;
          const tickValues = desc.ticks || desc.snaps;
          if (tickValues) {
            for (const t of tickValues) {
              const opt = document.createElement('option');
              opt.value = t;
              datalist.appendChild(opt);
            }
          } else {
            for (let i = desc.min; i <= desc.max; i++) {
              const opt = document.createElement('option');
              opt.value = i;
              datalist.appendChild(opt);
            }
          }
          rangeWrap.appendChild(datalist);
        }

        rangeWrap.appendChild(range);

        const valueEl = document.createElement('span');
        valueEl.className = 'route-convert-setting-value';
        if (isIndexed) {
          valueEl.textContent = desc.values[desc.default] + desc.unit;
        } else {
          valueEl.textContent = desc.default + desc.unit;
        }
        rangeWrap.appendChild(valueEl);

        // Quality note (for quality sliders only)
        let qualityNote = null;
        if (desc.key === 'quality') {
          qualityNote = document.createElement('div');
          qualityNote.className = 'route-convert-quality-note';
          const updateNote = (v) => {
            if (v >= 100) {
              qualityNote.textContent = 'Full quality. Converting between formats may still affect encoding.';
            } else {
              qualityNote.textContent = '';
            }
          };
          updateNote(desc.default);
          row.appendChild(rangeWrap);
          row.appendChild(qualityNote);
        } else {
          row.appendChild(rangeWrap);
        }

        if (isIndexed) {
          range.addEventListener('input', () => {
            const idx = parseInt(range.value, 10);
            settingValues[desc.key] = desc.values[idx];
            valueEl.textContent = desc.values[idx] + desc.unit;
            if (updateEstimate) updateEstimate();
          });
        } else {
          range.addEventListener('input', () => {
            let v = parseInt(range.value, 10);
            if (desc.snaps) v = snapTo(v, desc.snaps, desc.snapRange);
            range.value = v;
            settingValues[desc.key] = v;
            valueEl.textContent = v + desc.unit;
            if (qualityNote) {
              if (v >= 100) {
                qualityNote.textContent = 'Full quality. Converting between formats may still affect encoding.';
              } else {
                qualityNote.textContent = '';
              }
            }
            if (updateEstimate) updateEstimate();
          });
        }

        // Label row for indexed sliders
        if (isIndexed) {
          const labelsRow = document.createElement('div');
          labelsRow.className = 'route-convert-setting-labels';
          for (const v of desc.values) {
            const span = document.createElement('span');
            span.textContent = v;
            labelsRow.appendChild(span);
          }
          row.appendChild(labelsRow);
        }
      }

      settingsWrap.appendChild(row);
    }

    wrap.appendChild(settingsWrap);
  }

  // File size estimate (async metadata load, updates with sliders)
  let updateEstimate = null;
  const estimateEl = document.createElement('div');
  estimateEl.className = 'route-convert-estimate';
  wrap.appendChild(estimateEl);

  let fileMeta = null;
  loadFileMeta(file, sourceMime).then(m => {
    fileMeta = m;
    if (updateEstimate) updateEstimate();
  }).catch(() => {});

  updateEstimate = () => {
    const est = estimateOutputSize(resolved, settingValues, fileMeta, file.size, sourceMime);
    if (!est) { estimateEl.textContent = ''; estimateEl.className = 'route-convert-estimate'; return; }
    let label;
    if (est.low != null && est.high != null) {
      label = 'Estimated size: ' + formatSize(est.low) + ' \u2013 ' + formatSize(est.high);
    } else {
      label = 'Estimated size: ~' + formatSize(est.estimate);
    }
    const maxEst = est.high || est.estimate;
    if (maxEst > 20 * 1024 * 1024) {
      estimateEl.className = 'route-convert-estimate route-convert-estimate--warn';
      estimateEl.textContent = label + ' (large file)';
    } else {
      estimateEl.className = 'route-convert-estimate';
      estimateEl.textContent = label;
    }
  };
  updateEstimate();

  const btnRow = document.createElement('div');
  btnRow.className = 'route-convert-actions';
  const convertBtn = document.createElement('button');
  convertBtn.className = 'btn btn--primary';
  convertBtn.textContent = 'Convert to ' + resolved.targetExt.toUpperCase();
  btnRow.appendChild(convertBtn);
  const backBtn = document.createElement('button');
  backBtn.className = 'btn btn--secondary';
  backBtn.textContent = 'Back';
  btnRow.appendChild(backBtn);
  wrap.appendChild(btnRow);

  // Wait for user to click Convert or Back
  const action = await new Promise(r => {
    convertBtn.addEventListener('click', () => r('convert'), { once: true });
    backBtn.addEventListener('click', () => r('back'), { once: true });
  });

  if (action === 'back') {
    wrap.remove();
    routePanel.querySelectorAll('.route-section').forEach(s => s.style.display = '');
    return;
  }

  // Persist quality preference
  if (settingValues.quality !== undefined) {
    localStorage.setItem('cf-quality', settingValues.quality);
  }

  // --- Phase 2: Conversion ---
  wrap.innerHTML = '';

  const statusEl = document.createElement('div');
  statusEl.className = 'route-convert-status';
  statusEl.textContent = 'Converting to ' + resolved.targetExt.toUpperCase() + '\u2026';
  wrap.appendChild(statusEl);

  const progressWrap = document.createElement('div');
  progressWrap.className = 'route-convert-progress';
  const bar = document.createElement('div');
  bar.className = 'route-convert-bar';
  progressWrap.appendChild(bar);
  wrap.appendChild(progressWrap);

  const resultEl = document.createElement('div');
  resultEl.className = 'route-convert-result';
  resultEl.style.display = 'none';
  wrap.appendChild(resultEl);

  const errorEl = document.createElement('div');
  errorEl.className = 'route-convert-error';
  errorEl.style.display = 'none';
  wrap.appendChild(errorEl);

  const actionsEl = document.createElement('div');
  actionsEl.className = 'route-convert-actions';
  actionsEl.style.display = 'none';
  wrap.appendChild(actionsEl);

  const resultUrls = [];
  const cleanup = () => { resultUrls.forEach(u => URL.revokeObjectURL(u)); resultUrls.length = 0; };
  const onProgress = pct => { bar.style.width = Math.min(100, Math.max(0, pct)) + '%'; };
  const onStatus = msg => { if (msg) statusEl.textContent = msg; };

  const showActions = (includeRetry) => {
    actionsEl.innerHTML = '';
    actionsEl.style.display = '';
    if (includeRetry) {
      const retryBtn = document.createElement('button');
      retryBtn.className = 'btn btn--primary';
      retryBtn.textContent = 'Try again';
      retryBtn.addEventListener('click', () => {
        cleanup();
        wrap.remove();
        runInlineConversion(file, sourceMime, resolved, routePanel, onDismiss);
      });
      actionsEl.appendChild(retryBtn);
    }
    const anotherBtn = document.createElement('button');
    anotherBtn.className = 'btn btn--secondary';
    anotherBtn.textContent = 'Convert to another format';
    anotherBtn.addEventListener('click', () => {
      cleanup();
      wrap.remove();
      routePanel.querySelectorAll('.route-section').forEach(s => s.style.display = '');
    });
    actionsEl.appendChild(anotherBtn);
    const newBtn = document.createElement('button');
    newBtn.className = 'btn btn--secondary';
    newBtn.textContent = 'Drop new file';
    newBtn.addEventListener('click', () => { cleanup(); onDismiss(); });
    actionsEl.appendChild(newBtn);
  };

  try {
    const result = await executeConversion(file, sourceMime, resolved, settingValues, onProgress, onStatus);
    bar.style.width = '100%';
    bar.classList.add('done');
    progressWrap.style.display = 'none';

    if (result.pages) {
      statusEl.textContent = result.pages.length + ' pages converted';
      resultEl.style.display = '';
      resultEl.style.flexDirection = 'column';
      resultEl.style.alignItems = 'stretch';
      if (result.pages.length > 1) {
        const zipBtn = document.createElement('button');
        zipBtn.className = 'btn btn--success';
        zipBtn.textContent = 'Download All as ZIP (' + result.pages.length + ' files)';
        zipBtn.addEventListener('click', async () => {
          zipBtn.textContent = 'Preparing ZIP\u2026';
          zipBtn.disabled = true;
          if (!window.fflate) {
            await new Promise((resolve, reject) => {
              const s = document.createElement('script');
              s.src = '/js/fflate.min.js';
              s.onload = resolve;
              s.onerror = reject;
              document.head.appendChild(s);
            });
          }
          const entries = {};
          for (const pg of result.pages) entries[pg.name] = new Uint8Array(await pg.blob.arrayBuffer());
          const zipBlob = new Blob([fflate.zipSync(entries, { level: 0 })], { type: 'application/zip' });
          triggerDownload(zipBlob, file.name.replace(/\.[^.]+$/, '') + '-pages.zip');
          zipBtn.textContent = 'Download All as ZIP (' + result.pages.length + ' files)';
          zipBtn.disabled = false;
        });
        resultEl.appendChild(zipBtn);
      }
      for (const pg of result.pages) {
        const dlBtn = document.createElement('button');
        dlBtn.className = 'btn btn--secondary';
        dlBtn.textContent = pg.name + ' (' + formatSize(pg.blob.size) + ')';
        dlBtn.addEventListener('click', () => triggerDownload(pg.blob, pg.name));
        resultEl.appendChild(dlBtn);
      }
    } else {
      statusEl.textContent = 'Done!';
      if (result.blob.type && result.blob.type.startsWith('image/')) {
        const previewImg = document.createElement('img');
        previewImg.className = 'route-convert-preview';
        const previewUrl = URL.createObjectURL(result.blob);
        resultUrls.push(previewUrl);
        previewImg.src = previewUrl;
        previewImg.alt = result.name;
        wrap.insertBefore(previewImg, resultEl);
      }
      resultEl.style.display = '';
      const dlBtn = document.createElement('button');
      dlBtn.className = 'btn btn--success';
      dlBtn.textContent = 'Download ' + result.name + ' (' + formatSize(result.blob.size) + ')';
      const dlUrl = URL.createObjectURL(result.blob);
      resultUrls.push(dlUrl);
      dlBtn.addEventListener('click', () => {
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = result.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        notifyDownload();
      });
      resultEl.appendChild(dlBtn);
      if (result.blob.size < file.size) {
        const pct = Math.round((1 - result.blob.size / file.size) * 100);
        if (pct > 0) {
          const savingsEl = document.createElement('span');
          savingsEl.className = 'route-convert-savings';
          savingsEl.textContent = pct + '% smaller';
          resultEl.appendChild(savingsEl);
        }
      } else if (result.blob.size > file.size * 1.5) {
        const warningEl = document.createElement('span');
        warningEl.className = 'route-convert-warning';
        const ratio = result.blob.size / file.size;
        warningEl.textContent = (ratio >= 2
          ? ratio.toFixed(1) + 'x larger than original'
          : Math.round((ratio - 1) * 100) + '% larger than original');
        resultEl.appendChild(warningEl);
      }
    }
    showActions(false);
  } catch (err) {
    progressWrap.style.display = 'none';
    statusEl.style.display = 'none';
    errorEl.style.display = '';
    errorEl.textContent = 'Conversion failed: ' + (err.message || 'Unknown error');
    showActions(true);
  }
}

async function runInlineOcr(file, routePanel, onDismiss) {
  routePanel.querySelectorAll('.route-section').forEach(s => s.style.display = 'none');
  const prev = routePanel.querySelector('.route-inline-ocr');
  if (prev) prev.remove();

  const wrap = document.createElement('div');
  wrap.className = 'route-inline-ocr';
  wrap.style.textAlign = 'left';
  wrap.style.paddingTop = '0.5rem';
  routePanel.appendChild(wrap);

  // Settings phase: language picker + extract button
  const { getAvailableLanguages, getCachedLanguages } = await import('./ocr-engine.js');
  const languages = getAvailableLanguages();
  let cached = [];
  try { cached = await getCachedLanguages(); } catch {}

  const settingsDiv = document.createElement('div');
  settingsDiv.className = 'ocr-inline-settings';

  const langLabel = document.createElement('label');
  langLabel.textContent = 'Language: ';
  langLabel.style.fontSize = '0.85rem';
  langLabel.style.fontWeight = '500';
  const langSel = document.createElement('select');
  langSel.className = 'ocr-lang-select';
  for (const lang of languages) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = lang.name + ' (' + lang.size + ')' + (cached.includes(lang.code) ? ' (cached)' : '');
    langSel.appendChild(opt);
  }
  langLabel.appendChild(langSel);
  settingsDiv.appendChild(langLabel);

  const extractBtn = document.createElement('button');
  extractBtn.className = 'btn btn--primary';
  extractBtn.textContent = 'Extract Text';
  extractBtn.style.marginLeft = '0.75rem';
  settingsDiv.appendChild(extractBtn);
  wrap.appendChild(settingsDiv);

  // Progress area (hidden initially)
  const statusEl = document.createElement('div');
  statusEl.className = 'ocr-progress-status';
  statusEl.style.display = 'none';
  wrap.appendChild(statusEl);

  const progressWrap = document.createElement('div');
  progressWrap.className = 'route-convert-progress';
  progressWrap.style.display = 'none';
  const bar = document.createElement('div');
  bar.className = 'route-convert-bar';
  progressWrap.appendChild(bar);
  wrap.appendChild(progressWrap);

  // Results area (hidden initially)
  const resultsDiv = document.createElement('div');
  resultsDiv.style.display = 'none';
  wrap.appendChild(resultsDiv);

  let worker = null;

  extractBtn.addEventListener('click', async () => {
    extractBtn.disabled = true;
    extractBtn.textContent = 'Processing...';
    statusEl.style.display = '';
    progressWrap.style.display = '';
    bar.style.width = '0%';
    bar.classList.remove('done');

    try {
      const { ocrPdf } = await import('./ocr-engine.js');
      const result = await ocrPdf(file, {
        lang: langSel.value,
        onPageProgress(pageNum, total, status) {
          statusEl.textContent = 'Page ' + pageNum + '/' + total + ': ' + status;
        },
        onOverallProgress(pct) {
          bar.style.width = Math.round(pct * 100) + '%';
        },
      });

      bar.style.width = '100%';
      bar.classList.add('done');
      statusEl.style.display = 'none';
      progressWrap.style.display = 'none';
      settingsDiv.style.display = 'none';

      const textPages = result.pages.filter(p => p.method === 'text').length;
      const ocrPages = result.pages.filter(p => p.method === 'ocr').length;

      const summary = document.createElement('div');
      summary.className = 'ocr-summary';
      summary.textContent = result.pages.length + ' pages processed (' + textPages + ' text, ' + ocrPages + ' OCR)';
      resultsDiv.appendChild(summary);

      const textarea = document.createElement('textarea');
      textarea.className = 'ocr-results-textarea';
      textarea.readOnly = true;
      textarea.rows = 12;
      textarea.value = result.fullText;
      resultsDiv.appendChild(textarea);

      const actionsRow = document.createElement('div');
      actionsRow.className = 'ocr-results-actions';

      const copyBtn = document.createElement('button');
      copyBtn.className = 'btn btn--primary';
      copyBtn.textContent = 'Copy to Clipboard';
      copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(textarea.value).then(() => {
          copyBtn.textContent = 'Copied!';
          setTimeout(() => { copyBtn.textContent = 'Copy to Clipboard'; }, 1500);
        });
      });
      actionsRow.appendChild(copyBtn);

      const dlBtn = document.createElement('button');
      dlBtn.className = 'btn btn--secondary';
      dlBtn.textContent = 'Download as TXT';
      dlBtn.addEventListener('click', () => {
        const blob = new Blob([textarea.value], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = (file.name || 'ocr').replace(/\.[^.]+$/, '') + '.txt';
        a.click();
        URL.revokeObjectURL(url);
        notifyDownload();
      });
      actionsRow.appendChild(dlBtn);
      resultsDiv.appendChild(actionsRow);

      // Navigation buttons
      const navRow = document.createElement('div');
      navRow.className = 'route-convert-actions';
      navRow.style.marginTop = '0.75rem';

      const anotherBtn = document.createElement('button');
      anotherBtn.className = 'btn btn--secondary';
      anotherBtn.textContent = 'Extract another file';
      anotherBtn.addEventListener('click', () => {
        wrap.remove();
        routePanel.querySelectorAll('.route-section').forEach(s => s.style.display = '');
      });
      navRow.appendChild(anotherBtn);

      const newBtn = document.createElement('button');
      newBtn.className = 'btn btn--secondary';
      newBtn.textContent = 'Drop new file';
      newBtn.addEventListener('click', onDismiss);
      navRow.appendChild(newBtn);
      resultsDiv.appendChild(navRow);

      resultsDiv.style.display = '';
    } catch (err) {
      statusEl.textContent = 'Error: ' + (err.message || 'OCR failed');
      bar.style.width = '100%';
      bar.style.background = 'var(--danger)';
      extractBtn.disabled = false;
      extractBtn.textContent = 'Try Again';
    }
  });
}

async function runInlineMetadata(file, mime, metaEl, chevron) {
  const existing = metaEl.nextElementSibling;
  if (existing && existing.classList.contains('route-inline-meta-panel')) {
    const visible = existing.style.display !== 'none';
    existing.style.display = visible ? 'none' : '';
    chevron.textContent = visible ? '\u25b8' : '\u25be';
    metaEl.setAttribute('aria-expanded', visible ? 'false' : 'true');
    return;
  }

  chevron.textContent = '\u00b7\u00b7\u00b7';

  const panel = document.createElement('div');
  panel.className = 'route-inline-meta-panel';
  metaEl.parentNode.insertBefore(panel, metaEl.nextSibling);

  try {
    if (mime.startsWith('video/')) {
      await renderInlineVideoMeta(file, panel);
    } else if (mime.startsWith('image/')) {
      await renderInlineImageMeta(file, panel);
    } else if (mime === 'application/pdf') {
      await renderInlinePdfMeta(file, panel);
    } else if (mime.startsWith('audio/')) {
      await renderInlineAudioMeta(file, panel);
    } else {
      await renderInlineGenericMeta(file, mime, panel);
    }
    chevron.textContent = '\u25be';
    metaEl.setAttribute('aria-expanded', 'true');
  } catch (err) {
    panel.innerHTML = '<div class="meta-notice">Failed to load metadata: ' + esc(err.message) + '</div>';
    chevron.textContent = '\u25b8';
    metaEl.setAttribute('aria-expanded', 'false');
  }
}

async function renderInlineVideoMeta(file, container) {
  const { readVideoMetadata } = await import('./vidmeta-engine.js');
  container.innerHTML = '<div class="meta-notice">Loading metadata library...</div>';
  const metadata = await readVideoMetadata(file);
  container.innerHTML = '';

  if (metadata._empty) {
    container.innerHTML = '<div class="meta-notice">No metadata found in this video.</div>';
    return;
  }

  const raw = metadata._tracks || {};
  const gen = raw.general || {};
  const vid = raw.video || {};
  const aud = raw.audio || {};

  // Skip internal/redundant keys and fields already in summary
  const skipKeys = new Set([
    '@type', '@typeorder', 'DataSize', 'FooterSize', 'HeaderSize',
    'StreamSize', 'FileSize', 'StreamOrder', 'ID', 'UniqueID',
    'extra', 'Proportion', 'Sampled_Width', 'Sampled_Height',
    'Stored_Width', 'Stored_Height', 'Source',
    // Already in summary line:
    'Duration', 'Width', 'Height',
  ]);

  const friendlyName = (key) => key
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\bString\b/g, '').replace(/\bNum\b/, '#')
    .replace(/\s+/g, ' ').trim();

  const friendlyValue = (key, val) => {
    if (val === undefined || val === null || val === '') return null;
    if (typeof val === 'object') return null;
    const s = String(val);
    // Format large numbers that look like bitrates
    if (/BitRate|OverallBitRate/.test(key) && /^\d+$/.test(s)) {
      const n = Number(s);
      if (n >= 1e6) return (n / 1e6).toFixed(1) + ' Mbps';
      if (n >= 1e3) return Math.round(n / 1e3) + ' kbps';
    }
    // Format sampling rate
    if (/SamplingRate/.test(key) && /^\d+$/.test(s)) {
      return (Number(s) / 1000).toFixed(1) + ' kHz';
    }
    // Format frame rate
    if (/FrameRate/.test(key) && !isNaN(s)) {
      return Number(s).toFixed(3).replace(/0+$/, '').replace(/\.$/, '') + ' fps';
    }
    return s;
  };

  // Resolve GPS location from raw general track
  const gps = extractVideoGps(gen);
  const locationEntries = [];
  if (gps) {
    locationEntries.push(['Coordinates', gps.lat.toFixed(4) + ', ' + gps.lon.toFixed(4)]);
    try {
      const { nearestCity } = await import('./cities-geo.js');
      const loc = nearestCity(gps.lat, gps.lon);
      if (loc) {
        const place = loc.region
          ? loc.city + ', ' + loc.region + ', ' + loc.country
          : loc.city + ', ' + loc.country;
        locationEntries.push(['Location', loc.distance < 10 ? place : '~' + loc.distance + ' km from ' + place]);
      }
    } catch { /* non-fatal */ }
  }

  const sections = [
    { label: 'General', data: gen },
    { label: 'Video', data: vid },
    { label: 'Audio', data: aud },
  ];

  for (const sec of sections) {
    const entries = Object.entries(sec.data)
      .filter(([k]) => !skipKeys.has(k) && typeof sec.data[k] !== 'object')
      .map(([k, v]) => [friendlyName(k), friendlyValue(k, v)])
      .filter(([, v]) => v !== null);
    if (entries.length === 0) continue;

    const group = document.createElement('div');
    group.className = 'route-meta-compact-group';
    const title = document.createElement('div');
    title.className = 'route-meta-compact-title';
    title.textContent = sec.label;
    group.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'route-meta-compact-grid';
    for (const [label, value] of entries) {
      const cell = document.createElement('div');
      cell.className = 'route-meta-compact-cell';
      cell.innerHTML = '<span class="route-meta-compact-key">' + esc(label) + '</span> ' +
        '<span class="route-meta-compact-val">' + esc(value) + '</span>';
      grid.appendChild(cell);
    }
    group.appendChild(grid);
    container.appendChild(group);
  }

  // Add location section if GPS found
  if (locationEntries.length > 0) {
    const group = document.createElement('div');
    group.className = 'route-meta-compact-group';
    const title = document.createElement('div');
    title.className = 'route-meta-compact-title';
    title.textContent = 'Location';
    group.appendChild(title);
    const grid = document.createElement('div');
    grid.className = 'route-meta-compact-grid';
    for (const [label, value] of locationEntries) {
      const cell = document.createElement('div');
      cell.className = 'route-meta-compact-cell';
      cell.innerHTML = '<span class="route-meta-compact-key">' + esc(label) + '</span> ' +
        '<span class="route-meta-compact-val">' + esc(value) + '</span>';
      grid.appendChild(cell);
    }
    group.appendChild(grid);
    container.appendChild(group);
  }
}

async function renderInlineImageMeta(file, container) {
  const { readMetadata } = await import('./exif-engine.js');
  container.innerHTML = '<div class="meta-notice">Loading metadata...</div>';
  const metadata = await readMetadata(file);
  container.innerHTML = '';

  if (metadata._empty) {
    container.innerHTML = '<div class="meta-notice">No metadata found in this image.</div>';
    return;
  }

  // Resolve GPS to location name
  const lat = metadata.gps?.['Latitude'], lon = metadata.gps?.['Longitude'];
  if (lat != null && lon != null) {
    try {
      const { nearestCity } = await import('./cities-geo.js');
      const loc = nearestCity(lat, lon);
      if (loc) {
        const place = loc.region
          ? loc.city + ', ' + loc.region + ', ' + loc.country
          : loc.city + ', ' + loc.country;
        metadata.gps['Location'] = loc.distance < 10
          ? place
          : '~' + loc.distance + ' km from ' + place;
      }
    } catch { /* cities-geo load failure is non-fatal */ }
  }

  // Fields already in the summary line
  const skipFields = new Set(['Width', 'Height', 'File Size']);
  const groupLabels = { basic: 'Basic', camera: 'Camera', settings: 'Settings', dates: 'Dates', gps: 'GPS', description: 'Description' };

  for (const [groupKey, label] of Object.entries(groupLabels)) {
    const groupData = metadata[groupKey];
    if (!groupData || typeof groupData !== 'object') continue;
    const entries = Object.entries(groupData).filter(([k, v]) => v !== null && v !== undefined && !skipFields.has(k));
    if (entries.length === 0) continue;

    const group = document.createElement('div');
    group.className = 'route-meta-compact-group';
    const title = document.createElement('div');
    title.className = 'route-meta-compact-title';
    title.textContent = label;
    group.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'route-meta-compact-grid';
    for (const [field, value] of entries) {
      const cell = document.createElement('div');
      cell.className = 'route-meta-compact-cell';
      const displayVal = field === 'File Size' ? formatSize(value) : String(value);
      cell.innerHTML = '<span class="route-meta-compact-key">' + esc(field) + '</span> ' +
        '<span class="route-meta-compact-val">' + esc(displayVal) + '</span>';
      grid.appendChild(cell);
    }
    group.appendChild(grid);
    container.appendChild(group);
  }
}

function parsePdfDate(s) {
  if (!s) return s;
  const raw = s.replace(/^D:/, '').replace(/'/g, '');
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?/);
  if (!m) return raw;
  const [, y, mo, d, h, mi, sec] = m;
  return y + '-' + mo + '-' + d + ' ' + h + ':' + mi + (sec ? ':' + sec : '');
}

async function renderInlinePdfMeta(file, container) {
  container.innerHTML = '<div class="meta-notice">Loading PDF metadata...</div>';
  const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc =
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.624/build/pdf.worker.min.mjs';
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;
  const meta = await pdf.getMetadata().catch(() => null);
  container.innerHTML = '';

  const entries = [];
  const info = meta?.info || {};
  if (info.Title) entries.push(['Title', info.Title]);
  if (info.Author) entries.push(['Author', info.Author]);
  if (info.Subject) entries.push(['Subject', info.Subject]);
  if (info.Creator) entries.push(['Creator', info.Creator]);
  if (info.Producer) entries.push(['Producer', info.Producer]);
  if (info.CreationDate) entries.push(['Created', parsePdfDate(info.CreationDate)]);
  if (info.ModDate) entries.push(['Modified', parsePdfDate(info.ModDate)]);
  if (info.Keywords) entries.push(['Keywords', info.Keywords]);
  entries.push(['Pages', String(pdf.numPages)]);

  // Page dimensions from first page
  const page = await pdf.getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const ptW = Math.round(vp.width);
  const ptH = Math.round(vp.height);
  const inW = (vp.width / 72).toFixed(1);
  const inH = (vp.height / 72).toFixed(1);
  entries.push(['Page Size', ptW + ' x ' + ptH + ' pt (' + inW + ' x ' + inH + ' in)']);

  if (entries.length === 0) {
    container.innerHTML = '<div class="meta-notice">No metadata found in this PDF.</div>';
    return;
  }

  const group = document.createElement('div');
  group.className = 'route-meta-compact-group';
  const title = document.createElement('div');
  title.className = 'route-meta-compact-title';
  title.textContent = 'Document';
  group.appendChild(title);
  const grid = document.createElement('div');
  grid.className = 'route-meta-compact-grid';
  for (const [label, value] of entries) {
    const cell = document.createElement('div');
    cell.className = 'route-meta-compact-cell';
    cell.innerHTML = '<span class="route-meta-compact-key">' + esc(label) + '</span> ' +
      '<span class="route-meta-compact-val">' + esc(value) + '</span>';
    grid.appendChild(cell);
  }
  group.appendChild(grid);
  container.appendChild(group);
}

async function renderInlineAudioMeta(file, container) {
  const { readVideoMetadata } = await import('./vidmeta-engine.js');
  container.innerHTML = '<div class="meta-notice">Loading metadata library...</div>';
  const metadata = await readVideoMetadata(file);
  container.innerHTML = '';

  if (metadata._empty) {
    container.innerHTML = '<div class="meta-notice">No metadata found in this audio file.</div>';
    return;
  }

  const raw = metadata._tracks || {};
  const gen = raw.general || {};
  const aud = raw.audio || {};

  const skipKeys = new Set([
    '@type', '@typeorder', 'DataSize', 'FooterSize', 'HeaderSize',
    'StreamSize', 'FileSize', 'StreamOrder', 'ID', 'UniqueID', 'extra',
    'Duration',
  ]);

  const friendlyName = (key) => key
    .replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\bString\b/g, '').replace(/\bNum\b/, '#')
    .replace(/\s+/g, ' ').trim();

  const sections = [
    { label: 'General', data: gen },
    { label: 'Audio', data: aud },
  ];

  for (const sec of sections) {
    const entries = Object.entries(sec.data)
      .filter(([k, v]) => !skipKeys.has(k) && typeof v !== 'object' && v !== '' && v != null)
      .map(([k, v]) => [friendlyName(k), String(v)]);
    if (entries.length === 0) continue;

    const group = document.createElement('div');
    group.className = 'route-meta-compact-group';
    const title = document.createElement('div');
    title.className = 'route-meta-compact-title';
    title.textContent = sec.label;
    group.appendChild(title);
    const grid = document.createElement('div');
    grid.className = 'route-meta-compact-grid';
    for (const [label, value] of entries) {
      const cell = document.createElement('div');
      cell.className = 'route-meta-compact-cell';
      cell.innerHTML = '<span class="route-meta-compact-key">' + esc(label) + '</span> ' +
        '<span class="route-meta-compact-val">' + esc(value) + '</span>';
      grid.appendChild(cell);
    }
    group.appendChild(grid);
    container.appendChild(group);
  }
}

async function renderInlineGenericMeta(file, mime, container) {
  container.innerHTML = '';
  const entries = [
    ['Name', file.name || 'Untitled'],
    ['Type', mime || 'Unknown'],
    ['Category', getTypeLabel(mime)],
    ['Extension', (getFileExt(file.name) || 'none').toUpperCase()],
    ['Size', formatSize(file.size || 0)],
    ['Last Modified', formatMetaDate(file.lastModified)],
  ];

  const group = document.createElement('div');
  group.className = 'route-meta-compact-group';
  const title = document.createElement('div');
  title.className = 'route-meta-compact-title';
  title.textContent = 'File';
  group.appendChild(title);

  const grid = document.createElement('div');
  grid.className = 'route-meta-compact-grid';
  for (const [label, value] of entries) {
    const cell = document.createElement('div');
    cell.className = 'route-meta-compact-cell';
    cell.innerHTML = '<span class="route-meta-compact-key">' + esc(label) + '</span> ' +
      '<span class="route-meta-compact-val">' + esc(String(value)) + '</span>';
    grid.appendChild(cell);
  }

  group.appendChild(grid);
  container.appendChild(group);
}

export function initSmartDrop() {
  const dropZone = document.getElementById('smart-drop');
  const fileInput = document.getElementById('smart-file-input');
  const routePanel = document.getElementById('route-panel');
  if (!dropZone || !fileInput) return;

  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', e => { e.preventDefault(); dropZone.classList.remove('dragover'); handleDrop(e.dataTransfer.files); });
  fileInput.addEventListener('change', () => { handleDrop(fileInput.files); fileInput.value = ''; });

  // Track blob URLs for cleanup
  let prevBlobUrls = [];
  let selectionToken = 0;
  function clearDroppedFiles() {
    selectionToken++;
    for (const u of prevBlobUrls) URL.revokeObjectURL(u);
    prevBlobUrls = [];
    delete routePanel.dataset.detectedExt;
    routePanel.innerHTML = '';
    routePanel.style.display = 'none';
    dropZone.classList.remove('compact');
    fileInput.value = '';
  }

  function showFileTypeInfo(file, typeInfo) {
    routePanel.innerHTML = '';

    // Dismiss button
    const dismissBtn = document.createElement('button');
    dismissBtn.className = 'route-dismiss';
    dismissBtn.setAttribute('aria-label', 'Dismiss');
    dismissBtn.innerHTML = '&#215;';
    dismissBtn.addEventListener('click', clearDroppedFiles);
    routePanel.appendChild(dismissBtn);

    const card = document.createElement('div');
    card.className = 'route-file-info-card';
    const extList = typeInfo.ext.length ? '.' + typeInfo.ext.join(', .') : 'N/A';
    card.innerHTML =
      '<div class="route-file-info-card__header">' +
        '<span class="route-file-info-card__category">' + esc(typeInfo.category) + '</span>' +
        '<span class="route-file-info-card__label">' + esc(typeInfo.label) + '</span>' +
      '</div>' +
      '<div class="route-file-info-card__details">' +
        '<div class="route-file-info-card__row">' +
          '<span class="route-file-info-card__key">File</span>' +
          '<span class="route-file-info-card__val">' + esc(file.name) + '</span>' +
        '</div>' +
        '<div class="route-file-info-card__row">' +
          '<span class="route-file-info-card__key">Size</span>' +
          '<span class="route-file-info-card__val">' + formatSize(file.size) + '</span>' +
        '</div>' +
        '<div class="route-file-info-card__row">' +
          '<span class="route-file-info-card__key">Extension</span>' +
          '<span class="route-file-info-card__val">' + esc(extList) + '</span>' +
        '</div>' +
        '<div class="route-file-info-card__row">' +
          '<span class="route-file-info-card__key">Description</span>' +
          '<span class="route-file-info-card__val">' + esc(typeInfo.description) + '</span>' +
        '</div>' +
      '</div>' +
      '<p class="route-file-info-card__note">This file type is not currently supported for conversion.</p>';
    routePanel.appendChild(card);
  }

  async function handleDrop(fileList) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const token = ++selectionToken;

    delete routePanel.dataset.detectedExt;

    // Revoke previous blob URLs
    for (const u of prevBlobUrls) URL.revokeObjectURL(u);
    prevBlobUrls = [];

    routePanel.innerHTML = '<p class="route-panel__detecting">Detecting file type...</p>';
    routePanel.style.display = '';
    dropZone.classList.add('compact');

    const detected = await Promise.all(files.map(f => detect(f)));
    if (token !== selectionToken) return;
    const known = detected.filter(Boolean);

    // A batch route is only safe when every selected file resolves to the same
    // source format. Otherwise the old dominant-format fallback mislabeled the
    // whole selection (for example, 2 PNGs + 1 PDF became "3 PNG files") and
    // could carry the PDF into a PNG-only converter.
    const knownMimes = new Set(known.map(d => d.mime));
    if (known.length > 0 && files.length > 1 && (known.length !== files.length || knownMimes.size > 1)) {
      routePanel.innerHTML = '';

      const dismissBtn = document.createElement('button');
      dismissBtn.className = 'route-dismiss';
      dismissBtn.setAttribute('aria-label', 'Remove all files');
      dismissBtn.innerHTML = '&#215;';
      dismissBtn.addEventListener('click', clearDroppedFiles);
      routePanel.appendChild(dismissBtn);

      const heading = document.createElement('div');
      heading.className = 'route-file-name';
      heading.textContent = 'Mixed file types';
      routePanel.appendChild(heading);

      const list = document.createElement('div');
      list.className = 'file-list';
      const visibleCount = Math.min(files.length, 6);
      for (let i = 0; i < visibleCount; i++) {
        const row = document.createElement('div');
        row.className = 'file-item';

        const info = document.createElement('div');
        info.className = 'file-item__info';

        const name = document.createElement('div');
        name.className = 'file-item__name';
        name.textContent = files[i].name;
        info.appendChild(name);

        const meta = document.createElement('div');
        meta.className = 'file-item__meta';
        meta.textContent = formatSize(files[i].size) + ' · ' +
          (detected[i]?.label || 'Unknown type');
        info.appendChild(meta);

        row.appendChild(info);
        list.appendChild(row);
      }

      if (files.length > visibleCount) {
        const more = document.createElement('div');
        more.className = 'file-item';
        const moreInfo = document.createElement('div');
        moreInfo.className = 'file-item__info';
        moreInfo.textContent = '+' + (files.length - visibleCount) + ' more files';
        more.appendChild(moreInfo);
        list.appendChild(more);
      }
      routePanel.appendChild(list);

      const notice = document.createElement('p');
      notice.className = 'route-panel__error';
      notice.textContent = 'These files are different formats. Drop one format at a time so every file goes to the right converter.';
      routePanel.appendChild(notice);

      const clearWrap = document.createElement('div');
      clearWrap.className = 'route-clear-wrap';
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn btn--secondary route-clear-btn';
      clearBtn.textContent = 'Remove all files';
      clearBtn.addEventListener('click', clearDroppedFiles);
      clearWrap.appendChild(clearBtn);
      routePanel.appendChild(clearWrap);
      return;
    }

    if (known.length === 0) {
      const typeInfo = await identifyFileType(files[0]);
      if (token !== selectionToken) return;
      if (typeInfo) {
        showFileTypeInfo(files[0], typeInfo);
      } else {
        routePanel.innerHTML = '<p class="route-panel__error">Could not identify this file type. Try dropping your files on a specific converter below.</p>';
      }
      return;
    }

    const counts = {};
    for (const d of known) {
      counts[d.mime] = (counts[d.mime] || 0) + 1;
    }
    const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    const dominantInfo = known.find(d => d.mime === dominant);
    const routes = ROUTES[dominant];

    if (!routes) {
      const typeInfo = await identifyFileType(files[0]);
      if (token !== selectionToken) return;
      if (typeInfo) {
        showFileTypeInfo(files[0], typeInfo);
      } else {
        routePanel.innerHTML = '<p class="route-panel__error">Unsupported format. Try a specific converter below.</p>';
      }
      return;
    }

    const isSingle = files.length === 1;
    const isImage = dominant.startsWith('image/');
    const isVideo = dominant.startsWith('video/');
    const isPdf = dominant === 'application/pdf';
    const conversions = routes.filter(r => r.label.startsWith('Convert to'));
    const tools = routes.filter(r => !r.label.startsWith('Convert to'));

    // Build DOM. Every file in this batch was detected as one format (mixed
    // batches returned above), so publish it for high-value-landing.js instead
    // of letting it re-derive the format from file names.
    routePanel.dataset.detectedExt = dominantInfo.ext;
    routePanel.innerHTML = '';

    // Dismiss button
    const dismissBtn = document.createElement('button');
    dismissBtn.className = 'route-dismiss';
    dismissBtn.setAttribute('aria-label', isSingle ? 'Remove file' : 'Remove all files');
    dismissBtn.innerHTML = '&#215;';
    dismissBtn.addEventListener('click', clearDroppedFiles);
    routePanel.appendChild(dismissBtn);

    // File info section
    let inlineMetaEl = null;

    if (isSingle) {
      // Shared single-file layout for consistency across all file types
      const row = document.createElement('div');
      row.className = 'route-preview-row route-preview-row--single';

      const previewDiv = document.createElement('div');
      previewDiv.className = 'route-preview route-preview--single';

      if (isImage) {
        const img = document.createElement('img');
        const blobUrl = URL.createObjectURL(files[0]);
        prevBlobUrls.push(blobUrl);
        img.src = blobUrl;
        img.className = 'route-preview-img';
        img.alt = files[0].name;
        previewDiv.appendChild(img);
      } else if (isVideo) {
        previewDiv.classList.add('route-preview--video');
        const filmstrip = document.createElement('div');
        filmstrip.className = 'route-filmstrip';
        previewDiv.appendChild(filmstrip);
        extractVideoFrames(files[0], filmstrip, 4).then(() => {
          if (filmstrip.childElementCount === 0) {
            filmstrip.replaceWith(makeFileTile(files[0], dominant, 'route-preview-tile'));
          }
        });
      } else if (isPdf) {
        renderPdfPreview(files[0], previewDiv);
      } else {
        previewDiv.appendChild(makeFileTile(files[0], dominant, 'route-preview-tile'));
      }

      row.appendChild(previewDiv);

      const detCol = document.createElement('div');
      detCol.className = 'route-file-details-col';

      const nameEl = document.createElement('div');
      nameEl.className = 'route-file-name';
      nameEl.textContent = files[0].name;
      detCol.appendChild(nameEl);

      const metaEl = document.createElement('div');
      metaEl.className = 'route-file-meta';
      metaEl.innerHTML = formatSize(files[0].size) + ' &middot; <span class="route-format-badge">' + esc(dominantInfo.label) + '</span>';
      detCol.appendChild(metaEl);

      inlineMetaEl = document.createElement('div');
      inlineMetaEl.className = 'route-inline-meta';
      detCol.appendChild(inlineMetaEl);

      row.appendChild(detCol);
      routePanel.appendChild(row);
    } else {
      // Multi-file: always show compact thumbnails/tiles
      const info = document.createElement('div');
      info.className = 'route-file-info';

      const grid = document.createElement('div');
      grid.className = 'route-thumb-grid';
      const show = Math.min(files.length, 6);
      for (let i = 0; i < show; i++) {
        const thumb = document.createElement('div');
        thumb.className = 'route-thumb';
        if (isImage) {
          const img = document.createElement('img');
          const blobUrl = URL.createObjectURL(files[i]);
          prevBlobUrls.push(blobUrl);
          img.src = blobUrl;
          img.alt = files[i].name;
          thumb.appendChild(img);
        } else {
          thumb.classList.add('route-thumb--file');
          thumb.appendChild(makeFileTile(files[i], dominant, 'route-thumb-tile'));
        }
        grid.appendChild(thumb);
      }
      if (files.length > 6) {
        const more = document.createElement('div');
        more.className = 'route-thumb route-thumb--more';
        more.textContent = '+' + (files.length - 6);
        grid.appendChild(more);
      }
      info.appendChild(grid);

      const det = document.createElement('div');
      det.className = 'route-file-details';
      const nameEl = document.createElement('div');
      nameEl.className = 'route-file-name';
      nameEl.textContent = files.length + ' ' + dominantInfo.label + ' files';
      det.appendChild(nameEl);
      const totalSize = files.reduce((s, f) => s + f.size, 0);
      const metaEl = document.createElement('div');
      metaEl.className = 'route-file-meta';
      metaEl.textContent = formatSize(totalSize) + ' total';
      det.appendChild(metaEl);
      info.appendChild(det);
      routePanel.appendChild(info);

      const clearWrap = document.createElement('div');
      clearWrap.className = 'route-clear-wrap';
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn btn--secondary route-clear-btn';
      clearBtn.textContent = 'Remove all files';
      clearBtn.addEventListener('click', clearDroppedFiles);
      clearWrap.appendChild(clearBtn);
      routePanel.appendChild(clearWrap);
    }

    // Async metadata fill-in + expandable chevron
    if (isSingle && inlineMetaEl) {
      const metaFile = files[0], metaMime = dominant;
      const chevron = document.createElement('span');
      chevron.className = 'route-meta-chevron';
      chevron.textContent = '\u25b8';

      const displayParts = [];
      const addPart = (part) => {
        if (!part || typeof part !== 'string' || displayParts.includes(part)) return;
        displayParts.push(part);
        refreshLine();
      };
      const refreshLine = () => {
        inlineMetaEl.textContent = displayParts.length > 0
          ? displayParts.join(' \u00b7 ')
          : 'Metadata';
        inlineMetaEl.appendChild(chevron);
      };
      inlineMetaEl.classList.add('route-inline-meta--expandable');
      inlineMetaEl.setAttribute('role', 'button');
      inlineMetaEl.setAttribute('tabindex', '0');
      inlineMetaEl.setAttribute('aria-expanded', 'false');
      inlineMetaEl.addEventListener('click', () => {
        runInlineMetadata(metaFile, metaMime, inlineMetaEl, chevron);
      });
      inlineMetaEl.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        runInlineMetadata(metaFile, metaMime, inlineMetaEl, chevron);
      });
      refreshLine();

      getMediaMeta(metaFile, metaMime).then(async (parts) => {
        parts.filter(p => typeof p === 'string').forEach(addPart);

        // For video: enhance with FPS + GPS from mediainfo (slower, WASM)
        if (parts._videoFile) {
          try {
            const { readVideoMetadata } = await import('./vidmeta-engine.js');
            const md = await readVideoMetadata(parts._videoFile);
            const fps = md.video?.['Frame Rate'] || md._tracks?.video?.FrameRate_String || md._tracks?.video?.FrameRate;
            if (fps) addPart(typeof fps === 'string' ? fps : String(fps) + ' fps');
            const gps = extractVideoGps(md._tracks?.general);
            if (gps) {
              const { nearestCity } = await import('./cities-geo.js');
              const loc = nearestCity(gps.lat, gps.lon);
              if (loc) {
                const place = loc.region
                  ? loc.city + ', ' + loc.region + ', ' + loc.country
                  : loc.city + ', ' + loc.country;
                addPart(loc.distance < 10 ? place : 'near ' + place);
              }
            }
          } catch { /* mediainfo enhancement is non-fatal */ }
        }
      });
    }

    // Async classification tooltip on format badge
    const badge = routePanel.querySelector('.route-format-badge');
    if (badge) {
      getClassificationTooltip(dominantInfo.ext).then(tip => {
        if (tip) badge.title = tip;
      });
    }

    // Route buttons
    if (conversions.length > 0) {
      const sec = document.createElement('div');
      sec.className = 'route-section';
      const label = document.createElement('div');
      label.className = 'route-section-label';
      label.textContent = 'Convert to';
      sec.appendChild(label);
      for (const r of conversions) {
        const btn = document.createElement('button');
        btn.className = 'route-option';
        btn.dataset.href = r.href;
        btn.textContent = r.label.replace('Convert to ', '');
        sec.appendChild(btn);
      }
      routePanel.appendChild(sec);
    }

    if (tools.length > 0) {
      const sec = document.createElement('div');
      sec.className = 'route-section';
      const label = document.createElement('div');
      label.className = 'route-section-label';
      label.textContent = 'Tools';
      sec.appendChild(label);
      for (const r of tools) {
        const btn = document.createElement('button');
        btn.className = 'route-option';
        btn.dataset.href = r.href;
        btn.textContent = r.label === 'View Metadata' ? 'View Full Metadata' : r.label;
        sec.appendChild(btn);
      }
      routePanel.appendChild(sec);
    }

    routePanel.querySelectorAll('.route-option').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (isSingle && btn.dataset.href === '/pdf-ocr') {
          runInlineOcr(files[0], routePanel, clearDroppedFiles);
          return;
        }
        const resolved = isSingle ? resolveEngine(dominant, btn.dataset.href) : null;
        if (resolved) {
          runInlineConversion(files[0], dominant, resolved, routePanel, clearDroppedFiles);
        } else {
          const token = selectionToken;
          btn.textContent = 'Loading...';
          btn.disabled = true;
          await storePendingFiles(files, btn.dataset.href);
          // A new drop or a dismissal while the write was in flight means these
          // files are not what the user wants any more. Navigating would carry
          // the old selection, and leaving the rows behind would hand them to
          // whichever page loads next, so drop them instead.
          if (token !== selectionToken) {
            await clearPendingFiles();
            return;
          }
          window.location.href = btn.dataset.href;
        }
      });
    });
  }
}
