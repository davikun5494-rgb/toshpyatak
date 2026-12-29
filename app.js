// Тошкент пятак: пассажирская часть внутри Telegram.
// Страница только показывает и спрашивает. Места, цены и права проверяет сервер.
(() => {
'use strict';

const { api: API, key: KEY, bot: BOT } = window.CONF;

const tg = window.Telegram?.WebApp;
const hash = new URLSearchParams(location.hash.slice(1));
const INIT = tg?.initData || hash.get('tgWebAppData') || '';
const start = new URLSearchParams(INIT);
const who = JSON.parse(start.get('user') || 'null');
const since = (v) => { try { return !!tg?.isVersionAtLeast(v); } catch { return false; } };

// ---------------------------------------------------------------- слова
// Слова, которых нет в приложении. Остальные лежат в texts.js.
const EXTRA = {
  uz: {
    other_lang: 'Рус', side_ask: 'Yoʻnalishni joylashuvim boʻyicha aniqlash', where_car: 'Mashina qayerda', home_tag: 'uydan olib ketadi', in_chat: 'Joʻnash haqida Telegramda yozamiz',
    wait_why: 'Haydovchi liniyaga chiqishi bilan bot sizga yozadi. Sahifani yopsangiz boʻladi.',
    phone_q: 'Telefon raqamingiz kerak', phone_why: 'Joʻnash oldidan haydovchi shu raqamga qoʻngʻiroq qiladi. Uni Telegram oʻzi yuboradi, yozish shart emas.',
    phone_send: 'Raqamni yuborish', phone_lost: 'Raqam yetib kelmadi. «Band qilish»ni yana bir bor bosing',
    out_t: 'Telegram orqali oching', out_why: 'Bu yerda Toshkent ⇄ Doʻstobod yoʻnalishidagi mashinalardan joy band qilinadi. Parol kerak emas, kirish Telegram orqali.', out_go: 'Telegramda ochish',
    auth: 'Sahifani yopib, uni botdan qayta oching', server: 'Xatolik yuz berdi. Birozdan keyin urinib koʻring', no_location: 'Joylashuvingiz aniqlanmadi', num_copied: 'Raqamdan nusxa olindi',
  },
  ru: {
    other_lang: 'Oʻzb', side_ask: 'Определить направление по моему месту', where_car: 'Где машина', home_tag: 'забирает из дома', in_chat: 'О выезде напишем в Telegram',
    wait_why: 'Как только водитель выйдет на линию, бот напишет вам. Страницу можно закрыть.',
    phone_q: 'Нужен ваш номер телефона', phone_why: 'По нему водитель позвонит вам перед выездом. Telegram отправит его сам, вводить не нужно.',
    phone_send: 'Отправить номер', phone_lost: 'Номер не дошёл. Нажмите «Забронировать» ещё раз',
    out_t: 'Откройте через Telegram', out_why: 'Здесь бронируют места в машинах Тошкент ⇄ Солдатский. Паролей нет, вход через Telegram.', out_go: 'Открыть в Telegram',
    auth: 'Закройте страницу и откройте её снова из бота', server: 'Что-то пошло не так. Попробуйте чуть позже', no_location: 'Не удалось определить ваше место', num_copied: 'Номер скопирован',
  },
};
const S = {
  lang: who?.language_code === 'ru' ? 'ru' : 'uz',
  me: null, conf: null, rev: true, trips: null, mine: [], waits: {}, error: '', more: false, draft: null, geo: null, side: null,
};
const MAX_KM = 80; // дальше обоих пятаков направление не угадываем
const uz = () => S.lang === 'uz';
const t = (k) => window.TEXTS[S.lang][k] ?? EXTRA[S.lang][k] ?? k;
const errText = (code) => window.TEXTS[S.lang].errors[code] ?? EXTRA[S.lang][code] ?? EXTRA[S.lang].server;

const sum = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const money = (n) => `${sum(n)}\u00a0${t('sum')}`;
const seats = (n) => {
  if (uz()) return `${n} joy`;
  const a = n % 10, b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? 'место' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'места' : 'мест'}`;
};
const color = (k) => window.TEXTS[S.lang].colors[k] ?? k;
const plate = (p) => (p || '').replace(/^(\d{2})([A-Z])(\d{3})([A-Z]{2})$/, '$1 $2 $3 $4').replace(/^(\d{2})(\d{3})([A-Z]{3})$/, '$1 $2 $3');
const phoneText = (p) => (p || '').replace(/^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/, '+998 $1 $2-$3-$4');
const route = (rev) => (rev ? `${t('cityB')} → ${t('cityA')}` : `${t('cityA')} → ${t('cityB')}`);
const stop = (rev) => t(rev ? 'stopB' : 'stopA');
const free = (n, all) => (uz() ? `Boʻsh joy: ${n} / ${all}` : `Свободно ${n} из ${all}`);

// Время показываем ташкентское, где бы ни был телефон.
const TZ = 5 * 3600e3, DAY = 86400e3, MIN = 60e3;
const two = (n) => String(n).padStart(2, '0');
const clock = (ms) => { const d = new Date(ms + TZ); return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; };
const dayOf = (ms) => Math.floor((ms + TZ) / DAY);
function whenText(ms) {
  const n = dayOf(ms) - dayOf(Date.now()), d = new Date(ms + TZ);
  const day = n === 0 ? (uz() ? 'Bugun' : 'Сегодня') : n === 1 ? (uz() ? 'Ertaga' : 'Завтра') : n === -1 ? (uz() ? 'Kecha' : 'Вчера')
    : `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}`;
  return `${day}, ${clock(ms)}`;
}
function loadFrom(ms) {
  if (dayOf(ms) !== dayOf(Date.now())) return `${uz() ? 'Yigʻish' : 'Набор'}: ${whenText(ms)}`;
  return uz() ? `${clock(ms)} dan yigʻadi` : `Набор с ${clock(ms)}`;
}
const at = (x) => Date.parse(x.depart_at);
const tripWhen = (d) => (!d.loading ? whenText(at(d)) : d.on_way ? t('onWayHere') : at(d) <= Date.now() ? t('loadingNow') : loadFrom(at(d)));
// Для порядка в списке: кто набирает на месте, стоит первым, за ним тот, кто ещё в пути.
const soonest = (d, now) => (!d.loading || at(d) > now ? at(d) : d.on_way ? now + MIN : now);

const kmText = (km) => {
  const m = Math.round(km * 100) * 10;
  return m < 1000 ? `${m} ${uz() ? 'm' : 'м'}` : `${km.toFixed(1).replace('.', ',')} ${uz() ? 'km' : 'км'}`;
};
const carFar = (km, home) => (km < 0.3 ? (uz() ? 'Mashina yaqin joyda' : 'Машина совсем рядом')
  : uz() ? `Mashina ${home ? 'sizdan' : 'minish joyidan'} taxminan ${kmText(km)} uzoqda` : `Машина примерно в ${kmText(km)} от ${home ? 'вас' : 'места посадки'}`);

// ---------------------------------------------------------------- сервер
class Fail extends Error { constructor(code) { super(code); this.code = code; } }

const store = {
  key: `pyatak:${who?.id}`,
  get() { try { return JSON.parse(localStorage.getItem(this.key)); } catch { return null; } },
  set(v) { try { v ? localStorage.setItem(this.key, JSON.stringify(v)) : localStorage.removeItem(this.key); } catch { /* память закрыта: войдём заново */ } },
};
let session = store.get(), entering = null;

async function send(url, options) {
  const stopper = new AbortController(), timer = setTimeout(() => stopper.abort(), 20000);
  try {
    const r = await fetch(url, { ...options, signal: stopper.signal });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* не наш ответ */ }
    return { status: r.status, ok: r.ok, data };
  } catch { throw new Fail('network'); } finally { clearTimeout(timer); }
}

async function enter() {
  const post = (url, body, extra) => send(url, { method: 'POST', headers: { 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });
  let r = null;
  if (session?.refresh) r = await post(`${API}/auth/v1/token?grant_type=refresh_token`, { refresh_token: session.refresh }, { apikey: KEY });
  if (!r?.ok) r = await post(`${API}/functions/v1/pyatak/web-login`, { init: INIT });
  if (!r.ok) { session = null; store.set(null); throw new Fail(r.status === 401 ? 'auth' : 'server'); }
  session = { access: r.data.access_token, refresh: r.data.refresh_token, till: Date.now() + (r.data.expires_in || 3600) * 1000 };
  store.set(session);
}

async function call(method, path, body, again = true) {
  if (!session?.access || session.till < Date.now() + MIN) await (entering ??= enter().finally(() => { entering = null; }));
  const r = await send(API + path, {
    method, headers: { apikey: KEY, authorization: `Bearer ${session.access}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 401 && again) { session.till = 0; return call(method, path, body, false); }
  if (!r.ok) throw new Fail(/^[a-z_]+$/.test(r.data?.message ?? '') ? r.data.message : 'server');
  return r.data;
}
const rpc = (name, args = {}) => call('POST', `/rest/v1/rpc/${name}`, args);

async function loadMe() {
  const [p, d] = await Promise.all([call('GET', '/rest/v1/profiles?select=name,phone,gender,lang,bot_off,banned,pause_until'), call('GET', '/rest/v1/drivers?select=number')]);
  if (!p?.length) throw new Fail('auth');
  S.me = { ...p[0], number: d?.[0]?.number ?? null };
}
// Брони закрыты: решил владелец или три неявки за месяц.
const stopText = () => (S.me?.banned ? t('stopBanned') : Date.parse(S.me?.pause_until) > Date.now() ? `${t('stopPaused')} ${whenText(Date.parse(S.me.pause_until))}.` : '');

async function refresh() {
  const side = S.rev;
  try {
    if (S.me?.bot_off || stopText()) await loadMe(); // открыл бота или владелец разрешил — предупреждение пропадёт
    const [trips, all, waits] = await Promise.all([rpc('list_trips', { p_reversed: side }), rpc('my_bookings'), rpc('wait_info')]);
    if (side !== S.rev) return; // пока грузили, направление поменяли
    S.trips = trips.map((d) => ({ ...d, reversed: side }));
    // Поездка, которую водитель забыл закрыть, через 12 часов больше не мешает.
    S.mine = all.filter((b) => b.i_am === 'passenger' && ((b.status === 'active' && at(b) > Date.now() - 12 * 3600e3) || b.debt));
    S.waits = Object.fromEntries(waits.map((w) => [w.reversed, w]));
    S.error = '';
  } catch (e) { S.error = errText(e.code); }
  paint(false);
}

// ---------------------------------------------------------------- кирпичики
const ICONS = {
  phone: 'M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z',
  man: 'M14 7h-4c-1.1 0-2 .9-2 2v6h2v7h4v-7h2V9c0-1.1-.9-2-2-2zM12 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  woman: 'M13.94 8.31C13.62 7.52 12.85 7 12 7s-1.62.52-1.94 1.31L7 16h3v6h4v-6h3l-3.06-7.69zM12 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  person: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
  seat: 'M15 5v7H9V5h6m0-2H9c-1.1 0-2 .9-2 2v9h10V5c0-1.1-.9-2-2-2zm7 7h-3v3h3v-3zM5 10H2v3h3v-3zm15 5H4v6h2v-4h12v4h2v-6z',
  check: 'M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  swap: 'M16 17.01V10h-2v7.01h-3L15 21l4-3.99h-3zM9 3L5 6.99h3V14h2V6.99h3L9 3z',
  share: 'M16 5l-1.42 1.42-1.59-1.59V16h-1.98V4.83L9.42 6.42 8 5l4-4 4 4zm4 5v11c0 1.1-.9 2-2 2H6c-1.11 0-2-.9-2-2V10c0-1.11.89-2 2-2h3v2H6v11h12V10h-3V8h3c1.1 0 2 .89 2 2z',
  copy: 'M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z',
  place: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
  home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
  bag: 'M17 6h-2V3c0-.55-.45-1-1-1h-4c-.55 0-1 .45-1 1v3H7c-1.1 0-2 .9-2 2v11c0 1.1.9 2 2 2 0 .55.45 1 1 1s1-.45 1-1h6c0 .55.45 1 1 1s1-.45 1-1c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zM9.5 18H8V9h1.5v9zm3.25 0h-1.5V9h1.5v9zm.75-12h-3V3.5h3V6zM16 18h-1.5V9H16v9z',
  other: 'M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
  car: 'M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z',
  bell: 'M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z',
  ok: 'M23 12l-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82L8.6 22.5l3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69L23 12zm-12.91 4.72l-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48-7.33 7.35z',
  like: 'M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z',
  back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
  target: 'M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0 0 13 3.06V1h-2v2.06A8.994 8.994 0 0 0 3.06 11H1v2h2.06A8.994 8.994 0 0 0 11 20.94V23h2v-2.06A8.994 8.994 0 0 0 20.94 13H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z',
  alert: 'M11 4h2v10h-2zM11 17h2v3h-2z',
};
function icon(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', ICONS[name]); s.append(p);
  return s;
}
// h('div.card.dark', { onclick }, 'текст', узел). Чужой текст попадает на страницу
// только как текст: разметки в нём быть не может.
function h(name, props, ...kids) {
  const [tag, ...classes] = name.split('.');
  const e = document.createElement(tag);
  if (classes.length) e.className = classes.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e) e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(Infinity).filter((x) => x != null && x !== false && x !== ''));
  return e;
}
const button = (cls, label, onclick, props) => h(`button.btn.${cls}`, { type: 'button', onclick, ...props }, label);

const app = document.getElementById('app'), bar = document.getElementById('bar');
let toastTimer;
function toast(text) {
  document.querySelector('.toast')?.remove();
  document.body.append(h('div.toast', { role: 'status' }, text));
  clearTimeout(toastTimer); toastTimer = setTimeout(() => document.querySelector('.toast')?.remove(), 4000);
}
const buzz = (kind) => { try { if (since('6.1')) tg.HapticFeedback.notificationOccurred(kind); } catch { /* не везде есть */ } };
const oops = (e) => { buzz('error'); toast(errText(e.code)); };

// Кнопка «Назад» в шапке Telegram закрывает то, что открыто последним.
const layers = [];
function layer(close) { layers.push(close); if (since('6.1')) tg.BackButton.show(); }
function unlayer(close) { const i = layers.lastIndexOf(close); if (i >= 0) layers.splice(i, 1); if (!layers.length && since('6.1')) tg.BackButton.hide(); }

// Шторка с вопросом. Возвращает выбранное или null, если передумал.
function ask(title, text, choices) {
  document.querySelector('.toast')?.remove();
  return new Promise((done) => {
    const close = (v) => { unlayer(cancel); shade.remove(); done(v); };
    const cancel = () => close(null);
    const shade = h('div.shade', { onclick: (e) => { if (e.target === shade) cancel(); } },
      h('div.sheet', { role: 'dialog', 'aria-label': title }, h('h2', null, title), text && h('p.muted', null, text),
        choices.map((c) => button(c.main ? 'main' : c.quiet ? 'quiet' : 'plain', [c.icon && icon(c.icon, 24), c.label], () => close(c.value)))));
    document.body.append(shade);
    layer(cancel);
  });
}
const sure = async (text, yes) => (await ask(text, '', [{ label: yes, value: true, main: true }, { label: t('no'), value: false, quiet: true }])) === true;

async function copy(text, note) {
  try { await navigator.clipboard.writeText(text); } catch {
    const a = h('textarea', { value: text }); document.body.append(a); a.select(); document.execCommand('copy'); a.remove();
  }
  toast(note);
}
const openMap = (lat, lon) => { const url = `https://yandex.uz/maps/?pt=${lon},${lat}&z=16&l=map`; try { tg.openLink(url); } catch { window.open(url, '_blank', 'noopener'); } };
const openChat = (url) => { try { tg.openTelegramLink(url); } catch { location.href = url; } };

// ---------------------------------------------------------------- список машин
const seatIcons = (d) => h('div.seats', null,
  d.taken.map((g) => h(`span.seat.${g === 'f' ? 'f' : 'm'}`, null, icon(g === 'f' ? 'woman' : 'man', 16))),
  Array.from({ length: d.street || 0 }, () => h('span.seat.x', null, icon('person', 16))),
  Array.from({ length: d.free }, () => h('span.seat', null, icon('seat', 16))));
const legend = () => h('div.legend', null, h('span.m', null, icon('man', 16)), t('legendMale'), h('span.f', null, icon('woman', 16)), t('legendFemale'), icon('seat', 16), t('legendFree'));
const trust = (d) => (d.licensed || d.likes > 0 || d.home) && h('div.trust', null,
  d.licensed && h('span.green', null, icon('ok', 16), t('licensed')), d.likes > 0 && h('span', null, icon('like', 14), String(d.likes)), d.home && h('span', null, icon('home', 15), t('home_tag')));

const tripRow = (d) => h('button.card.row', { type: 'button', onclick: () => openTrip(d) },
  h('div.grow', null, h('b.when', null, tripWhen(d)),
    h('div.muted', null, `${d.driver_name} · ${d.car}, ${color(d.color)}${S.me?.number === d.driver_number ? ` · ${t('itsYou')}` : ''}`), seatIcons(d), trust(d)),
  h('div.price', null, h('b', null, sum(d.price)), h('small', null, t('perSeat'))));

const stepper = (n, less, more) => h('div.step', null, h('button', { type: 'button', 'aria-label': '−', onclick: less }, '−'), h('b', null, String(n)), h('button', { type: 'button', 'aria-label': '+', onclick: more }, '+'));
const genderSeats = (genders, pick) => h('div.chips', null, [...genders].map((g, i) => h(`button.who.${g}`, { type: 'button', onclick: () => pick(genders.slice(0, i) + (g === 'm' ? 'f' : 'm') + genders.slice(i + 1)) }, icon(g === 'm' ? 'man' : 'woman', 24), t(g === 'm' ? 'male' : 'female'))));
function waitCard() {
  const w = S.waits[S.rev] ?? {}, till = w.until, empty = !S.trips.length;
  if (till && Date.parse(till) > Date.now()) return h('div.card', null,
    h('div.line', null, h('span.gold', null, icon('bell', 26)), h('b', null, `${t('waitOn')}: ${whenText(Date.parse(till))}`)),
    h('b', null, w.max_price ? `${seats(w.seats)}, ${uz() ? `${sum(w.max_price)} soʻmgacha` : `до ${money(w.max_price)}`}` : seats(w.seats ?? 1)),
    h('p.muted', null, t('wait_why')), button('plain', t('waitStop'), work(async () => { await rpc('wait_stop', { p_reversed: S.rev }); await refresh(); })));
  return h('div.card', null, h('p', null, t(empty ? 'noTrips' : 'waitOther')), button(empty ? 'main' : 'plain', t('waitAsk'), work(startWait)));
}
// Обычной заявке хватает одного нажатия на время: одно место, любая цена.
function askWait(times) {
  document.querySelector('.toast')?.remove();
  return new Promise((done) => {
    let genders = S.me?.gender ?? 'm', max = null;
    const close = (v) => { unlayer(cancel); shade.remove(); done(v); };
    const cancel = () => close(null);
    const sheet = h('div.sheet', { role: 'dialog', 'aria-label': t('waitTitle') });
    const shade = h('div.shade', { onclick: (e) => { if (e.target === shade) cancel(); } }, sheet);
    const draw = (patch) => {
      patch?.();
      const n = genders.length;
      sheet.replaceChildren(...[h('h2', null, t('waitTitle')),
        h('div.line', null, h('b.grow', null, t('howManySeats')), stepper(n, () => n > 1 && draw(() => { genders = genders.slice(0, -1); }), () => n < 7 && draw(() => { genders += genders[n - 1]; }))),
        n > 1 && genderSeats(genders, (g) => draw(() => { genders = g; })),
        h('b', null, t('waitPrice')),
        h('div.chips', null, [null, 20000, 25000, 30000, 40000].map((p) => h('button.chip', { type: 'button', 'aria-pressed': String(p === max), onclick: () => draw(() => { max = p; }) },
          p ? (uz() ? `${sum(p)} gacha` : `до ${sum(p)}`) : t('anyPrice')))),
        h('b', null, t('waitTill')),
        ...times.map((v) => button('plain', whenText(v), () => close({ till: v, genders, max })))].filter(Boolean));
    };
    draw(); document.body.append(shade); layer(cancel);
  });
}
async function startWait() {
  const now = Date.now(), three = now + 3 * 3600e3, end = (dayOf(now) + 1) * DAY - TZ - MIN;
  const w = await askWait([now + 3600e3, three, three < end ? end : end + 12 * 3600e3 + MIN]);
  if (!w) return;
  await canWrite();
  await rpc('wait_set', { p_reversed: S.rev, p_until: new Date(w.till).toISOString(), p_seats: w.genders.length, p_max_price: w.max,
    p_genders: w.genders.length > 1 || S.me.gender ? w.genders : null });
  buzz('success');
  await refresh();
}

function listView() {
  const search = !S.mine.length || S.more, now = Date.now();
  const list = [...(S.trips ?? [])].sort((a, b) => soonest(a, now) - soonest(b, now) || a.free - b.free);
  return [
    h('header', null,
      search ? h('button.route', { type: 'button', onclick: swapSide, title: t('swap') }, h('b', null, route(S.rev)), h('span.round', null, icon('swap'))) : h('h1.grow', null, t('myBooking')),
      h('button.lang', { type: 'button', onclick: swapLang }, t('other_lang'))),
    S.error && h('div.card.warn', { role: 'alert' }, h('p', null, S.error), button('plain', t('retry'), work(() => begin()))),
    stopText() && h('div.card.warn', { role: 'alert' }, h('p', null, `${stopText()} ${t('stopWhy')}`), button('plain', t('stopWrite'), () => openChat(`https://t.me/${BOT}?start=help`))),
    S.me?.bot_off && h('div.card.warn', { role: 'alert' }, h('p', null, t('botOff')), button('plain', t('botOffOpen'), () => openChat(`https://t.me/${BOT}?start=on`))),
    S.mine.map(bookedCard),
    S.mine.length > 0 && !S.more && button('link', t('findMore'), () => { S.more = true; paint(); }),
    search && !S.error && sideNote(),
    search && !S.error && !S.trips && [1, 2, 3].map(() => h('div.card.ghost')),
    search && S.trips && [h('h2', null, t('driversNearby')), list.length > 0 && legend(), list.map(tripRow), waitCard()],
    S.me && h('div.foot', null, h('button.small', { type: 'button', onclick: () => openChat(`https://t.me/${BOT}?start=help`) }, t('help'))),
  ];
}
const swapSide = () => { S.side = null; S.rev = !S.rev; S.trips = null; paint(); refresh(); };
const swapLang = () => { S.lang = uz() ? 'ru' : 'uz'; document.documentElement.lang = S.lang; S.error = ''; paint(); if (S.me) { S.me.lang = S.lang; rpc('set_profile', { p_lang: S.lang }).catch(() => {}); } };

// ---------------------------------------------------------------- моя поездка
function bookedCard(b) {
  const on = b.boarding || b.trip_status === 'started', name = b.name;
  const title = b.debt ? t('debtTitle') : b.at_dest ? t('rideAtDest') : b.trip_status === 'started' ? t('rideOnWay') : b.seated ? t('rideSeated')
    : b.arrived ? t('rideHere') : b.boarding ? t(b.from_home ? 'rideToYou' : 'rideBoarding') : `${t('bookedSeats')}: ${seats(b.seats)}`;
  const when = b.loading ? (at(b) > Date.now() ? loadFrom(at(b)) : t('loadingNow')) : whenText(at(b));
  const byCard = b.pay === 'card';
  const text = `${uz() ? '' : 'Еду '}${route(b.reversed)}${b.loading ? '' : `, ${whenText(at(b))}`}. ${uz() ? 'Mashina' : 'Машина'}: ${b.car}, ${color(b.color)}, ${plate(b.plate)}. ${uz() ? 'Haydovchi' : 'Водитель'}: ${name}, ${b.phone ?? ''}`;
  return h('section.card.dark', null,
    h('div.line', null, h('span.badge', null, icon(b.debt ? 'alert' : on ? 'car' : 'check', 18)), h('h2', null, title)),
    b.car_km != null && !b.arrived && h('b.far', null, carFar(Number(b.car_km), b.from_home)),
    // Точка на карте на эту минуту. Сама она не движется, за новой нажимают ещё раз.
    b.car_lat != null && !b.arrived && h('button.small.ondark', { type: 'button', onclick: () => openMap(b.car_lat, b.car_lon) }, icon('target', 18), t('where_car')),
    b.debt && h('p.soft', null, t('debtWhy')),
    h('b.gold', null, `${when} · ${route(b.reversed)}`),
    b.loading && h('p', null, `${free(b.free, b.trip_seats)}. ${t(b.from_home ? 'bookedLoadingHome' : 'bookedLoading')}`),
    b.rider && h('p', null, `${t('rider')}: ${b.rider}`),
    !b.seated && h('p', null, `${t('boardAt')}: ${b.from_home ? b.address || t('fromHome') : stop(b.reversed)}`),
    h('p.soft', null, `${name} · ${b.car}, ${color(b.color)} · ${plate(b.plate)}`),
    h('div.pay', null,
      h('b', null, `${b.seated ? t('toPay') : t(byCard ? 'transferNote' : 'cashNote')}: ${money(b.total)}`),
      byCard && !b.card && !b.seated && h('p.soft', null, t('cardLater')),
      byCard && b.card && [h('small.soft', null, t('driverCard')), h('button.number', { type: 'button', onclick: () => copy(b.card, t('copied')) }, b.card.replace(/(\d{4})(?=\d)/g, '$1 '), icon('copy', 18))],
      b.paid || b.claimed ? [h('b.gold', null, b.paid ? `✓ ${t('paidOk')}` : t('claimWait')),
        byCard && !b.paid && h('button.small.ondark', { type: 'button', onclick: () => openChat(`https://t.me/${BOT}`) }, icon('share', 16), t('receipt'))]
        : b.seated && button('plain.ondark', t('iPaid'), work(async () => { await rpc('claim_paid', { p_booking: b.id }); buzz('success'); await refresh(); }))),
    b.phone && [h('a.btn.main', { href: `tel:+${b.phone.replace(/\D/g, '')}`, onclick: () => rpc('call_mark', { p_booking: b.id }).catch(() => {}) }, icon('phone'), `${t('call')}: ${name}`),
      h('button.small.ondark', { type: 'button', onclick: () => copy(b.phone, t('num_copied')) }, phoneText(b.phone), icon('copy', 15))],
    !b.debt && h('button.small.ondark', { type: 'button', onclick: () => openChat(`https://t.me/share/url?url=${encodeURIComponent(`https://t.me/${BOT}`)}&text=${encodeURIComponent(text)}`) }, icon('share', 17), t('share')),
    // Водитель уже едет к дому: отменять поздно, можно позвонить.
    b.trip_status === 'open' && !b.seated && !b.debt && !(b.from_home && b.boarding) && h('button.small.ondark', { type: 'button', onclick: work(async () => {
      if (!await sure(t('cancelBookingQ'), t('cancelBooking'))) return;
      try { await rpc('cancel_booking', { p_booking: b.id }); } finally { await refresh(); }
    }) }, t('cancelBooking')));
}

// ---------------------------------------------------------------- бронь
function openTrip(d) {
  S.draft = { d, genders: S.me?.gender ?? 'm', bag: false, other: false, name: '', phone: '', home: false, address: '', card: false, back: window.scrollY };
  layer(closeTrip); paint(); window.scrollTo(0, 0);
}
function closeTrip() { const y = S.draft?.back ?? 0; S.draft = null; unlayer(closeTrip); paint(); window.scrollTo(0, y); }
const set = (patch) => { Object.assign(S.draft, patch); paint(); };
const homeExtra = () => (S.draft.home && S.geo?.km != null && S.geo.km <= S.conf.home_max_km ? Math.max(1, Math.ceil(S.geo.km)) * S.conf.home_per_km : 0);

function tripView() {
  const D = S.draft, d = D.d, n = D.genders.length, own = S.me?.number === d.driver_number;
  const pair = (a, b, right, pick) => h('div.pair', null, [a, b].map(([label, sub], i) => h('button', { type: 'button', 'aria-pressed': String(right === !!i), onclick: () => pick(!!i) }, h('b', null, label), sub && h('small', null, sub))));
  const field = (key, label, props) => h('label.field', null, h('span', null, label), h('input', { name: key, value: D[key], oninput: (e) => { D[key] = e.target.value; }, ...props }));
  const chip = (key, name, label) => h('button.chip', { type: 'button', 'aria-pressed': String(D[key]), onclick: () => set({ [key]: !D[key] }) }, icon(D[key] ? 'check' : name), label);
  return [
    h('header', null, h('button.round.big', { type: 'button', onclick: closeTrip, 'aria-label': t('back') }, icon('back', 22)), h('h1.grow', null, route(d.reversed))),
    h('div.card.tight', null, h('b.when', null, tripWhen(d)), d.loading && h('b', null, t('goWhenFull')),
      h('div', null, `${d.driver_name} · ${t('driverId')} ${d.driver_number}`), h('div.muted', null, `${d.car}, ${color(d.color)} · ${plate(d.plate)}`),
      trust({ ...d, home: false }), seatIcons(d)),
    own && h('div.card.dark', null, h('p', null, t('ownTrip'))),
    d.home ? pair([t('atStop'), stop(d.reversed)], [t('fromHome'), S.geo?.km != null && S.geo.km <= S.conf.home_max_km ? `+${money(Math.max(1, Math.ceil(S.geo.km)) * S.conf.home_per_km)}` : t('homePlus')], D.home, (v) => { set({ home: v }); if (v && S.geo?.km == null) measure(); })
      : h('div.card.line', null, icon('place', 22), h('div', null, h('b', null, `${t('boardAt')}: ${stop(d.reversed)}`), d.reversed && h('small.muted', null, t('homeOff')))),
    D.home && [field('address', t('homeAddress'), { autocomplete: 'street-address' }), homeCard()],
    h('div.card.tight', null,
      h('div.line', null, h('b.grow', null, t('howManySeats')), stepper(n, () => n > 1 && set({ genders: D.genders.slice(0, -1) }), () => n < d.free && set({ genders: D.genders + D.genders[n - 1] }))),
      (n > 1 || D.other) && [h('hr'), h('b', null, t('whoSeats')), h('small.muted', null, t('whoSeatsWhy')),
        genderSeats(D.genders, (genders) => set({ genders }))]),
    h('div.chips', null, chip('bag', 'bag', t('bag')), chip('other', 'other', t('other'))),
    D.bag && h('small.muted', null, t('bagWhy')),
    D.other && h('div.card', null, h('small.muted', null, t('otherWhy')), field('name', t('otherName'), { autocomplete: 'off' }), field('phone', t('otherPhone'), { type: 'tel', inputMode: 'tel', placeholder: '90 123 45 67', autocomplete: 'off' })),
    h('small.label', null, t('payDriverHow')),
    d.has_card ? pair([t('cash')], [t('toCard')], D.card, (v) => set({ card: v })) : h('div.card', null, t('cashOnly')),
    D.card && h('small.muted', null, t('cardLater')),
    h('small.muted', null, `${t('phoneAfterBook')}. ${t('in_chat')}`),
  ];
}
function tripBar() {
  const D = S.draft, n = D.genders.length, extra = homeExtra();
  // Что выбрано, видно и тогда, когда сам выбор не поместился на экран.
  const note = [`${seats(n)}${n > 1 || extra ? ` × ${sum(D.d.price)}` : ''}${extra ? ` + ${sum(extra)}` : ''}`, t(D.home ? 'riderHome' : 'riderStop'), t(D.card ? 'toCard' : 'cash').toLowerCase()].join(', ');
  return [h('div.line', null, h('div.grow', null, h('b', null, t('totalToDriver')), h('small.muted', null, note)), h('b.total', null, money(n * D.d.price + extra))),
    button('main', t('bookFree'), work(() => book(false)), { disabled: S.me?.number === D.d.driver_number })];
}

// Доплата за дом считается по расстоянию от «Старой», поэтому нужно место человека.
function homeCard() {
  const g = S.geo ?? {}, km = g.km;
  let title = t('homeSurcharge'), text;
  if (g.state === 'wait') text = t('homeCounting');
  else if (km == null) { title = t('homeNeedGeo'); text = t(g.state === 'rough' ? 'geoRough' : g.state === 'denied' ? 'geoDenied' : 'geoFailed'); }
  else if (km > S.conf.home_max_km) text = uz() ? `Siz «Staraya»dan ${kmText(km)} uzoqdasiz. Uydan 10 km gacha boʻlgan masofada olib ketamiz.` : `Вы в ${kmText(km)} от «Старой». Из дома забираем не дальше 10 км.`;
  else {
    const per = money(S.conf.home_per_km);
    title += `: +${money(homeExtra())}`;
    text = uz() ? `Sizdan «Staraya»gacha ${kmText(km)}. 1 km gacha — ${per}, keyingi har bir km uchun yana ${per}. Hozir turgan joyingizdan hisobladik.` : `От вас до «Старой» ${kmText(km)}. До 1 км — ${per}, за каждый следующий км ещё ${per}. Считаем от места, где вы сейчас.`;
  }
  return h('div.card', null, h('b', null, title), h('p.muted', null, text), g.state === 'wait' ? h('div.progress') : h('button.small', { type: 'button', onclick: () => measure(true) }, icon('target', 18), t('recount')));
}
const kmTo = (g, lat, lon) => {
  const rad = (v) => v * Math.PI / 180;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(Math.sin(rad(lat - g.lat) / 2) ** 2 + Math.cos(rad(g.lat)) * Math.cos(rad(lat)) * Math.sin(rad(lon - g.lon) / 2) ** 2)));
};
function locate(quiet) {
  const browser = () => new Promise((done) => {
    if (!navigator.geolocation) return done({ state: 'failed' });
    navigator.geolocation.getCurrentPosition((p) => done({ lat: p.coords.latitude, lon: p.coords.longitude, off: p.coords.accuracy }),
      (e) => done({ state: e.code === 1 ? 'denied' : 'failed' }), { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  });
  const lm = since('8.0') && tg.LocationManager;
  if (!lm) return browser();
  return new Promise((done) => {
    const go = () => (!lm.isLocationAvailable ? (quiet ? done({ state: 'failed' }) : browser().then(done)) : lm.getLocation((p) => done(p ? { lat: p.latitude, lon: p.longitude, off: p.horizontal_accuracy } : { state: 'denied' })));
    lm.isInited ? go() : lm.init(go);
  });
}
async function measure(byTap) {
  const lm = since('8.0') && tg.LocationManager;
  if (byTap && S.geo?.state === 'denied' && lm && lm.isAccessRequested && !lm.isAccessGranted) { lm.openSettings(); }
  S.geo = { state: 'wait' }; paint();
  const g = await locate();
  const c = S.conf;
  // «Примерная» геолокация ошибается на километры: сумму по ней не считаем.
  S.geo = g.lat == null ? g : g.off > 200 ? { state: 'rough' } : { ...g, km: kmTo(g, c.stop_lat, c.stop_lon) };
  paint();
}

// Направление по месту: едет от того пятака, к которому ближе. Разрешение Telegram спросит
// один раз. Старый Telegram спрашивал бы каждый раз, там определяем только по нажатию.
async function findSide(byTap) {
  const lm = since('8.0') && tg.LocationManager;
  if (!lm && !byTap) { S.side = 'ask'; paint(false); return; }
  if (byTap && S.side === 'denied' && lm && lm.isAccessRequested && !lm.isAccessGranted) lm.openSettings();
  S.side = 'wait'; paint(false);
  const g = await Promise.race([locate(!byTap), new Promise((done) => setTimeout(() => done({ state: 'failed' }), 25000))]);
  // Пока искали, человек мог выбрать направление или машину сам.
  if (S.side !== 'wait') return;
  if (S.draft) { S.side = null; return; }
  if (g.lat == null) { S.side = g.state; paint(false); return; }
  const a = kmTo(g, S.conf.city_lat, S.conf.city_lon), b = kmTo(g, S.conf.stop_lat, S.conf.stop_lon);
  S.side = Math.min(a, b) > MAX_KM ? 'far' : 'ok';
  if (S.side === 'far' || S.rev === b < a) { paint(false); return; }
  S.rev = b < a; S.trips = null; paint(); await refresh();
}
const SIDE = { wait: 'geoSearching', ok: 'geoOk', far: 'geoFar', denied: 'geoDenied', failed: 'geoFailed', ask: 'side_ask' };
const sideNote = () => S.side && (['wait', 'ok', 'far'].includes(S.side)
  ? h('p.where', null, icon('target', 16), t(SIDE[S.side]))
  : h('button.small', { type: 'button', onclick: () => findSide(true) }, icon('target', 18), t(SIDE[S.side])));

// Без разрешения бот не сможет написать о выезде. Тем, кто его уже запускал, вопрос не покажется.
const canWrite = () => new Promise((done) => {
  if (who?.allows_write_to_pm || !since('6.9')) return done();
  tg.requestWriteAccess((ok) => { if (ok) who.allows_write_to_pm = true; done(); });
});
async function askPhone() {
  if (!await ask(t('phone_q'), t('phone_why'), [{ label: t('phone_send'), value: true, main: true, icon: 'phone' }, { label: t('no'), value: false, quiet: true }])) return false;
  if (!since('6.9')) { openChat(`https://t.me/${BOT}?start=phone`); return false; }
  if (!await new Promise((done) => tg.requestContact((ok) => done(ok)))) return false;
  // Номер уходит боту сообщением, на сервере он появится через секунду-другую.
  for (let i = 0; i < 12; i++) {
    await loadMe();
    if (S.me.phone) return true;
    await new Promise((r) => setTimeout(r, 800));
  }
  toast(t('phone_lost'));
  return false;
}
async function book(swap) {
  const D = S.draft, d = D.d;
  const need = (key, text) => { toast(text); document.querySelector(`[name=${key}]`)?.focus(); };
  if (D.home) {
    if (S.geo?.km == null) return toast(t(S.geo?.state === 'wait' ? 'homeCounting' : 'no_location'));
    if (S.geo.km > S.conf.home_max_km) return toast(errText('too_far'));
    if (!D.address.trim()) return need('address', t('homeAddressNeeded'));
  }
  if (D.other && !D.name.trim()) return need('name', t('needName'));
  if (D.other && D.phone.replace(/\D/g, '').length < 9) return need('phone', errText('bad_phone'));
  // Едет другой или выезд нескоро: телефон может быть не там, откуда забирать.
  if (D.home && (D.other || at(d) > Date.now() + 120 * MIN)) {
    const here = await ask(t('homeHereQ'), t('homeHereWhy'), [{ label: t('homeHereYes'), value: true, main: true }, { label: t('homeHereNo'), value: false }]);
    if (here == null) return;
    if (!here) { set({ home: false }); return toast(t('homeHereStop')); }
  }
  if (!S.me.gender) {
    const g = await ask(t('genderQ'), t('genderWhy'), [{ label: t('male'), value: 'm', icon: 'man' }, { label: t('female'), value: 'f', icon: 'woman' }]);
    if (!g) return;
    await rpc('set_profile', { p_gender: g });
    S.me.gender = g;
    if (!D.other) set({ genders: g + D.genders.slice(1) });
  }
  if (!S.me.phone && !await askPhone()) return;
  await canWrite();
  try {
    const r = await rpc('book_trip', {
      p_trip: d.id, p_seats: D.genders.length, p_genders: D.genders, p_pay: D.card ? 'card' : 'cash', p_bag: D.bag, p_switch: swap,
      p_from_home: D.home, p_lat: D.home ? S.geo.lat : null, p_lon: D.home ? S.geo.lon : null, p_address: D.home ? D.address.trim() : null,
      p_name: D.other ? D.name.trim() : null, p_phone: D.other ? D.phone.trim() : null,
    });
    if (!r?.id) throw new Fail('driver_busy'); // у водителя не хватило баланса на сбор
  } catch (e) {
    // Уже есть бронь в эту сторону: пересесть можно одной кнопкой.
    if (e.code === 'one_booking' && !swap) { if (await sure(t('switchQ'), t('switchYes'))) await book(true); return; }
    // Пока выбирал, машина уехала или заполнилась: показываем свежий список.
    if (['paused', 'banned'].includes(e.code)) { await loadMe(); closeTrip(); }
    if (['no_trip', 'no_seats', 'trip_started', 'driver_busy', 'home_off', 'home_late'].includes(e.code)) { closeTrip(); refresh(); }
    throw e;
  }
  buzz('success');
  S.more = false; D.back = 0;
  await refresh();
  closeTrip();
  toast(t('booked'));
}

// ---------------------------------------------------------------- показать и обновлять
let shown = '', busy = false;
function paint(force = true) {
  if (S.draft && !force) return; // пока человек выбирает, экран под рукой не меняем
  const key = S.draft ? '' : JSON.stringify([S.trips, S.mine, S.waits, S.error, S.lang, S.rev, S.side, S.more, S.me?.bot_off, stopText(), Math.floor(Date.now() / MIN)]);
  if (!force && key === shown) return;
  shown = key;
  app.replaceChildren(...(S.draft ? tripView() : listView()).flat(Infinity).filter(Boolean));
  bar.replaceChildren(...(S.draft ? tripBar().filter(Boolean) : []));
  bar.hidden = !S.draft;
}
// Одно действие за раз: второе нажатие, пока сервер думает, ничего не делает.
const work = (job) => async () => {
  if (busy) return;
  busy = true; document.body.classList.add('busy');
  try { await job(); } catch (e) { if (!e.code) console.error(e); oops(e); } finally { busy = false; document.body.classList.remove('busy'); }
};
let hint = false;
async function begin(again = true) {
  S.error = '';
  try {
    const [, conf] = await Promise.all([loadMe(), call('GET', '/rest/v1/settings?select=home_per_km,home_max_km,stop_lat,stop_lon,city_lat,city_lon')]);
    S.conf = conf[0];
    S.lang = S.me.lang; document.documentElement.lang = S.lang;
  } catch (e) {
    // Сохранённый вход больше не действует: входим заново по подписи Telegram.
    if (e.code === 'auth' && again && session) { session = null; store.set(null); return begin(false); }
    S.error = errText(e.code); paint(); return;
  }
  await refresh();
  if (!hint && !S.error && !S.mine.length && !S.side) { hint = true; findSide(false); }
}

if (!who) {
  app.replaceChildren(h('div.card.out', null, h('img', { src: 'icon.svg', alt: '', width: 72, height: 72 }), h('h1', null, `${EXTRA.uz.out_t}\n${EXTRA.ru.out_t}`),
    h('p.muted', null, EXTRA.uz.out_why), h('p.muted', null, EXTRA.ru.out_why), h('a.btn.main', { href: `https://t.me/${BOT}` }, EXTRA.uz.out_go)));
  return;
}
document.documentElement.lang = S.lang;
try {
  tg.ready(); tg.expand();
  if (since('6.1')) { tg.setHeaderColor('#F4F2EC'); tg.setBackgroundColor('#F4F2EC'); tg.BackButton.onClick(() => layers[layers.length - 1]?.()); }
  if (since('7.7')) tg.disableVerticalSwipes();
  if (since('7.10')) tg.setBottomBarColor('#F4F2EC');
} catch { /* старый Telegram: обойдёмся без украшений */ }
// Откуда едет: s — из Солдатского, t — из Тошкента. Приходит из сообщения бота или с QR-кода
// на пятаке. Без подсказки определяем по месту, а пока ищем: утром в Тошкент, после обеда обратно.
const from = new URLSearchParams(location.search).get('side') || start.get('start_param');
hint = from === 's' || from === 't'; // направление уже известно, место не спрашиваем
S.rev = from === 's' ? true : from === 't' ? false : new Date(Date.now() + TZ).getUTCHours() < 13;
paint(); begin();
setInterval(() => { if (document.visibilityState === 'visible' && S.me && !S.draft && !busy) refresh(); }, 15000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me && !S.draft) refresh(); });
// Пока открыта клавиатура, нижняя полоса только мешает.
document.addEventListener('focusin', (e) => { if (e.target.tagName === 'INPUT') document.body.classList.add('typing'); });
document.addEventListener('focusout', () => document.body.classList.remove('typing'));
})();
