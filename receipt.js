const API_BASE = 'https://brewpage.app';
const APP_NAME = 'christmas-invite';
const ADMIN_SESSION_KEY = 'christmas-invite-admin-key-v1';
const ADMIN_CACHE_PREFIX = 'christmas-invite-admin-cache-v1:';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const dom = {
  lockedView: $('#lockedView'),
  appView: $('#appView'),
  totalCount: $('#totalCount'),
  acceptedCount: $('#acceptedCount'),
  declinedCount: $('#declinedCount'),
  lastUpdated: $('#lastUpdated'),
  statusText: $('#statusText'),
  adminState: $('#adminState'),
  retryBtn: $('#retryBtn'),
  refreshBtn: $('#refreshBtn'),
  exportBtn: $('#exportBtn'),
  emptyState: $('#emptyState'),
  receiptList: $('#receiptList'),
  syncState: $('#syncState'),
  syncStateText: $('#syncStateText'),
  toast: $('#toast'),
};

let credential = null;
let receipts = [];
let loading = false;
let toastTimer = 0;
let refreshTimer = 0;

function cleanText(value, max = 500) {
  return typeof value === 'string' ? value.replace(/\r/g, '').slice(0, max).trim() : '';
}

function cleanList(value, max = 3) {
  return Array.isArray(value) ? value.map((item) => cleanText(item, 80)).filter(Boolean).slice(0, max) : [];
}

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function validCredential(value) {
  return Boolean(
    value &&
      value.app === APP_NAME &&
      typeof value.ns === 'string' &&
      /^[a-z0-9-]{1,64}$/.test(value.ns) &&
      typeof value.tok === 'string' &&
      value.tok.length >= 16 &&
      typeof value.sk === 'string' &&
      value.sk.length >= 80
  );
}

function readCredential() {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const payload = hash.get('admin');
  if (payload) {
    try {
      const candidate = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
      if (validCredential(candidate)) {
        const clean = { app: APP_NAME, ns: candidate.ns, tok: candidate.tok, sk: candidate.sk };
        sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(clean));
        history.replaceState(null, '', location.pathname + location.search);
        return clean;
      }
    } catch {
      /* fall through to the session copy / locked view */
    }
  }
  try {
    const stored = JSON.parse(sessionStorage.getItem(ADMIN_SESSION_KEY) || 'null');
    return validCredential(stored) ? stored : null;
  } catch {
    return null;
  }
}

function toast(message) {
  dom.toast.textContent = message;
  dom.toast.classList.add('is-show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => dom.toast.classList.remove('is-show'), 2600);
}

function setSync(state, text) {
  dom.syncState.dataset.state = state;
  dom.syncStateText.textContent = text;
}

function statusMessage(text, error = false, withRetry = false) {
  dom.statusText.textContent = text;
  dom.adminState.classList.toggle('is-error', error);
  dom.retryBtn.hidden = !withRetry;
}

function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function formatNow() {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date());
}

function cacheKey() {
  return `${ADMIN_CACHE_PREFIX}${credential.ns}`;
}

function readCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(cacheKey()) || '[]');
    return Array.isArray(raw) ? raw.filter((entry) => entry && entry.id && entry.receivedAt && entry.answer) : [];
  } catch {
    return [];
  }
}

function writeCache(items) {
  try {
    localStorage.setItem(cacheKey(), JSON.stringify(items));
  } catch {
    /* private browsing can make localStorage unavailable */
  }
}

async function decryptEnvelope(envelope, secretKey) {
  if (!window.crypto?.subtle) throw new Error('crypto unavailable');
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    decodeBase64Url(secretKey),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey']
  );
  const ephemeral = await crypto.subtle.importKey(
    'spki',
    decodeBase64Url(envelope.epk),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'ECDH', public: ephemeral },
    privateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decodeBase64Url(envelope.iv) },
    key,
    decodeBase64Url(envelope.ct)
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
}

function sanitizeReceipt(plain, content, doc) {
  if (!plain || (plain.answer !== 'accepted' && plain.answer !== 'declined')) return null;
  const accepted = plain.answer === 'accepted';
  const receivedAt = cleanText(content.sentAt || doc.createdAt, 60);
  const receiptNo = cleanText(content.receiptNo, 32) || cleanText(plain.receiptNo, 32) || '—';
  return {
    id: String(doc.id),
    receiptNo,
    answer: plain.answer,
    receivedAt,
    wish: cleanText(plain.wish, 120),
    timeLabel: accepted ? cleanText(plain.timeLabel, 20) : '',
    timeNote: accepted ? cleanText(plain.timeNote, 40) : '',
    activityLabels: accepted ? cleanList(plain.activityLabels, 3) : [],
    foodLabels: accepted ? cleanList(plain.foodLabels, 3) : [],
    extraLabel: accepted ? cleanText(plain.extraLabel, 80) : '',
    codeLabel: accepted ? cleanText(plain.codeLabel, 80) : '',
    note: accepted ? cleanText(plain.note, 240) : '',
  };
}

async function fetchCloudReceipts() {
  const response = await fetch(
    `${API_BASE}/api/json?ns=${encodeURIComponent(credential.ns)}`,
    {
      headers: { 'X-Owner-Token': credential.tok },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    }
  );
  if (!response.ok) throw new Error(`inbox ${response.status}`);
  const docs = await response.json();
  const result = [];
  let skipped = 0;

  for (const doc of Array.isArray(docs) ? docs : []) {
    try {
      const content = typeof doc.content === 'string' ? JSON.parse(doc.content) : doc.content;
      if (!content || content.app !== APP_NAME || content.kind !== 'receipt' || !content.env) continue;
      const plain = await decryptEnvelope(content.env, credential.sk);
      const receipt = sanitizeReceipt(plain, content, doc);
      if (receipt) result.push(receipt);
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  return { result, skipped };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function addRow(list, label, value, note = '') {
  if (!value) return;
  const row = el('div', 'receipt__row');
  const dt = el('dt', '', label);
  const dd = el('dd', '', value);
  if (note) dd.append(el('small', '', note));
  row.append(dt, dd);
  list.append(row);
}

function addChipsRow(list, label, values) {
  if (!values.length) return;
  const row = el('div', 'receipt__row');
  const dt = el('dt', '', label);
  const dd = el('dd', '');
  const chips = el('span', 'receipt__chips');
  for (const value of values) chips.append(el('span', 'receipt__chip', value));
  dd.append(chips);
  row.append(dt, dd);
  list.append(row);
}

function receiptMarkup(entry) {
  const article = el('article', 'receipt');
  article.dataset.answer = entry.answer;
  article.dataset.id = entry.id;
  const inner = el('div', 'receipt__inner');
  const top = el('header', 'receipt__top');
  top.append(el('span', '', `RECEIPT · NO. ${entry.receiptNo}`));
  const when = formatWhen(entry.receivedAt);
  top.append(el('span', '', when ? `${when} 收到` : '收到时间未知'));
  inner.append(top);

  const body = el('div', 'receipt__body');
  body.append(el('p', 'receipt__kicker', 'MIRABELLE 的回执'));
  body.append(el('h2', 'receipt__answer', entry.answer === 'accepted' ? '可以，一起去。' : '这次先不了。'));
  body.append(
    el(
      'p',
      'receipt__line',
      entry.answer === 'accepted'
        ? '她接受了元旦的邀请。下面是她想和你一起过的样子。'
        : '她认真回答了。谢谢你好好问，也谢谢她把话说清楚。'
    )
  );

  if (entry.answer === 'accepted') {
    const details = el('dl', 'receipt__details');
    addRow(details, '时间', entry.timeLabel, entry.timeNote);
    addChipsRow(details, '想一起做', entry.activityLabels);
    addChipsRow(details, '想吃什么', entry.foodLabels);
    addRow(details, '吃完饭', entry.extraLabel);
    addRow(details, '接头暗号', entry.codeLabel);
    addRow(details, '想说的', entry.note);
    addRow(details, '心愿', entry.wish);
    body.append(details);
  } else if (entry.wish) {
    const quote = el('div', 'receipt__quote');
    quote.append(el('small', '', '她的心愿'));
    quote.append(document.createTextNode(entry.wish));
    body.append(quote);
  }
  inner.append(body);

  const foot = el('footer', 'receipt__foot');
  foot.append(el('p', 'receipt__signature', 'mirabelle'));
  const actions = el('div', 'receipt__actions');
  const copyBtn = el('button', 'mini-btn', '复制摘要');
  copyBtn.type = 'button';
  copyBtn.dataset.action = 'copy';
  const delBtn = el('button', 'mini-btn mini-btn--danger', '删除');
  delBtn.type = 'button';
  delBtn.dataset.action = 'delete';
  actions.append(copyBtn, delBtn);
  foot.append(actions);
  inner.append(foot);
  article.append(inner);
  return article;
}

function summaryText(entry) {
  const lines = [`mirabelle 的回执 · ${entry.receiptNo}`];
  lines.push(entry.answer === 'accepted' ? '可以，一起去。' : '这次先不了。');
  if (entry.answer === 'accepted') {
    if (entry.timeLabel) lines.push(`时间：${entry.timeLabel}${entry.timeNote ? `（${entry.timeNote}）` : ''}`);
    if (entry.activityLabels.length) lines.push(`想一起做：${entry.activityLabels.join('、')}`);
    if (entry.foodLabels.length) lines.push(`想吃什么：${entry.foodLabels.join('、')}`);
    if (entry.extraLabel) lines.push(`吃完饭：${entry.extraLabel}`);
    if (entry.codeLabel) lines.push(`接头暗号：${entry.codeLabel}`);
    if (entry.note) lines.push(`想说的：${entry.note}`);
  }
  if (entry.wish) lines.push(`心愿：${entry.wish}`);
  return lines.join('\n');
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) throw new Error('copy failed');
}

async function deleteReceipt(entry) {
  if (!window.confirm('把这张回执从云端和这台设备的缓存里删掉？删掉之后就不能恢复了。')) return;
  try {
    const response = await fetch(
      `${API_BASE}/api/json/${encodeURIComponent(credential.ns)}/${encodeURIComponent(entry.id)}`,
      {
        method: 'DELETE',
        headers: { 'X-Owner-Token': credential.tok },
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      }
    );
    if (!response.ok) throw new Error(`delete ${response.status}`);
    receipts = receipts.filter((item) => item.id !== entry.id);
    writeCache(receipts);
    render();
    dom.lastUpdated.textContent = `刚刚同步 · ${formatNow()}`;
    statusMessage(
      receipts.length
        ? `已连接。共收到 ${receipts.length} 张回执。`
        : '已连接。还没有回执。'
    );
    toast('这张回执已经删除了。');
  } catch {
    toast('没能删掉，可能是网络慢了一点。稍后再试。');
  }
}

function render() {
  const total = receipts.length;
  const accepted = receipts.filter((entry) => entry.answer === 'accepted').length;
  const declined = receipts.filter((entry) => entry.answer === 'declined').length;
  dom.totalCount.textContent = String(total);
  dom.acceptedCount.textContent = String(accepted);
  dom.declinedCount.textContent = String(declined);
  dom.emptyState.hidden = total > 0;
  dom.exportBtn.disabled = total === 0;

  const list = document.createDocumentFragment();
  for (const entry of receipts) list.append(receiptMarkup(entry));
  dom.receiptList.replaceChildren(list);
}

function sortReceipts(items) {
  return [...items].sort((a, b) => {
    const at = new Date(a.receivedAt || 0).getTime() || 0;
    const bt = new Date(b.receivedAt || 0).getTime() || 0;
    return bt - at;
  });
}

function applyReceipts(items) {
  receipts = sortReceipts(items.filter((entry) => entry && entry.id && entry.answer));
  dom.lastUpdated.textContent = `刚刚同步 · ${formatNow()}`;
  render();
}

async function loadReceipts({ quiet = false } = {}) {
  if (!credential || loading) return;
  loading = true;
  dom.refreshBtn.disabled = true;
  dom.retryBtn.hidden = true;
  if (!quiet) {
    dom.adminState.classList.remove('is-error');
    statusMessage('正在读取回执…');
  }
  try {
    const { result, skipped } = await fetchCloudReceipts();
    applyReceipts(result);
    writeCache(receipts);
    setSync('live', '云端已连接');
    const skippedNote = skipped ? ` · ${skipped} 条无法解密已跳过` : '';
    statusMessage(
      receipts.length
        ? `已连接。共收到 ${receipts.length} 张回执${skippedNote}。`
        : `已连接。还没有回执${skippedNote}。`
    );
  } catch {
    const cached = readCache();
    if (cached.length) {
      applyReceipts(cached);
      setSync('cached', '云端没连上 · 先看缓存');
      statusMessage('云端暂时没连上，下面是你上次同步到的回执。', true, true);
    } else {
      setSync('error', '云端没连上');
      statusMessage('暂时连不上回执簿。确认网络后再试一次。', true, true);
    }
  } finally {
    loading = false;
    dom.refreshBtn.disabled = false;
  }
}

function exportBackup() {
  if (!receipts.length) return;
  const data = {
    exportedAt: new Date().toISOString(),
    app: APP_NAME,
    namespace: credential.ns,
    receipts,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `christmas-receipts-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('备份已经导出。好好收着它。');
}

function bindEvents() {
  dom.refreshBtn.addEventListener('click', () => void loadReceipts());
  dom.retryBtn.addEventListener('click', () => void loadReceipts());
  dom.exportBtn.addEventListener('click', exportBackup);

  dom.receiptList.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const article = button.closest('.receipt');
    const entry = receipts.find((item) => item.id === article?.dataset.id);
    if (!entry) return;
    if (button.dataset.action === 'copy') {
      try {
        await copyText(summaryText(entry));
        toast('摘要已经复制了。');
      } catch {
        toast('没能复制。可以手动选中文字。');
      }
    } else if (button.dataset.action === 'delete') {
      await deleteReceipt(entry);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void loadReceipts({ quiet: true });
  });
}

function start() {
  credential = readCredential();
  if (!credential) {
    dom.lockedView.hidden = false;
    dom.appView.hidden = true;
    dom.refreshBtn.hidden = true;
    dom.exportBtn.hidden = true;
    dom.syncState.hidden = true;
    return;
  }
  dom.appView.hidden = false;
  dom.lockedView.hidden = true;
  dom.refreshBtn.disabled = false;
  setSync('idle', '正在连接…');
  bindEvents();
  applyReceipts(readCache());
  void loadReceipts();
  refreshTimer = window.setInterval(() => {
    if (!document.hidden) void loadReceipts({ quiet: true });
  }, 30000);
}

start();
