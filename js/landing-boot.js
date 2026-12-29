import { applyPageUX } from './ux-page.js';
import { initSmartDrop } from './smart-drop.js';
import { enhanceLanding } from './high-value-landing.js';
import { initLandingFileWorkspace } from './landing-file-workspace.js';
import { proIsLive } from './pro-config.js';

// The extended file-signature catalog is imported reference data and includes a
// handful of historical vendor-name typos. Keep detection data untouched while
// normalizing those strings anywhere the picker presents them to users.
const PICKER_COPY_FIXES = [
  ['CANNON EOS JPEG FILE', 'CANON EOS JPEG FILE'],
  ['Symantex Ghost image file', 'Symantec Ghost image file'],
  ['Quatro Pro for Windows 7.0', 'Quattro Pro for Windows 7.0'],
  ['ZoneAlam data file', 'ZoneAlarm data file'],
];

function correctPickerCopy(value) {
  return PICKER_COPY_FIXES.reduce((text, [wrong, right]) => text.replaceAll(wrong, right), value || '');
}

function normalizePickerCopy(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const corrected = correctPickerCopy(node.nodeValue);
    if (corrected !== node.nodeValue) node.nodeValue = corrected;
  }
  root.querySelectorAll('[title]').forEach((element) => {
    const corrected = correctPickerCopy(element.getAttribute('title'));
    if (corrected !== element.getAttribute('title')) element.setAttribute('title', corrected);
  });
}

const pickerPanel = document.getElementById('route-panel');
if (pickerPanel) {
  new MutationObserver(() => normalizePickerCopy(pickerPanel))
    .observe(pickerPanel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title'] });
}

initSmartDrop();
enhanceLanding();
initLandingFileWorkspace();

// Paid tier, off unless pro-config.js is switched on: the checkout sends the
// buyer back here with their licence key in the URL fragment.
if (proIsLive()) {
  import('./pro-ui.js').then(m => m.activateFromUrl()).catch(() => {});
}

// FAQ accordion
document.querySelectorAll('.faq-question').forEach(btn => {
  btn.addEventListener('click', () => {
    const item = btn.parentElement;
    const answer = item.querySelector('.faq-answer');
    const isOpen = item.classList.contains('open');
    document.querySelectorAll('.faq-item.open').forEach(el => {
      el.classList.remove('open');
      const a = el.querySelector('.faq-answer');
      if (a) a.style.maxHeight = null;
    });
    if (!isOpen && answer) { item.classList.add('open'); if (answer.scrollHeight) answer.style.maxHeight = answer.scrollHeight + 'px'; }
  });
});

applyPageUX({
  dropZoneSelector: '#smart-drop',
  fileInputSelector: '#smart-file-input',
});

const SEARCH_FILLER_WORDS = new Set([
  'convert', 'converter', 'converters', 'conversion', 'conversions',
  'file', 'files', 'to', 'into',
]);

function normalizeSearchText(value) {
  return value
    .toLowerCase()
    .replace(/\bjpeg\b/g, 'jpg')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function searchTerms(value) {
  return normalizeSearchText(value)
    .split(/\s+/)
    .filter(term => term && !SEARCH_FILLER_WORDS.has(term));
}

function textMatchesTerms(text, terms) {
  const searchable = normalizeSearchText(text);
  return terms.every(term => searchable.includes(term));
}

function directionalSearchParts(query) {
  return query.match(/^(?:convert\s+)?(.+?)\s+(?:to|into)\s+(.+)$/i)
    || query.match(/^(?:convert\s+)?(.+?)\s*(?:→|->)\s*(.+)$/i);
}

function rowMatchesToolsQuery(row, query) {
  if (!query) return true;

  const directional = directionalSearchParts(query);
  if (directional) {
    const sourceTerms = searchTerms(directional[1]);
    const targetTerms = searchTerms(directional[2]);
    // "files to png" carries no usable source, so fall back to the plain
    // search rather than matching nothing.
    if (sourceTerms.length === 0 && targetTerms.length === 0) return true;

    const sourceText = row.querySelector('.convert-source')?.textContent || '';
    // A <from>-to-<to> href also names the SOURCE format, so matching target
    // terms against the whole href makes "png to png" match the PNG row. Task
    // routes (/create-zip, /pdf-ocr) carry no "-to-" and are used whole.
    const targetText = Array.from(row.querySelectorAll('.tool-link'))
      .map(link => {
        const href = link.getAttribute('href') || '';
        const sep = href.lastIndexOf('-to-');
        return `${link.textContent || ''} ${sep === -1 ? href : href.slice(sep + 4)}`;
      })
      .join(' ');
    return textMatchesTerms(sourceText, sourceTerms)
      && textMatchesTerms(targetText, targetTerms);
  }

  const terms = searchTerms(query);
  // A query that is only filler ("convert", "files") narrows nothing, so it
  // must not hide every tool.
  if (terms.length === 0) return true;
  const searchableText = `${row.textContent || ''} ${Array.from(row.querySelectorAll('a'))
    .map(link => link.getAttribute('href') || '')
    .join(' ')}`;
  return textMatchesTerms(searchableText, terms);
}

const toolsFilterInput = document.getElementById('tools-filter');
const toolsFilterSummary = document.getElementById('tools-filter-summary');
if (toolsFilterInput) {
  const rows = Array.from(document.querySelectorAll('.convert-row'));
  const groups = Array.from(document.querySelectorAll('.convert-group'));
  // Count distinct destinations, not rows: one row (e.g. "MP4 →") holds many tools.
  const totalTools = new Set(Array.from(document.querySelectorAll('.convert-row .tool-link'))
    .map(link => link.getAttribute('href'))).size;

  const updateToolsFilter = () => {
    const query = toolsFilterInput.value.trim();
    const visibleTools = new Set();

    rows.forEach((row) => {
      const match = rowMatchesToolsQuery(row, query);
      row.style.display = match ? '' : 'none';
      if (match) row.querySelectorAll('.tool-link').forEach(link => visibleTools.add(link.getAttribute('href')));
    });

    groups.forEach((group) => {
      let next = group.nextElementSibling;
      let hasVisibleRow = false;
      while (next && !next.classList.contains('convert-group')) {
        if (next.classList.contains('convert-row') && next.style.display !== 'none') {
          hasVisibleRow = true;
          break;
        }
        next = next.nextElementSibling;
      }
      group.style.display = hasVisibleRow ? '' : 'none';
    });

    if (toolsFilterSummary) {
      const countText = n => `${n} tool${n === 1 ? '' : 's'}`;
      if (!query) {
        toolsFilterSummary.textContent = countText(totalTools);
      } else if (visibleTools.size === 0) {
        toolsFilterSummary.textContent = 'No matching tools. Try a format like PNG or a task like compress.';
      } else {
        toolsFilterSummary.textContent = `${countText(visibleTools.size)} shown`;
      }
    }
  };

  toolsFilterInput.addEventListener('input', updateToolsFilter);
  updateToolsFilter();
}
