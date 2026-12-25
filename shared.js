export const APP = 'christmas-invite';
export const VERSION = 1;
export const STORAGE_KEY = 'mirabelle-christmas-2026-v1';

export const TIMES = [
  { key: '11:00', display: '11:00', label: '上午十一点', note: '先吃顿午饭，下午还很长' },
  { key: '14:00', display: '14:00', label: '下午两点', note: '从下午开始，慢慢逛到晚饭' },
  { key: '16:00', display: '16:00', label: '下午四点', note: '先见一面，天黑了再去吃饭' },
  { key: '18:00', display: '18:00', label: '晚上六点', note: '直接吃晚饭，吃到不赶时间' },
];

export const ACTIVITIES = [
  { key: 'movie', label: '看一场电影', note: '买大桶爆米花' },
  { key: 'market', label: '逛小店或市集', note: '看到喜欢的，就多站一会儿' },
  { key: 'arcade', label: '游戏厅', note: '输的人请喝奶茶' },
  { key: 'stroll', label: '不赶时间地走走', note: '没有目的地也可以' },
  { key: 'seaside', label: '去海边吹吹风', note: '冷了就找家店躲一会儿' },
  { key: 'bookstore', label: '钻进书店', note: '各看各的也很好' },
  { key: 'trust', label: '你来定', note: '今天不用做攻略', exclusive: true },
];

export const FOODS = [
  { key: 'hotpot', label: '火锅', note: '热热的，什么都能涮' },
  { key: 'bbq', label: '烤肉', note: '听着滋滋声就开心' },
  { key: 'japanese', label: '寿司或日料', note: '一口一口，慢慢吃' },
  { key: 'western', label: '漂亮的西餐', note: '好吃，也好看' },
  { key: 'homestyle', label: '小馆子或家常菜', note: '吃得舒服最重要' },
  { key: 'dessert', label: '先吃甜品', note: '这一顿，从甜的开始' },
  { key: 'noodles', label: '面或饭', note: '简单，但很暖' },
  { key: 'trust', label: '你挑，我不挑', note: '把难题留给我', exclusive: true },
];

export const EXTRAS = [
  { key: 'lights', label: '去看看街上的灯' },
  { key: 'photo', label: '拍一张合照' },
  { key: 'walk', label: '消消食，随便走走' },
  { key: 'sweet', label: '换一家店，吃份甜的' },
  { key: 'home', label: '想早点回家也没关系' },
  { key: 'whatever', label: '到时候再说' },
];

export const CODES = [
  { key: 'homework', label: '今天不写作业' },
  { key: 'cat', label: '小猫来赴约' },
  { key: 'newyear', label: '新年好呀' },
  { key: 'later', label: '见面再说' },
];

export const ALL_OPTION_GROUPS = {
  times: TIMES,
  activities: ACTIVITIES,
  foods: FOODS,
  extras: EXTRAS,
  codes: CODES,
};

export function findOption(group, key) {
  const list = ALL_OPTION_GROUPS[group] || [];
  return list.find((item) => item.key === key) || null;
}

export function pickOptions(group, keys) {
  const list = ALL_OPTION_GROUPS[group] || [];
  const clean = new Set(Array.isArray(keys) ? keys : []);
  return list.filter((item) => clean.has(item.key));
}

export function cleanList(group, keys) {
  return pickOptions(group, keys).map((item) => item.key);
}

export function encodeBase64Url(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBase64Url(value) {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function formatDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '时间不详';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function getReceiverName() {
  return 'mirabelle';
}
