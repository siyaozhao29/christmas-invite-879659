import { SITE_CONFIG } from './site-config.js';
import {
  APP,
  VERSION,
  STORAGE_KEY,
  ALL_OPTION_GROUPS,
  TIMES,
  ACTIVITIES,
  FOODS,
  EXTRAS,
  CODES,
  findOption,
  cleanList,
  encodeBase64Url,
  decodeBase64Url,
  formatDateTime,
  getReceiverName,
} from './shared.js';

const API_BASE = 'https://brewpage.app';
const INBOX_TTL_DAYS = 30;
const REDUCE = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const HINT_DEFAULT = '点「行，一起去！」，时间、玩什么、吃什么，全归你挑。点「这次先不了」……它的腿可能不太好使。';
const HINT_AFTER_DODGE = '它跑了。要是真的不想去，下面那句“认真说不去”可以直接告诉我。';
const DODGE_LINES = [
  HINT_AFTER_DODGE,
  '它又躲开了。看来这按钮是真的不想被按到。',
  '它好像很执着。行吧，下面那句认真说不去的话，我会好好听。',
];
const TREE_POKE_LINES = [
  '别戳了，花粉过敏。',
  '再戳一下，我就把你偷偷许的愿望念出来。',
  '轻点。这棵树身价不高，但很要面子。',
  '它说：圣诞老人欠你的礼物，我先替他记着。',
  '别急，灯管还没热完，饭票也还没点完。',
  '你再戳，它就要给你表演一个当场装死。',
];
const TREE_MOODS = [
  '它说：今天心情不错，适合答应一顿饭。',
  '它说：小灯很精神，建议你也一样。',
  '它说：有点想下班，但你的愿望还没来。',
  '它说：刚被夸“有品位”，决定多亮一会儿。',
];
const DICE_STEP_HINTS = [
  '',
  '时间没想法？把锅甩给骰子。',
  '想一起做什么，让骰子交个差。',
  '吃什么，也可以不靠脑子。',
  '最后一点心思，骰子替你垫个底。',
];

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const pause = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
const prefersStill = () => REDUCE;

const dom = {};
let state = freshState();
let revealObserver = null;
let headerFrame = 0;
let snowFrame = 0;
let snowFade = 0;
let snowOn = !REDUCE;
let musicWanted = false;
let musicBusy = false;
let musicVolumeTimer = 0;
let flowBusy = false;
let dodgeAttempts = 0;
let savedDeclineText = '';
let savedSubmitHtml = '';
let treePokeIndex = 0;
let treeMoodIndex = 0;

function freshState() {
  return {
    opened: [],
    wish: '',
    wishDone: false,
    answer: null,
    step: 1,
    time: '',
    activities: [],
    foods: [],
    extra: '',
    code: '',
    note: '',
    submitted: false,
    receiptNo: '',
    submittedAt: '',
  };
}

function cacheDom() {
  dom.head = $('.site-head');
  dom.musicToggle = $('#musicToggle');
  dom.musicLabel = $('#musicLabel');
  dom.music = $('#pageMusic');
  dom.doors = $('#doors');
  dom.doorButtons = $$('.door');
  dom.treeStage = $('#treeStage');
  dom.treeVisual = $('#treeVisual');
  dom.treeSparkles = $('#treeSparkles');
  dom.treeSets = $$('.tree-set');
  dom.treeStar = $('#treeStar');
  dom.treeCount = $('#treeCount');
  dom.treeProgressLabel = $('#treeProgressLabel');
  dom.treePoke = $('#treePoke');
  dom.treeMood = $('#treeMood');
  dom.treeSassBubble = $('#treeSassBubble');
  dom.doorsDone = $('#doorsDone');
  dom.doorsDoneText = $('#doorsDoneText');
  dom.doorsDoneLink = $('#doorsDoneLink');
  dom.wish = $('#wish');
  dom.wishForm = $('#wishForm');
  dom.wishInput = $('#wishInput');
  dom.wishCount = $('#wishCount');
  dom.wishError = $('#wishError');
  dom.wishDone = $('#wishDone');
  dom.wishQuote = $('#wishQuote');
  dom.wishEdit = $('#wishEdit');
  dom.wishSkip = $('.wish-skip');
  dom.invite = $('#invite');
  dom.inviteStart = $('#inviteStart');
  dom.inviteActions = $('#inviteActions');
  dom.inviteAccepted = $('#inviteAccepted');
  dom.acceptBtn = $('#acceptBtn');
  dom.declineBtn = $('#declineBtn');
  dom.honestDecline = $('#honestDecline');
  dom.inviteHint = $('#inviteHint');
  dom.inviteError = $('#inviteError');
  dom.declinedResult = $('#declinedResult');
  dom.changeMind = $('#changeMind');
  dom.declineDialog = $('#declineDialog');
  dom.declineDialogCancel = $('#declineDialogCancel');
  dom.declineDialogConfirm = $('#declineDialogConfirm');
  dom.plan = $('#plan');
  dom.planStart = $('#planStart');
  dom.planForm = $('#planForm');
  dom.planProgress = $$('.plan-progress li');
  dom.planSteps = $$('.plan-step');
  dom.planBack = $('#planBack');
  dom.planNext = $('#planNext');
  dom.planSubmit = $('#planSubmit');
  dom.planError = $('#planError');
  dom.planNote = $('#planNote');
  dom.planToolbar = $('#planToolbar');
  dom.diceBtn = $('#diceBtn');
  dom.diceHint = $('#diceHint');
  dom.reviewSummary = $('#reviewSummary');
  dom.changeAnswer = $('#changeAnswer');
  dom.receiptSent = $('#receiptSent');
  dom.receiptSummary = $('#receiptSummary');
  dom.receiptNo = $('#receiptNo');
  dom.liveRegion = $('#liveRegion');
  dom.snow = $('#snowCanvas');
  dom.heroDoor = $('#heroDoor');
  dom.confettiLayer = $('#confettiLayer');
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function safeString(value, max = 240) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function normalizeList(group, keys, max = 3) {
  let list = cleanList(group, Array.isArray(keys) ? keys : []);
  if (list.includes('trust') && list.length > 1) list = ['trust'];
  return list.slice(0, max);
}

function loadState() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    if (!raw || raw.v !== VERSION) return;
    const next = freshState();
    next.opened = Array.isArray(raw.opened)
      ? [...new Set(raw.opened.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 6))].sort((a, b) => a - b)
      : [];
    next.wish = safeString(raw.wish, 120);
    next.wishDone = Boolean(raw.wishDone && next.wish.trim());
    next.answer = raw.answer === 'accepted' || raw.answer === 'declined' ? raw.answer : null;
    next.step = Number.isInteger(raw.step) ? clamp(raw.step, 1, 5) : 1;
    next.time = findOption('times', raw.time) ? raw.time : '';
    next.activities = normalizeList('activities', raw.activities, 3);
    next.foods = normalizeList('foods', raw.foods, 3);
    next.extra = findOption('extras', raw.extra) ? raw.extra : '';
    next.code = findOption('codes', raw.code) ? raw.code : '';
    next.note = safeString(raw.note, 240);
    next.submitted = Boolean(raw.submitted && next.answer);
    next.receiptNo = safeString(raw.receiptNo, 32);
    next.submittedAt = safeString(raw.submittedAt, 40);
    if (!next.submitted) next.receiptNo = '';
    state = next;
  } catch {
    /* a broken local draft should never block the page */
  }
}

function saveState() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: VERSION, ...state }));
  } catch {
    /* private browsing can make storage unavailable; the page still works */
  }
}

function announce(message) {
  if (!dom.liveRegion) return;
  dom.liveRegion.textContent = '';
  window.setTimeout(() => {
    dom.liveRegion.textContent = message;
  }, 30);
}

function scrollToElement(element, block = 'center') {
  if (!element) return;
  element.scrollIntoView({ behavior: prefersStill() ? 'auto' : 'smooth', block });
}

function scrollToPlanProgress() {
  const target = $('.plan-progress');
  if (!target) return;
  const top = target.getBoundingClientRect().top + window.scrollY - 94;
  window.scrollTo({ top, behavior: prefersStill() ? 'auto' : 'smooth' });
}

/* --------------------------------------------------------------------------
   reveal / header / snow
   -------------------------------------------------------------------------- */
function markRevealed(scope = document) {
  $$('.reveal', scope).forEach((element) => element.classList.add('is-visible'));
}

function initReveal() {
  if (REDUCE || !('IntersectionObserver' in window)) {
    markRevealed();
    return;
  }
  revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        revealObserver.unobserve(entry.target);
      }
    },
    { threshold: 0.06, rootMargin: '0px 0px -7% 0px' }
  );
  $$('.reveal').forEach((element) => revealObserver.observe(element));
}

function updateHeaderTheme() {
  let paper = false;
  for (const id of ['wish', 'plan']) {
    const section = document.getElementById(id);
    if (!section || section.hidden) continue;
    const rect = section.getBoundingClientRect();
    if (rect.top <= 86 && rect.bottom > 86) {
      paper = true;
      break;
    }
  }
  dom.head.classList.toggle('is-light', paper);
}

function scheduleHeaderTheme() {
  if (headerFrame) return;
  headerFrame = window.requestAnimationFrame(() => {
    headerFrame = 0;
    updateHeaderTheme();
  });
}

function initHeaderTheme() {
  window.addEventListener('scroll', scheduleHeaderTheme, { passive: true });
  window.addEventListener('resize', scheduleHeaderTheme);
  scheduleHeaderTheme();
}

function initSnow() {
  const canvas = dom.snow;
  const context = canvas?.getContext('2d');
  if (!canvas || !context || REDUCE) return;

  let width = 0;
  let height = 0;
  let flakes = [];
  let last = 0;
  let resizing = 0;

  function makeFlake(randomY = true) {
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -12,
      r: Math.random() * 1.8 + 0.55,
      speed: Math.random() * 19 + 9,
      drift: Math.random() * 9 - 4.5,
      phase: Math.random() * Math.PI * 2,
      wobble: Math.random() * 0.7 + 0.25,
      alpha: Math.random() * 0.48 + 0.22,
    };
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = width < 640 ? 34 : Math.min(96, Math.round((width * height) / 14500));
    flakes = Array.from({ length: count }, () => makeFlake(true));
  }

  function draw(timestamp) {
    snowFrame = 0;
    if (!snowOn) return;
    if (!last) last = timestamp;
    const delta = Math.min(40, timestamp - last) / 1000;
    last = timestamp;
    context.clearRect(0, 0, width, height);
    const seconds = timestamp / 1000;
    for (const flake of flakes) {
      flake.y += flake.speed * delta;
      flake.x += (flake.drift + Math.sin(seconds * flake.wobble + flake.phase) * 5.5) * delta;
      if (flake.y > height + 14) {
        Object.assign(flake, makeFlake(false));
        flake.y = -12;
        flake.x = Math.random() * width;
      }
      if (flake.x < -14) flake.x = width + 10;
      if (flake.x > width + 14) flake.x = -10;
      context.beginPath();
      context.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
      context.fillStyle = `rgba(255, 244, 218, ${flake.alpha})`;
      context.fill();
    }
    snowFrame = window.requestAnimationFrame(draw);
  }

  function start() {
    if (snowFrame || document.hidden) return;
    last = 0;
    snowFrame = window.requestAnimationFrame(draw);
  }

  function stop() {
    if (snowFrame) window.cancelAnimationFrame(snowFrame);
    snowFrame = 0;
  }

  resize();
  start();

  window.addEventListener('resize', () => {
    window.clearTimeout(resizing);
    resizing = window.setTimeout(resize, 160);
  });
  document.addEventListener('visibilitychange', () => {
    snowOn = !document.hidden && !REDUCE;
    if (document.hidden) stop();
    else start();
  });
}

/* --------------------------------------------------------------------------
   tree: sparkles, sass, and small celebrations
   -------------------------------------------------------------------------- */
function initTreeSparkles() {
  const canvas = dom.treeSparkles;
  const context = canvas?.getContext('2d');
  if (!canvas || !context || REDUCE) return;

  let width = 0;
  let height = 0;
  let particles = [];
  let frame = 0;
  let resizeFrame = 0;
  const pointer = { x: 0, y: 0, active: false };

  function makeParticle() {
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() * 1.3 + 0.45,
      phase: Math.random() * Math.PI * 2,
      twinkle: Math.random() * 1.8 + 0.7,
      drift: Math.random() * 0.8 + 0.25,
      alpha: Math.random() * 0.48 + 0.2,
      star: Math.random() < 0.24,
      color: Math.random() < 0.28 ? '242, 213, 156' : '255, 247, 228',
    };
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = window.innerWidth < 640 ? 34 : 62;
    particles = Array.from({ length: count }, makeParticle);
  }

  function draw(timestamp) {
    frame = 0;
    context.clearRect(0, 0, width, height);
    context.globalCompositeOperation = 'lighter';
    const seconds = timestamp / 1000;
    const boost = 0.6 + Math.min(6, state.opened.length) * 0.09;

    for (const particle of particles) {
      let x = particle.x + Math.sin(seconds * 0.36 * particle.twinkle + particle.phase) * particle.drift;
      let y = particle.y + Math.cos(seconds * 0.27 * particle.twinkle + particle.phase) * particle.drift * 0.65;
      if (pointer.active) {
        const dx = x - pointer.x;
        const dy = y - pointer.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 62 && distance > 1) {
          const push = (1 - distance / 62) * 12;
          x += (dx / distance) * push;
          y += (dy / distance) * push;
        }
      }
      const shimmer = 0.5 + 0.5 * Math.sin(seconds * particle.twinkle + particle.phase);
      const alpha = clamp(particle.alpha * (0.35 + 0.65 * shimmer) * boost, 0, 1);
      context.fillStyle = `rgba(${particle.color}, ${alpha})`;
      if (particle.star) {
        const size = particle.r * 2.4;
        context.beginPath();
        context.moveTo(x - size, y);
        context.lineTo(x, y - size);
        context.lineTo(x + size, y);
        context.lineTo(x, y + size);
        context.closePath();
        context.fill();
      } else {
        context.beginPath();
        context.arc(x, y, particle.r, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.globalCompositeOperation = 'source-over';
    frame = window.requestAnimationFrame(draw);
  }

  const handleResize = () => {
    if (resizeFrame) return;
    resizeFrame = window.requestAnimationFrame(() => {
      resizeFrame = 0;
      resize();
    });
  };

  dom.treeVisual.addEventListener(
    'pointermove',
    (event) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
      pointer.active = true;
    },
    { passive: true }
  );
  dom.treeVisual.addEventListener('pointerleave', () => {
    pointer.active = false;
  });
  window.addEventListener('resize', handleResize);
  if ('ResizeObserver' in window) new ResizeObserver(handleResize).observe(canvas);

  resize();
  frame = window.requestAnimationFrame(draw);
}

function updateTreeSass(text) {
  dom.treeSassBubble.textContent = text;
  dom.treeSassBubble.classList.remove('is-new');
  void dom.treeSassBubble.offsetWidth;
  dom.treeSassBubble.classList.add('is-new');
}

function shakeTree() {
  if (REDUCE || !dom.treeVisual) return;
  dom.treeVisual.classList.remove('is-shaken');
  void dom.treeVisual.offsetWidth;
  dom.treeVisual.classList.add('is-shaken');
  window.setTimeout(() => dom.treeVisual.classList.remove('is-shaken'), 620);
}

function pokeTree() {
  updateTreeSass(TREE_POKE_LINES[treePokeIndex % TREE_POKE_LINES.length]);
  treePokeIndex += 1;
  shakeTree();
}

function askTreeMood() {
  let lines = TREE_MOODS;
  if (state.wishDone) {
    lines = ['它说：愿望已收，正在打包好运。', '它说：星星都亮了，今晚不营业了……除非你请它吃饭。'];
  } else if (state.opened.length === 6) {
    lines = ['它说：灯全亮了，树现在很膨胀。', '它说：六扇门都开了，你是不是该许愿了。'];
  }
  updateTreeSass(lines[treeMoodIndex % lines.length]);
  treeMoodIndex += 1;
  shakeTree();
}

function initTreeSass() {
  dom.treePoke.addEventListener('click', pokeTree);
  dom.treeMood.addEventListener('click', askTreeMood);
  dom.treeVisual.addEventListener('click', pokeTree);
}

function celebrate(count = 46) {
  if (REDUCE || !dom.confettiLayer) return;
  const colors = ['#d4b373', '#f4dba6', '#a93845', '#47785a', '#f6eedb'];
  for (let index = 0; index < count; index += 1) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    piece.style.setProperty('--c', colors[Math.floor(Math.random() * colors.length)]);
    piece.style.setProperty('--w', `${Math.random() * 5 + 5}px`);
    piece.style.setProperty('--h', `${Math.random() * 8 + 7}px`);
    piece.style.setProperty('--round', Math.random() < 0.3 ? '50%' : '2px');
    piece.style.setProperty('--dx', `${(Math.random() - 0.5) * 430}px`);
    piece.style.setProperty('--spin', `${Math.round((Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720))}deg`);
    piece.style.setProperty('--dur', `${2.2 + Math.random() * 1.5}s`);
    piece.style.setProperty('--delay', `${Math.random() * 0.18}s`);
    piece.style.left = `${43 + Math.random() * 14}%`;
    piece.addEventListener('animationend', () => piece.remove(), { once: true });
    dom.confettiLayer.append(piece);
  }
}

/* --------------------------------------------------------------------------
   music
   -------------------------------------------------------------------------- */
function setMusicUI(playing) {
  dom.musicToggle.classList.toggle('is-playing', playing);
  dom.musicToggle.setAttribute('aria-pressed', String(playing));
  dom.musicLabel.textContent = playing ? '暂停' : '听音乐';
}

function fadeMusicTo(target, duration = 800, done) {
  window.clearInterval(musicVolumeTimer);
  const from = dom.music.volume;
  const steps = 20;
  let index = 0;
  if (duration <= 20) {
    dom.music.volume = target;
    done?.();
    return;
  }
  musicVolumeTimer = window.setInterval(() => {
    index += 1;
    const ratio = index / steps;
    dom.music.volume = clamp(from + (target - from) * ratio, 0, 1);
    if (index >= steps) {
      window.clearInterval(musicVolumeTimer);
      musicVolumeTimer = 0;
      done?.();
    }
  }, duration / steps);
}

function initMusic() {
  dom.music.addEventListener('error', () => {
    if (musicWanted) {
      musicWanted = false;
      musicBusy = false;
      setMusicUI(false);
      dom.musicLabel.textContent = '音乐没连上';
    }
  });
  dom.music.addEventListener('pause', () => {
    if (!musicWanted) setMusicUI(false);
  });

  dom.musicToggle.addEventListener('click', async () => {
    if (musicBusy) return;
    if (!musicWanted) {
      musicBusy = true;
      dom.musicToggle.setAttribute('aria-busy', 'true');
      dom.musicLabel.textContent = '正在准备…';
      try {
        dom.music.volume = 0;
        await dom.music.play();
        musicWanted = true;
        setMusicUI(true);
        fadeMusicTo(0.62, 900);
      } catch {
        musicWanted = false;
        setMusicUI(false);
        dom.musicLabel.textContent = '再点一次试试';
      } finally {
        musicBusy = false;
        dom.musicToggle.removeAttribute('aria-busy');
      }
      return;
    }

    musicWanted = false;
    musicBusy = true;
    setMusicUI(false);
    fadeMusicTo(0, 360, () => dom.music.pause());
    window.setTimeout(() => {
      if (dom.music.volume < 0.03) dom.music.pause();
      musicBusy = false;
    }, 420);
  });
}

/* --------------------------------------------------------------------------
   doors and tree
   -------------------------------------------------------------------------- */
function doorContent(number) {
  const button = dom.doorButtons.find((candidate) => Number(candidate.dataset.door) === number);
  return {
    button,
    title: button?.querySelector('.door-back__title')?.textContent.trim() || '',
    text: button?.querySelector('.door-back__text')?.textContent.trim() || '',
  };
}

function setDoorsDoneCopy() {
  if (state.opened.length < 6) return;
  if (state.wishDone) {
    dom.doorsDoneText.innerHTML = '六扇门，全拆了。愿望也挂好了。<br>最后一步：去看看那顿饭。';
    dom.doorsDoneLink.setAttribute('href', '#invite');
    dom.doorsDoneLink.innerHTML = '去赴约（来都来了） <span aria-hidden="true">↓</span>';
  } else {
    dom.doorsDoneText.innerHTML = '六扇门，全拆了。<br>树还有个要求：去给它点个星。';
    dom.doorsDoneLink.setAttribute('href', '#wish');
    dom.doorsDoneLink.innerHTML = '去许个愿，让它消停 <span aria-hidden="true">↓</span>';
  }
}

function updateTreeUI() {
  dom.treeCount.textContent = String(state.opened.length);
  dom.treeProgressLabel.textContent = state.opened.length === 6 ? '盏小灯全亮了' : '盏小灯亮着';
  dom.treeStage.classList.toggle('is-all-lit', state.opened.length === 6);
  dom.treeStar.classList.toggle('is-lit', Boolean(state.wishDone));
  for (const set of dom.treeSets) {
    set.classList.toggle('is-lit', state.opened.includes(Number(set.dataset.set)));
  }
  dom.doorsDone.hidden = state.opened.length < 6;
  setDoorsDoneCopy();
}

function applyDoorUI() {
  for (const button of dom.doorButtons) {
    const number = Number(button.dataset.door);
    const isOpen = state.opened.includes(number);
    const content = doorContent(number);
    button.classList.toggle('is-open', isOpen);
    button.setAttribute('aria-expanded', String(isOpen));
    button.setAttribute(
      'aria-label',
      isOpen
        ? `第 ${number} 扇门，已打开：${content.title}。${content.text}`
        : `第 ${number} 扇门：打开看看`
    );
  }
  updateTreeUI();
}

function openDoor(button) {
  const number = Number(button.dataset.door);
  if (state.opened.includes(number)) return;
  state.opened = [...state.opened, number].sort((a, b) => a - b);
  const content = doorContent(number);
  button.classList.add('is-open');
  button.setAttribute('aria-expanded', 'true');
  button.setAttribute('aria-label', `第 ${number} 扇门，已打开：${content.title}。${content.text}`);
  saveState();
  updateTreeUI();
  announce(`第 ${number} 扇门打开了：${content.title}`);

  if (state.opened.length === 6) {
    window.setTimeout(() => {
      scrollToElement(dom.doorsDone, 'center');
      window.setTimeout(() => dom.doorsDoneLink?.focus({ preventScroll: true }), 500);
    }, 560);
  }
}

/* --------------------------------------------------------------------------
   wish
   -------------------------------------------------------------------------- */
function updateWishCount() {
  dom.wishCount.textContent = `${dom.wishInput.value.length} / 120`;
}

function syncWishUI() {
  dom.wishInput.value = state.wish;
  dom.wishQuote.textContent = state.wish;
  dom.wishForm.hidden = state.wishDone;
  dom.wishDone.hidden = !state.wishDone;
  dom.wishSkip.hidden = state.wishDone;
  updateWishCount();
  if (state.wishDone) dom.wishDone.classList.add('is-visible');
  if (!state.wishDone) dom.wishForm.classList.add('is-visible');
}

function commitWish() {
  const value = dom.wishInput.value.replace(/\r/g, '').trim();
  if (!value) {
    dom.wishError.textContent = '愿望空着？树可不接空单。';
    dom.wishInput.focus();
    return;
  }
  dom.wishError.textContent = '';
  state.wish = value.slice(0, 120);
  state.wishDone = true;
  saveState();
  syncWishUI();
  updateTreeUI();
  setDoorsDoneCopy();
  announce('好，这单愿望树接下了。');
  celebrate(38);
  window.requestAnimationFrame(() => {
    scrollToElement(dom.wishDone, 'center');
    dom.wishEdit?.focus({ preventScroll: true });
  });
}

function editWish() {
  state.wishDone = false;
  saveState();
  syncWishUI();
  updateTreeUI();
  setDoorsDoneCopy();
  window.requestAnimationFrame(() => {
    scrollToElement(dom.wishForm, 'center');
    dom.wishInput.focus({ preventScroll: true });
  });
}

/* --------------------------------------------------------------------------
   invitation answer and the playful decline button
   -------------------------------------------------------------------------- */
function resetDeclineButton() {
  dom.declineBtn.classList.remove('decline--loose');
  dom.declineBtn.style.removeProperty('left');
  dom.declineBtn.style.removeProperty('top');
  dom.declineBtn.style.removeProperty('width');
  dom.declineBtn.style.removeProperty('height');
  dom.inviteHint.textContent = HINT_DEFAULT;
  dom.honestDecline.classList.remove('is-visible');
  dodgeAttempts = 0;
}

function rectanglesOverlap(a, b, gap = 0) {
  return !(
    a.right + gap < b.left ||
    a.left - gap > b.right ||
    a.bottom + gap < b.top ||
    a.top - gap > b.bottom
  );
}

function pickDodgeSpot(buttonRect) {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const margin = 12;
  const topBound = 72;
  const maxX = Math.max(margin, viewportWidth - buttonRect.width - margin);
  const maxY = Math.max(topBound, viewportHeight - buttonRect.height - 18);
  const acceptRect = dom.acceptBtn.getBoundingClientRect();
  const honestRect = dom.honestDecline.getBoundingClientRect();
  const oldCenter = { x: buttonRect.left + buttonRect.width / 2, y: buttonRect.top + buttonRect.height / 2 };
  let best = { x: margin, y: topBound };
  let bestScore = -Infinity;

  for (let i = 0; i < 36; i += 1) {
    const x = margin + Math.random() * (maxX - margin);
    const y = topBound + Math.random() * (maxY - topBound);
    const candidate = { left: x, top: y, right: x + buttonRect.width, bottom: y + buttonRect.height };
    if (rectanglesOverlap(candidate, acceptRect, 22)) continue;
    if (rectanglesOverlap(candidate, honestRect, 10)) continue;
    const center = { x: x + buttonRect.width / 2, y: y + buttonRect.height / 2 };
    const fromOld = Math.hypot(center.x - oldCenter.x, center.y - oldCenter.y);
    const fromAccept = Math.hypot(
      center.x - (acceptRect.left + acceptRect.width / 2),
      center.y - (acceptRect.top + acceptRect.height / 2)
    );
    const score = Math.min(fromOld, 520) + Math.min(fromAccept, 380) * 0.35;
    if (score > bestScore) {
      best = { x, y };
      bestScore = score;
    }
  }
  return best;
}

function dodgeDecline() {
  const button = dom.declineBtn;
  const rect = button.getBoundingClientRect();
  dodgeAttempts += 1;

  if (!button.classList.contains('decline--loose')) {
    button.style.width = `${rect.width}px`;
    button.style.height = `${rect.height}px`;
    button.style.left = `${rect.left}px`;
    button.style.top = `${rect.top}px`;
    button.style.width = `${rect.width}px`;
    button.style.height = `${rect.height}px`;
    button.classList.add('decline--loose');
  }

  const spot = pickDodgeSpot(rect);
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      button.style.left = `${spot.x}px`;
      button.style.top = `${spot.y}px`;
    });
  });

  dom.inviteHint.textContent = DODGE_LINES[Math.min(dodgeAttempts - 1, DODGE_LINES.length - 1)];
  dom.honestDecline.classList.add('is-visible');
  dom.inviteError.textContent = '';
  announce(dodgeAttempts === 1 ? '拒绝按钮跑掉了。如果你真的不想去，可以点下面的认真拒绝。' : '它又跑掉了。');
}

function applyAnswerUI({ restore = false } = {}) {
  const accepted = state.answer === 'accepted';
  const declined = state.answer === 'declined';
  const submitted = Boolean(state.submitted);

  dom.inviteStart.hidden = accepted || declined;
  dom.inviteAccepted.hidden = !(accepted && !submitted);
  dom.declinedResult.hidden = !(declined && submitted);
  dom.plan.hidden = !accepted;
  dom.planStart.hidden = submitted;
  dom.receiptSent.hidden = !submitted;
  dom.inviteError.textContent = '';

  if (accepted) {
    if (submitted) {
      renderReceipt();
      markRevealed(dom.plan);
    } else {
      markRevealed(dom.plan);
    }
    setStep(state.step, { save: false, scroll: false });
  } else if (declined) {
    resetDeclineButton();
  }

  if (restore) {
    dom.inviteHint.textContent = HINT_DEFAULT;
    dom.honestDecline.classList.remove('is-visible');
  }
  scheduleHeaderTheme();
}

function acceptInvitation() {
  state.answer = 'accepted';
  saveState();
  dom.inviteError.textContent = '';
  applyAnswerUI();
  celebrate(34);
  announce('成交。接下来，时间、想玩和想吃的都归你点。');
  window.requestAnimationFrame(() => {
    scrollToElement(dom.inviteAccepted, 'center');
    window.setTimeout(() => dom.inviteAccepted.querySelector('a')?.focus({ preventScroll: true }), 450);
  });
}

function returnToInvitation() {
  state.answer = null;
  state.submitted = false;
  state.receiptNo = '';
  state.submittedAt = '';
  saveState();
  resetDeclineButton();
  applyAnswerUI();
  scrollToElement(dom.inviteStart, 'center');
}

function openDeclineDialog() {
  dom.inviteError.textContent = '';
  if (typeof dom.declineDialog.showModal === 'function') {
    dom.declineDialog.showModal();
    window.setTimeout(() => dom.declineDialogCancel.focus({ preventScroll: true }), 30);
  } else if (window.confirm('确定这次不吃了吗？')) {
    void sendDeclinedReceipt();
  }
}

function closeDeclineDialog() {
  if (dom.declineDialog.open) dom.declineDialog.close();
}

/* --------------------------------------------------------------------------
   plan: options, steps, review
   -------------------------------------------------------------------------- */
function renderOptionGroups() {
  for (const container of $$('[data-option-group]', dom.planForm)) {
    const group = container.dataset.optionGroup;
    const name = container.dataset.inputName;
    const inputType = container.dataset.inputType;
    const items = ALL_OPTION_GROUPS[group] || [];
    container.setAttribute('role', inputType === 'radio' ? 'radiogroup' : 'group');
    const fragment = document.createDocumentFragment();

    for (const item of items) {
      const label = document.createElement('label');
      label.className = 'option';
      const input = document.createElement('input');
      input.type = inputType;
      input.name = name;
      input.value = item.key;
      if (inputType === 'radio') {
        input.checked = state[name] === item.key;
      } else {
        input.checked = state[name].includes(item.key);
      }

      const body = document.createElement('span');
      body.className = 'option__body';
      if (group === 'times') {
        const time = document.createElement('span');
        time.className = 'option__time';
        time.textContent = item.display;
        const title = document.createElement('span');
        title.className = 'option__label';
        title.textContent = item.label;
        body.append(time, title);
      } else {
        const title = document.createElement('span');
        title.className = 'option__title';
        title.textContent = item.label;
        body.append(title);
      }
      if (item.note) {
        const note = document.createElement('span');
        note.className = 'option__note';
        note.textContent = item.note;
        body.append(note);
      }

      const tick = document.createElement('span');
      tick.className = 'option__tick';
      tick.setAttribute('aria-hidden', 'true');
      label.append(input, body, tick);
      fragment.append(label);
    }
    container.replaceChildren(fragment);
  }
  syncOptionLabels();
}

function syncOptionLabels() {
  for (const label of $$('.option', dom.planForm)) {
    const input = label.querySelector('input');
    label.classList.toggle('is-selected', Boolean(input?.checked));
  }
}

function collectPlanSelections() {
  const checked = (name) => $$(`input[name="${name}"]:checked`, dom.planForm).map((input) => input.value);
  state.time = checked('time')[0] || '';
  state.activities = normalizeList('activities', checked('activities'), 3);
  state.foods = normalizeList('foods', checked('foods'), 3);
  state.extra = checked('extra')[0] || '';
  state.code = checked('code')[0] || '';
  state.note = dom.planNote.value.slice(0, 240);
}

function pickRandom(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function setSingleChoice(name, key) {
  for (const input of $$(`input[name="${name}"]`, dom.planForm)) input.checked = input.value === key;
}

function setManyChoices(name, keys) {
  const chosen = new Set(keys);
  for (const input of $$(`input[name="${name}"]`, dom.planForm)) input.checked = chosen.has(input.value);
}

function updatePlanToolbarUI(message = '') {
  const visible = state.step >= 1 && state.step <= 4;
  dom.planToolbar.hidden = !visible;
  if (!visible) return;
  dom.diceHint.textContent = message || DICE_STEP_HINTS[state.step];
}

function rollDice() {
  if (state.step < 1 || state.step > 4) return;
  let message = '';

  if (state.step === 1) {
    const pick = pickRandom(TIMES);
    setSingleChoice('time', pick.key);
    message = `骰子拍板：${pick.display}。${pick.note}。`;
  } else if (state.step === 2) {
    if (Math.random() < 0.12) {
      setSingleChoice('activities', 'trust');
      message = '骰子说：行程它懒得排，你来定。';
    } else {
      const candidates = ACTIVITIES.filter((item) => !item.exclusive);
      const count = Math.random() < 0.28 ? 3 : Math.random() < 0.65 ? 2 : 1;
      const picks = [...candidates].sort(() => Math.random() - 0.5).slice(0, count);
      setManyChoices('activities', picks.map((item) => item.key));
      message = `骰子说：${picks.map((item) => item.label).join('、')}。不许反悔……反悔也行。`;
    }
  } else if (state.step === 3) {
    if (Math.random() < 0.12) {
      setSingleChoice('foods', 'trust');
      message = '骰子说：它认识的店比你还少，这题交给我。';
    } else {
      const candidates = FOODS.filter((item) => !item.exclusive);
      const count = Math.random() < 0.3 ? 3 : Math.random() < 0.64 ? 2 : 1;
      const picks = [...candidates].sort(() => Math.random() - 0.5).slice(0, count);
      setManyChoices('foods', picks.map((item) => item.key));
      message = `骰子今天想吃：${picks.map((item) => item.label).join('、')}。`;
    }
  } else {
    const extra = pickRandom(EXTRAS);
    const code = pickRandom(CODES);
    setSingleChoice('extra', extra.key);
    setSingleChoice('code', code.key);
    message = `骰子补一句：吃完「${extra.label}」，接头暗号就用「${code.label}」。`;
  }

  collectPlanSelections();
  syncOptionLabels();
  saveState();
  updatePlanToolbarUI(message);
  dom.planError.textContent = '';
  dom.diceBtn.classList.remove('is-rolling');
  void dom.diceBtn.offsetWidth;
  dom.diceBtn.classList.add('is-rolling');
  window.setTimeout(() => dom.diceBtn.classList.remove('is-rolling'), 560);
  announce(message);
}

function handlePlanChange(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  dom.planError.textContent = '';

  if (input.type === 'checkbox') {
    const inputs = $$(`input[name="${input.name}"]`, dom.planForm);
    const isExclusive = (candidate) => Boolean(findOption(input.name, candidate.value)?.exclusive);
    if (input.checked && isExclusive(input)) {
      for (const other of inputs) if (other !== input) other.checked = false;
    } else if (input.checked) {
      for (const other of inputs) if (other !== input && isExclusive(other)) other.checked = false;
      const chosen = inputs.filter((candidate) => candidate.checked);
      if (chosen.length > 3) {
        input.checked = false;
        dom.planError.textContent = '最多选 3 个，留一点给下一次。';
      }
    }
  }

  collectPlanSelections();
  syncOptionLabels();
  saveState();
}

function validateStep(step) {
  if (step === 1 && !state.time) {
    return { message: '先选一个见面的时间吧。', selector: 'input[name="time"]' };
  }
  if (step === 2 && state.activities.length === 0) {
    return { message: '至少选一个想一起做的事。也可以选「你来定」。', selector: 'input[name="activities"]' };
  }
  if (step === 3 && state.foods.length === 0) {
    return { message: '至少选一个想吃的。选不出来，也可以交给我。', selector: 'input[name="foods"]' };
  }
  return null;
}

function showStepError(issue) {
  dom.planError.textContent = issue.message;
  const input = issue.selector ? $(issue.selector, dom.planForm) : null;
  if (input) {
    window.requestAnimationFrame(() => {
      input.focus({ preventScroll: false });
      input.closest('.option')?.scrollIntoView({ block: 'center', behavior: prefersStill() ? 'auto' : 'smooth' });
    });
  }
}

function setStep(step, { save = true, scroll = true } = {}) {
  state.step = clamp(step, 1, 5);
  for (const field of dom.planSteps) {
    field.hidden = Number(field.dataset.step) !== state.step;
  }
  for (const item of dom.planProgress) {
    const position = Number(item.dataset.progress);
    item.classList.toggle('is-active', position === state.step);
    item.classList.toggle('is-complete', position < state.step);
    if (position === state.step) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
  dom.planError.textContent = '';
  dom.planBack.hidden = state.step === 1;
  dom.planNext.hidden = state.step === 5;
  dom.planSubmit.hidden = state.step !== 5;
  updatePlanToolbarUI();
  dom.planNext.innerHTML =
    state.step === 4 ? '看一遍回执 <span aria-hidden="true">→</span>' : '下一步 <span aria-hidden="true">→</span>';
  if (state.step === 5) renderReview();
  if (save) saveState();
  if (scroll) window.requestAnimationFrame(scrollToPlanProgress);
}

function reviewRows() {
  const time = findOption('times', state.time);
  const activities = cleanList('activities', state.activities).map((key) => findOption('activities', key)?.label).filter(Boolean);
  const foods = cleanList('foods', state.foods).map((key) => findOption('foods', key)?.label).filter(Boolean);
  const extra = findOption('extras', state.extra);
  const code = findOption('codes', state.code);
  const rows = [];
  if (time) rows.push({ key: 'time', label: '时间', value: time.display, note: time.label });
  if (activities.length) rows.push({ key: 'activities', label: '想一起做', value: activities.join('、') });
  if (foods.length) rows.push({ key: 'foods', label: '想吃什么', value: foods.join('、') });
  if (extra) rows.push({ key: 'extra', label: '吃完饭', value: extra.label });
  if (code) rows.push({ key: 'code', label: '接头暗号', value: code.label });
  if (state.note.trim()) rows.push({ key: 'note', label: '想说的', value: state.note.trim() });
  if (state.wishDone) rows.push({ key: 'wish', label: '心愿', value: state.wish });
  return rows;
}

function renderReview() {
  const rows = reviewRows();
  dom.reviewSummary.replaceChildren();
  for (const row of rows) {
    const line = document.createElement('div');
    line.className = 'review-row';
    const label = document.createElement('span');
    label.className = 'review-row__label';
    label.textContent = row.label;
    const value = document.createElement('span');
    value.className = 'review-row__value';
    value.append(document.createTextNode(row.value));
    if (row.note) {
      const small = document.createElement('small');
      small.textContent = row.note;
      value.append(small);
    }
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'review-row__edit';
    edit.dataset.edit = row.key;
    edit.textContent = '改一下';
    line.append(label, value, edit);
    dom.reviewSummary.append(line);
  }
}

function editReviewItem(key) {
  if (key === 'wish') {
    editWish();
    return;
  }
  const stepFor = { time: 1, activities: 2, foods: 3, extra: 4, code: 4, note: 4 }[key];
  if (!stepFor) return;
  setStep(stepFor, { scroll: true });
}

/* --------------------------------------------------------------------------
   receipt: encryption, upload and the notification
   -------------------------------------------------------------------------- */
function receiptNumber() {
  return `CI-${Date.now().toString(36).slice(-5).toUpperCase()}${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
}

function snapshotReceipt(answer = state.answer) {
  const time = findOption('times', state.time);
  const activities = cleanList('activities', state.activities).map((key) => findOption('activities', key)?.label).filter(Boolean);
  const foods = cleanList('foods', state.foods).map((key) => findOption('foods', key)?.label).filter(Boolean);
  const extra = findOption('extras', state.extra);
  const code = findOption('codes', state.code);
  const accepted = answer === 'accepted';
  return {
    answer,
    wish: state.wishDone ? state.wish : '',
    time: accepted ? time?.key || '' : '',
    timeLabel: accepted ? time?.display || '' : '',
    timeNote: accepted ? time?.label || '' : '',
    activities: accepted ? state.activities.slice() : [],
    activityLabels: accepted ? activities : [],
    foods: accepted ? state.foods.slice() : [],
    foodLabels: accepted ? foods : [],
    extra: accepted ? extra?.key || '' : '',
    extraLabel: accepted ? extra?.label || '' : '',
    code: accepted ? code?.key || '' : '',
    codeLabel: accepted ? code?.label || '' : '',
    note: accepted ? state.note.trim() : '',
  };
}

async function fetchWithTimeout(url, options = {}, timeout = 11000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function encryptReceipt(payload) {
  if (!window.crypto?.subtle) throw new Error('web crypto unavailable');
  const ownerPublic = await crypto.subtle.importKey(
    'spki',
    decodeBase64Url(SITE_CONFIG.pk),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
  const aesKey = await crypto.subtle.deriveKey(
    { name: 'ECDH', public: ownerPublic },
    ephemeral.privateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext);
  return {
    v: 1,
    alg: 'ECDH-P256+A256GCM',
    epk: encodeBase64Url(new Uint8Array(await crypto.subtle.exportKey('spki', ephemeral.publicKey))),
    iv: encodeBase64Url(iv),
    ct: encodeBase64Url(new Uint8Array(ciphertext)),
  };
}

function summaryForNotification(payload) {
  const lines = [];
  lines.push(payload.answer === 'accepted' ? '她接受了元旦的邀请。' : '她认真回复：这次先不了。');
  if (payload.answer === 'accepted') {
    if (payload.timeLabel) lines.push(`- 时间：${payload.timeLabel}`);
    if (payload.activityLabels?.length) lines.push(`- 想一起做：${payload.activityLabels.join('、')}`);
    if (payload.foodLabels?.length) lines.push(`- 想吃什么：${payload.foodLabels.join('、')}`);
    if (payload.extraLabel) lines.push(`- 吃完饭：${payload.extraLabel}`);
    if (payload.codeLabel) lines.push(`- 接头暗号：${payload.codeLabel}`);
    if (payload.note) lines.push(`- 想说的：${payload.note.replace(/\s+/g, ' ')}`);
  }
  if (payload.wish) lines.push(`- 她的愿望：${payload.wish.replace(/\s+/g, ' ')}`);
  lines.push('', '打开你的回执簿，看完整回执。');
  return lines.join('\n');
}

function notifyOwner(payload) {
  if (!SITE_CONFIG.notifyKey) return;
  const title = payload.answer === 'accepted' ? 'mirabelle 回了一张元旦邀请：可以一起去' : 'mirabelle 认真回了：这次先不了';
  const desp = summaryForNotification(payload);
  const url =
    `https://sctapi.ftqq.com/${encodeURIComponent(SITE_CONFIG.notifyKey)}.send` +
    `?title=${encodeURIComponent(title)}&desp=${encodeURIComponent(desp)}`;
  void fetch(url, {
    method: 'GET',
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  }).catch(() => {
    /* the receipt is already safely stored; notification is best effort */
  });
}

async function uploadReceipt(payload, receiptNo, sentAt) {
  const envelope = await encryptReceipt(payload);
  const content = {
    app: APP,
    kind: 'receipt',
    v: VERSION,
    source: 'mirabelle',
    receiptNo,
    sentAt,
    env: envelope,
  };
  const response = await fetchWithTimeout(
    `${API_BASE}/api/json?ns=${encodeURIComponent(SITE_CONFIG.ns)}&ttl=${INBOX_TTL_DAYS}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Owner-Token': SITE_CONFIG.tok,
      },
      body: JSON.stringify(content),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    }
  );
  if (!response.ok) throw new Error(`inbox ${response.status}`);
}

function receiptRow(label, value) {
  const row = document.createElement('div');
  row.className = 'receipt-row';
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  row.append(dt, dd);
  return row;
}

function renderReceipt(withAnimation = false) {
  const data = snapshotReceipt('accepted');
  dom.receiptNo.textContent = state.receiptNo || '—';
  dom.receiptSummary.replaceChildren();
  if (data.timeLabel) dom.receiptSummary.append(receiptRow('时间', `${data.timeLabel} · ${data.timeNote}`));
  if (data.activityLabels.length) dom.receiptSummary.append(receiptRow('想一起做', data.activityLabels.join('、')));
  if (data.foodLabels.length) dom.receiptSummary.append(receiptRow('想吃什么', data.foodLabels.join('、')));
  if (data.extraLabel) dom.receiptSummary.append(receiptRow('吃完饭', data.extraLabel));
  if (data.codeLabel) dom.receiptSummary.append(receiptRow('接头暗号', data.codeLabel));
  if (data.note) dom.receiptSummary.append(receiptRow('想说的', data.note));
  if (data.wish) dom.receiptSummary.append(receiptRow('心愿', data.wish));
  if (withAnimation) {
    const card = dom.receiptSent.querySelector('.receipt-card');
    if (card) {
      card.style.animation = 'none';
      window.requestAnimationFrame(() => {
        card.style.animation = '';
      });
    }
  }
}

async function sendAcceptedReceipt() {
  if (flowBusy || state.answer !== 'accepted') return;
  const issue = validateStep(1) || validateStep(2) || validateStep(3);
  if (issue) return;
  flowBusy = true;
  savedSubmitHtml = dom.planSubmit.innerHTML;
  dom.planSubmit.disabled = true;
  dom.planSubmit.textContent = '正在递出去…';
  dom.planError.textContent = '';
  const sentAt = new Date().toISOString();
  const receiptNo = state.receiptNo || receiptNumber();
  state.receiptNo = receiptNo;
  saveState();
  const payload = { ...snapshotReceipt('accepted'), receiptNo, sentAt, receiver: getReceiverName() };

  try {
    await uploadReceipt(payload, receiptNo, sentAt);
  } catch {
    flowBusy = false;
    dom.planSubmit.disabled = false;
    dom.planSubmit.innerHTML = savedSubmitHtml || '把回执递给我 <span aria-hidden="true">→</span>';
    dom.planError.textContent = '没递出去，可能是网络慢了一点。你的选择还在这台设备上，再点一次就好。';
    return;
  }

  state.submitted = true;
  state.submittedAt = sentAt;
  saveState();
  flowBusy = false;
  dom.planSubmit.disabled = false;
  dom.planSubmit.innerHTML = savedSubmitHtml || '把回执递给我 <span aria-hidden="true">→</span>';
  dom.planStart.hidden = true;
  dom.receiptSent.hidden = false;
  dom.inviteAccepted.hidden = true;
  renderReceipt(true);
  announce(`回执已经送到，编号 ${receiptNo}。`);
  try {
    notifyOwner(payload);
  } catch {
    /* notification is best effort */
  }
  window.requestAnimationFrame(() => scrollToElement(dom.receiptSent, 'start'));
}

async function sendDeclinedReceipt() {
  if (flowBusy) return;
  flowBusy = true;
  dom.declineDialogConfirm.disabled = true;
  dom.honestDecline.disabled = true;
  dom.honestDecline.textContent = '正在把回答递给我…';
  const previousLabel = dom.honestDecline.innerHTML;
  dom.inviteError.textContent = '';
  const sentAt = new Date().toISOString();
  const receiptNo = state.receiptNo || receiptNumber();
  state.receiptNo = receiptNo;
  saveState();
  const payload = { ...snapshotReceipt('declined'), receiptNo, sentAt, receiver: getReceiverName() };

  try {
    await uploadReceipt(payload, receiptNo, sentAt);
  } catch {
    flowBusy = false;
    dom.declineDialogConfirm.disabled = false;
    dom.honestDecline.disabled = false;
    dom.honestDecline.innerHTML = previousLabel;
    dom.inviteError.textContent = '没递出去，可能是网络慢了一点。你的回答还在这台设备上，再试一次好吗？';
    return;
  }

  state.answer = 'declined';
  state.submitted = true;
  state.submittedAt = sentAt;
  saveState();
  flowBusy = false;
  dom.declineDialogConfirm.disabled = false;
  dom.honestDecline.disabled = false;
  dom.honestDecline.innerHTML = previousLabel;
  dom.inviteStart.hidden = true;
  dom.inviteAccepted.hidden = true;
  dom.declinedResult.hidden = false;
  dom.plan.hidden = true;
  announce('你的回答已经认真地递给我了。谢谢你告诉我。');
  try {
    notifyOwner(payload);
  } catch {
    /* notification is best effort */
  }
  window.requestAnimationFrame(() => scrollToElement(dom.declinedResult, 'center'));
}

/* --------------------------------------------------------------------------
   events and boot
   -------------------------------------------------------------------------- */
function bindEvents() {
  dom.heroDoor.addEventListener('click', () => {
    dom.heroDoor.classList.add('is-opening');
    window.setTimeout(() => dom.heroDoor.classList.remove('is-opening'), 900);
    dom.doors.scrollIntoView({ behavior: prefersStill() ? 'auto' : 'smooth', block: 'start' });
    window.setTimeout(() => dom.doorButtons[0]?.focus({ preventScroll: true }), 600);
  });

  for (const button of dom.doorButtons) {
    button.addEventListener('click', () => openDoor(button));
  }

  dom.wishInput.addEventListener('input', () => {
    state.wish = dom.wishInput.value.slice(0, 120);
    dom.wishError.textContent = '';
    updateWishCount();
    saveState();
  });
  dom.wishInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      commitWish();
    }
  });
  dom.wishForm.addEventListener('submit', (event) => {
    event.preventDefault();
    commitWish();
  });
  dom.wishEdit.addEventListener('click', editWish);

  dom.acceptBtn.addEventListener('click', acceptInvitation);
  dom.declineBtn.addEventListener('click', (event) => {
    event.preventDefault();
    dodgeDecline();
  });
  dom.honestDecline.addEventListener('click', openDeclineDialog);
  dom.changeMind.addEventListener('click', returnToInvitation);
  dom.changeAnswer.addEventListener('click', () => {
    state.answer = null;
    saveState();
    resetDeclineButton();
    applyAnswerUI();
    scrollToElement(dom.inviteStart, 'center');
  });

  dom.declineDialogCancel.addEventListener('click', closeDeclineDialog);
  dom.declineDialogConfirm.addEventListener('click', () => {
    closeDeclineDialog();
    void sendDeclinedReceipt();
  });
  dom.declineDialog.addEventListener('click', (event) => {
    if (event.target === dom.declineDialog) closeDeclineDialog();
  });
  dom.declineDialog.addEventListener('cancel', () => {
    /* Escape closes the dialog without changing anything. */
  });

  dom.planForm.addEventListener('change', handlePlanChange);
  dom.diceBtn.addEventListener('click', rollDice);
  dom.planNote.addEventListener('input', () => {
    state.note = dom.planNote.value.slice(0, 240);
    saveState();
  });

  dom.planNext.addEventListener('click', () => {
    const issue = validateStep(state.step);
    if (issue) {
      showStepError(issue);
      return;
    }
    collectPlanSelections();
    setStep(state.step + 1);
  });
  dom.planBack.addEventListener('click', () => {
    collectPlanSelections();
    setStep(state.step - 1);
  });
  dom.planForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.step !== 5) return;
    collectPlanSelections();
    void sendAcceptedReceipt();
  });
  dom.reviewSummary.addEventListener('click', (event) => {
    const button = event.target.closest('[data-edit]');
    if (button) editReviewItem(button.dataset.edit);
  });

  window.addEventListener('resize', () => {
    if (!dom.declineBtn.classList.contains('decline--loose')) return;
    const rect = dom.declineBtn.getBoundingClientRect();
    if (rect.right < 0 || rect.bottom < 0 || rect.left > window.innerWidth || rect.top > window.innerHeight) {
      const spot = pickDodgeSpot(rect);
      dom.declineBtn.style.left = `${spot.x}px`;
      dom.declineBtn.style.top = `${spot.y}px`;
    }
  });
}

function init() {
  cacheDom();
  loadState();
  renderOptionGroups();
  dom.planNote.value = state.note;
  dom.wishInput.value = state.wish;

  initReveal();
  initSnow();
  initTreeSparkles();
  initTreeSass();
  initHeaderTheme();
  initMusic();
  bindEvents();

  applyDoorUI();
  syncWishUI();
  applyAnswerUI({ restore: true });
  scheduleHeaderTheme();
}

init();
