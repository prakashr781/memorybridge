/* ═══════════════════════════════════════════════════════
   MEMORYBRIDGE — Gentle Dementia Care
   Supabase-backed: auth + portal data · localStorage cache
   ═══════════════════════════════════════════════════════ */
'use strict';

/* ══════════════ SUPABASE ══════════════ */
const SB_URL = 'https://rqvswogotxciipstivmq.supabase.co';
const SB_KEY = 'sb_publishable_1vbt5WMkR7C1KCkjb2VWbQ_WoIyx1GN';
const sb = window.supabase.createClient(SB_URL, SB_KEY);

let ME = null;        // {id, email, name, tfa}
let MY_CODES = [];    // portal codes I belong to
let DEMO = false;     // demo mode = local-only, no sync

/* ══════════════ STORAGE (local cache) ══════════════ */
const LS_KEY = 'gandharvika_v2';

let DB = loadDB();
function loadDB() {
  try {
    const d = JSON.parse(localStorage.getItem(LS_KEY));
    if (d && d.portals) return d;
  } catch (e) { /* fresh start */ }
  return { portals: {}, session: null };
}
function save() {
  localStorage.setItem(LS_KEY, JSON.stringify(DB));
  if (DB.session?.portal) syncPortal(DB.session.portal);
}

/* push the active portal's full document to Supabase (debounced) */
const syncTimers = {};
function syncPortal(code, immediate) {
  if (!ME || DEMO) return;
  clearTimeout(syncTimers[code]);
  const push = async () => {
    const p = DB.portals[code];
    if (!p) return;
    const { data: rows, error } = await sb.from('portals')
      .update({ name: p.name, data: p, updated_at: new Date().toISOString() })
      .eq('code', code)
      .select('code');
    if (error) {
      console.warn('portal sync failed:', error.message);
      if (!syncPortal._warned) { syncPortal._warned = true; toast('Could not save to cloud: ' + error.message); }
    } else if (!rows?.length) {
      console.warn('portal sync matched 0 rows for', code);
      if (!syncPortal._warned) { syncPortal._warned = true; toast('Could not save to cloud: portal missing — re-run schema.sql'); }
    }
  };
  if (immediate) { push(); return; }
  syncTimers[code] = setTimeout(push, 400);
}
window.addEventListener('pagehide', () => {
  if (DB.session?.portal) syncPortal(DB.session.portal, true);
});

async function loadProfile(user) {
  const { data } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (data) return { id: user.id, email: data.email, name: data.name, tfa: !!data.tfa };
  const prof = {
    id: user.id, email: user.email || '',
    name: user.user_metadata?.name || 'Friend', tfa: false,
  };
  try { await sb.from('profiles').upsert(prof); } catch (e) {}
  return prof;
}

async function loadMyPortals() {
  const { data: mem } = await sb.from('portal_members')
    .select('portal_code').eq('user_id', ME.id);
  MY_CODES = (mem || []).map(m => m.portal_code);
  if (!MY_CODES.length) { DB.portals = {}; return; }
  const { data: rows } = await sb.from('portals')
    .select('code, data').in('code', MY_CODES);
  DB.portals = {};
  (rows || []).forEach(r => { DB.portals[r.code] = { ...r.data, code: r.code }; });
}

/* ══════════════ HELPERS ══════════════ */
const $  = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const todayStr = () => new Date().toISOString().slice(0, 10);

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.add('hidden'), 2600);
}

function todayLine() {
  return new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}
function timeGreeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
function fmtTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
}
function fmtDate(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
function daysUntil(iso) {
  const a = new Date(todayStr() + 'T12:00:00'), b = new Date(iso + 'T12:00:00');
  return Math.round((b - a) / 86400000);
}
function daysAgo(n) {
  const d = new Date(); d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}
function nowHM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/* ══════════════ PORTAL MODEL ══════════════ */
function makeCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return DB.portals[c] ? makeCode() : c;
}

function emptyDay() {
  return {
    date: todayStr(), water: 0, brain: 0,
    meds: {}, routine: {}, mood: 0, moodNote: '', sleepHrs: 0, sleepQ: '',
    quizScore: null, famQuizScore: null, talkLog: [], dayDone: {},
  };
}

function newPortal(name, patientName) {
  const code = makeCode();
  DB.portals[code] = {
    name, code, patientName,
    address: '12 Blossom Lane, Rosewood',
    members: [],
    settings: { fs: 0, hc: false, rm: false, sound: 'chime', pin: '', bright: 0 },
    goals: { water: 8, brain: 2 },
    plan: {
      meds: [
        { id: uid(), name: 'Aricept 10mg',   slot: 'Morning',  time: '08:00' },
        { id: uid(), name: 'Calcium + D3',   slot: 'Morning',  time: '09:00' },
        { id: uid(), name: 'Blood pressure', slot: 'Afternoon', time: '13:30' },
        { id: uid(), name: 'Melatonin 3mg',  slot: 'Bedtime',  time: '20:30' },
      ],
      routine: [
        { id: uid(), title: 'Morning walk',       slot: 'Morning',   time: '07:30' },
        { id: uid(), title: 'Puzzle time',         slot: 'Morning',   time: '10:00' },
        { id: uid(), title: 'Look at photo album', slot: 'Afternoon', time: '15:00' },
        { id: uid(), title: 'Afternoon snack',     slot: 'Afternoon', time: '16:00' },
        { id: uid(), title: 'Old songs on the radio', slot: 'Evening', time: '18:00' },
      ],
    },
    day: emptyDay(),
    history: {},
    activity: [{ ts: Date.now(), text: 'Portal created 🏡' }],
    memories: [
      { id: uid(), emoji: '💒', cap: 'My wedding day, 1972', grad: 'g1', by: 'Ananya', story: 'Rosie married Raju in a small garden ceremony. She wore her mother\'s pink sari and it rained just as they said their vows — everyone said it was lucky.' },
      { id: uid(), emoji: '👶', cap: 'Baby Ananya',          grad: 'g2', by: 'Arjun',  story: 'Ananya came home on a spring morning. Rosie says she slept through her first night and never did again.' },
      { id: uid(), emoji: '🌹', cap: 'My rose garden',       grad: 'g3', by: 'Meera',  story: 'Forty years of roses. The pink one by the gate is called "Rosie\'s Blush" — the grandchildren named it.' },
      { id: uid(), emoji: '🐱', cap: 'My cat Whiskers',      grad: 'g4', by: 'Priya',  story: 'Whiskers ruled the house for 17 years and always sat on the newspaper exactly when Rosie wanted to read it.' },
      { id: uid(), emoji: '🏖️', cap: 'Goa trip with family', grad: 'g5', by: 'Ananya', story: 'The whole family on the beach, 2019. Rosie danced in the waves and beat everyone at cards that night.' },
      { id: uid(), emoji: '🎂', cap: 'My 75th birthday',     grad: 'g6', by: 'Priya',  story: 'Three cakes, one very surprised grandmother. The whole street came.' },
    ],
    queue: [],
    family: [
      { id: uid(), name: 'Ananya', rel: 'Daughter', emoji: '👩', nick: 'Anu', hobbies: 'Gardening, old films', topics: 'Her garden, the grandkids, old songs', tips: 'Call in the evening; she loves voice calls over text', phone: '555-0111' },
      { id: uid(), name: 'Arjun',  rel: 'Son',      emoji: '👨', nick: 'Arju', hobbies: 'Cooking, cricket', topics: 'His cooking experiments, work stories', tips: 'Send photos of food — she always asks what he ate', phone: '555-0112' },
      { id: uid(), name: 'Priya',  rel: 'Granddaughter', emoji: '👧', nick: 'Piu', hobbies: 'Painting, singing', topics: 'School, her art, songs they both know', tips: 'Video calls work best; show her your drawings', phone: '555-0113' },
      { id: uid(), name: 'Meera',  rel: 'Caregiver', emoji: '👩‍⚕️', nick: 'Meera-di', hobbies: 'Yoga, reading', topics: 'Daily routine, medicines, how the day went', tips: 'She is here every day 8 AM – 6 PM', phone: '555-0142' },
    ],
    events: [
      { id: uid(), title: 'Ananya visits for lunch', date: daysAgo(-3),  who: 'Ananya', emoji: '🍽️' },
      { id: uid(), title: 'Dr. Kapoor checkup',      date: daysAgo(-7),  who: 'Meera',   emoji: '🩺' },
      { id: uid(), title: 'Priya video call',        date: daysAgo(-2),  who: 'Priya',   emoji: '📱' },
      { id: uid(), title: 'Family picnic',           date: daysAgo(-14), who: 'Everyone', emoji: '🧺' },
    ],
    exams: [],
  };
  return code;
}

function P() { return DB.portals[DB.session?.portal]; }
function user() { return ME; }

/* day rollover — snapshot yesterday into history, reset today */
function touchDay() {
  const p = P(); if (!p) return;
  const d = p.day;
  if (d.date === todayStr()) return;
  p.history[d.date] = {
    water: d.water, brain: d.brain,
    medsDone: Object.values(d.meds).filter(Boolean).length,
    medsTotal: p.plan.meds.length,
    routineDone: Object.values(d.routine).filter(Boolean).length,
    quiz: d.quizScore != null, mood: d.mood, sleepHrs: d.sleepHrs,
  };
  p.day = emptyDay();
  reminded.clear();
  save();
}

function hist(dateIso) {
  const p = P();
  if (dateIso === todayStr()) {
    const d = p.day;
    return { water: d.water, brain: d.brain,
      medsDone: Object.values(d.meds).filter(Boolean).length, medsTotal: p.plan.meds.length,
      routineDone: Object.values(d.routine).filter(Boolean).length,
      quiz: d.quizScore != null, mood: d.mood, sleepHrs: d.sleepHrs };
  }
  return p.history[dateIso] || { water: 0, brain: 0, medsDone: 0, medsTotal: p.plan.meds.length, routineDone: 0, quiz: false, mood: 0, sleepHrs: 0 };
}

function streakOf(fn) {
  let n = 0;
  for (let i = 0; i < 60; i++) {
    const h = hist(daysAgo(i));
    if (fn(h)) n++;
    else if (i === 0) continue; /* today still in progress — don't break the streak */
    else break;
  }
  return n;
}

function logActivity(text) {
  const p = P(); if (!p) return;
  p.activity.unshift({ ts: Date.now(), text });
  if (p.activity.length > 60) p.activity.length = 60;
  save();
}

function timeAgo(ts) {
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/* ══════════════ STATE ══════════════ */
const state = { view: 'elderly', screen: 'home', param: null, stack: [], unlocked: false };
const reminded = new Set();

/* ══════════════ AUDIO ══════════════ */
let AC = null, soundNodes = null, playingSound = null;
function audio() { return AC || (AC = new (window.AudioContext || window.webkitAudioContext)()); }

function reminderSound() {
  const kind = P()?.settings.sound || 'chime';
  try {
    const ac = audio();
    const notes = { chime: [880, 1108, 1318], bell: [660, 660, 660], gentle: [523, 659, 784] }[kind] || [880, 1108, 1318];
    notes.forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0, ac.currentTime + i * 0.22);
      g.gain.linearRampToValueAtTime(0.22, ac.currentTime + i * 0.22 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + i * 0.22 + 0.9);
      o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + i * 0.22); o.stop(ac.currentTime + i * 0.22 + 1);
    });
  } catch (e) { /* audio unavailable */ }
}

function noiseBuffer(ac) {
  const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

const SOUND_MAKERS = {
  rain(ac, out) {
    const src = ac.createBufferSource(); src.buffer = noiseBuffer(ac); src.loop = true;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    src.connect(hp).connect(lp).connect(out); src.start();
  },
  ocean(ac, out) {
    const src = ac.createBufferSource(); src.buffer = noiseBuffer(ac); src.loop = true;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    const g = ac.createGain(); g.gain.value = 0.4;
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.12;
    const lg = ac.createGain(); lg.gain.value = 0.35;
    lfo.connect(lg).connect(g.gain); lfo.start();
    src.connect(lp).connect(g).connect(out); src.start();
  },
  wind(ac, out) {
    const src = ac.createBufferSource(); src.buffer = noiseBuffer(ac); src.loop = true;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 400; bp.Q.value = 0.6;
    const lfo = ac.createOscillator(); lfo.frequency.value = 0.07;
    const lg = ac.createGain(); lg.gain.value = 200;
    lfo.connect(lg).connect(bp.frequency); lfo.start();
    src.connect(bp).connect(out); src.start();
  },
  chimes(ac, out) {
    const notes = [523, 659, 784, 1046];
    let i = 0;
    const t = setInterval(() => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = notes[i++ % notes.length]; o.type = 'sine';
      g.gain.setValueAtTime(0.12, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 2.2);
      o.connect(g).connect(out); o.start(); o.stop(ac.currentTime + 2.4);
    }, 1400);
    out._timer = t;
  },
};

function toggleSound(kind) {
  if (playingSound === kind) { stopSound(); return render(); }
  stopSound();
  try {
    const ac = audio();
    const g = ac.createGain(); g.gain.value = 0.5; g.connect(ac.destination);
    SOUND_MAKERS[kind](ac, g);
    soundNodes = { out: g };
    playingSound = kind;
  } catch (e) { toast('Sound is not available on this device'); }
  render();
}
function stopSound() {
  if (soundNodes) {
    if (soundNodes.out._timer) clearInterval(soundNodes.out._timer);
    try { soundNodes.out.disconnect(); } catch (e) {}
    soundNodes = null;
  }
  playingSound = null;
}

/* ══════════════ AUTH FLOW ══════════════ */
const auth = { mode: 'welcome', email: '', code: '', tfa: false };

function renderAuth() {
  const el = $('#auth-screen');
  const brand = `
    <div class="logo-bloom">🧠</div>
    <h1 class="app-title">MemoryBridge</h1>
    <p class="app-tagline">Bridging memories &amp; care 🧠</p>`;

  const err = auth.err ? `<div class="auth-err">${esc(auth.err)}</div>` : '';

  const screens = {
    welcome: () => `
      ${brand}
      <div class="role-cards">
        <button class="role-card" onclick="authGo('signin')">
          <span class="role-emoji">🔑</span>
          <span class="role-name">Sign in</span>
          <span class="role-desc">I already have an account</span>
        </button>
        <button class="role-card" onclick="authGo('signup')">
          <span class="role-emoji">🌱</span>
          <span class="role-name">Create new user</span>
          <span class="role-desc">Start a new account &amp; portal</span>
        </button>
      </div>
      <p class="login-foot"><button class="link-btn" onclick="demoLogin()">Just looking? Explore the demo →</button></p>`,

    signin: () => `
      ${brand}
      <h2 class="auth-h2">Welcome back 💗</h2>
      <p class="auth-sub">Sign in to your care portal</p>
      ${err}
      <div class="field"><label>Email</label><input id="a-email" type="email" placeholder="you@family.com" /></div>
      <div class="field"><label>Password</label><input id="a-pass" type="password" placeholder="••••••••" onkeydown="if(event.key==='Enter')doSignin()" /></div>
      <button class="btn btn-pink btn-big btn-block" onclick="doSignin()">Sign in</button>
      <p class="login-foot">
        <button class="link-btn" onclick="authGo('forgot')">Forgot password?</button><br/>
        <button class="link-btn" onclick="authGo('welcome')">← Back</button>
      </p>`,

    signup: () => `
      ${brand}
      <h2 class="auth-h2">Create account 🌱</h2>
      <p class="auth-sub">You'll set up or join a portal next</p>
      ${err}
      <div class="field"><label>Your name</label><input id="a-name" placeholder="e.g. Ananya" /></div>
      <div class="field"><label>Email</label><input id="a-email" type="email" placeholder="you@family.com" /></div>
      <div class="field"><label>Password (6+ characters)</label><input id="a-pass" type="password" placeholder="••••••••" /></div>
      <div class="switch-row">Enable two-factor authentication
        <button class="tgl ${auth.tfa ? 'on' : ''}" id="a-tfa" onclick="this.classList.toggle('on')"></button>
      </div>
      <button class="btn btn-pink btn-big btn-block" onclick="doSignup()">Create account</button>
      <p class="login-foot"><button class="link-btn" onclick="authGo('welcome')">← Back</button></p>`,

    forgot: () => `
      ${brand}
      <h2 class="auth-h2">Reset password 🔑</h2>
      <p class="auth-sub">Enter your email and we'll send a reset link</p>
      ${err}
      <div class="field"><label>Email</label><input id="a-email" type="email" placeholder="you@family.com" /></div>
      <button class="btn btn-pink btn-big btn-block" onclick="doForgot()">Send reset link</button>
      <p class="login-foot"><button class="link-btn" onclick="authGo('signin')">← Back to sign in</button></p>`,

    newpass: () => `
      ${brand}
      <h2 class="auth-h2">Choose a new password 🔑</h2>
      <p class="auth-sub">You opened the reset link — set a new password</p>
      ${err}
      <div class="field"><label>New password (6+ characters)</label><input id="a-pass" type="password" placeholder="••••••••" /></div>
      <button class="btn btn-pink btn-big btn-block" onclick="doNewPass()">Save password</button>`,

    confirm: () => `
      ${brand}
      <h2 class="auth-h2">Check your inbox 📬</h2>
      <p class="auth-sub">We emailed ${esc(auth.email)} a confirmation link — open it, then sign in.</p>
      <button class="btn btn-pink btn-big btn-block" onclick="authGo('signin')">Go to sign in</button>`,

    twofa: () => `
      ${brand}
      <h2 class="auth-h2">Two-factor check 🔐</h2>
      <p class="auth-sub">We sent a code to your phone</p>
      <div class="auth-note">Demo mode — your code is <b>${auth.code}</b></div>
      ${err}
      <div class="field"><label>6-digit code</label><input id="a-code" inputmode="numeric" placeholder="••••••" onkeydown="if(event.key==='Enter')doTfa()" /></div>
      <button class="btn btn-pink btn-big btn-block" onclick="doTfa()">Verify</button>
      <p class="login-foot"><button class="link-btn" onclick="authGo('signin')">← Back</button></p>`,

    onboard: () => `
      ${brand}
      <h2 class="auth-h2">Set up your portal 🏡</h2>
      <p class="auth-sub">A portal is one loved person's private space</p>
      ${err}
      <div class="role-cards">
        <button class="role-card" onclick="authGo('create')">
          <span class="role-emoji">🏡</span>
          <span class="role-name">Create a portal</span>
          <span class="role-desc">Start fresh for someone you care for</span>
        </button>
        <button class="role-card" onclick="authGo('join')">
          <span class="role-emoji">🔗</span>
          <span class="role-name">Join a portal</span>
          <span class="role-desc">I have an invite code from the family</span>
        </button>
      </div>
      <button class="btn btn-ghost btn-block" style="margin-top:18px" onclick="signOut()">Sign out</button>`,

    create: () => `
      ${brand}
      <h2 class="auth-h2">Create a portal 🏡</h2>
      <p class="auth-sub">Name the space &amp; tell us who it's for</p>
      ${err}
      <div class="field"><label>Portal name</label><input id="a-pname" placeholder="e.g. Rosie's Garden" /></div>
      <div class="field"><label>Older person's first name</label><input id="a-elder" placeholder="e.g. Rosie" /></div>
      <button class="btn btn-pink btn-big btn-block" onclick="doCreatePortal()">Create portal</button>
      <p class="login-foot"><button class="link-btn" onclick="authGo('onboard')">← Back</button></p>`,

    join: () => `
      ${brand}
      <h2 class="auth-h2">Join a portal 🔗</h2>
      <p class="auth-sub">Ask the family for the 6-letter invite code</p>
      ${err}
      <div class="field"><label>Invite code</label><input id="a-code" placeholder="e.g. K7P2QX" style="text-transform:uppercase" /></div>
      <button class="btn btn-pink btn-big btn-block" onclick="doJoinPortal()">Join</button>
      <p class="login-foot"><button class="link-btn" onclick="authGo('onboard')">← Back</button></p>`,
  };

  el.innerHTML = `<div class="login-card">${screens[auth.mode]()}</div>`;
  el.classList.add('active');
  $('#app-shell').classList.remove('active');
}

function authGo(mode) { auth.mode = mode; auth.err = ''; renderAuth(); }
function genCode() { return String(Math.floor(100000 + Math.random() * 900000)); }

async function doSignup() {
  const name = $('#a-name').value.trim(), email = $('#a-email').value.trim().toLowerCase(), pass = $('#a-pass').value;
  if (!name || !email.includes('@')) return auth.err = 'Please enter your name and a valid email', renderAuth();
  if (pass.length < 6) return auth.err = 'Password needs at least 6 characters', renderAuth();
  auth.tfa = $('#a-tfa').classList.contains('on');
  auth.email = email;
  const { data, error } = await sb.auth.signUp({
    email, password: pass, options: { data: { name } },
  });
  if (error) return auth.err = error.message, renderAuth();
  if (!data.session) return authGo('confirm');   // email confirmation enabled in Supabase
  ME = { id: data.user.id, email, name, tfa: auth.tfa };
  await sb.from('profiles').upsert({ id: ME.id, email, name, tfa: auth.tfa });
  toast(`Welcome, ${name}! 🌷`);
  authGo('onboard');
}

async function doSignin() {
  const email = $('#a-email').value.trim().toLowerCase(), pass = $('#a-pass').value;
  const { data, error } = await sb.auth.signInWithPassword({ email, password: pass });
  if (error) return auth.err = 'Email or password is incorrect', renderAuth();
  ME = await loadProfile(data.user);
  if (!ME.email) ME.email = email;
  auth.email = email;
  if (ME.tfa) { auth.code = genCode(); authGo('twofa'); }
  else finishSignin();
}

function doTfa() {
  if ($('#a-code').value.trim() !== auth.code) return auth.err = 'That code is not right — try again', renderAuth();
  finishSignin();
}

async function finishSignin() {
  await loadMyPortals();
  const keep = MY_CODES.includes(DB.session?.portal) ? DB.session.portal : MY_CODES[0];
  DB.session = { portal: keep || null };
  save();
  if (!DB.session.portal) authGo('onboard');
  else enterApp();
}

async function doForgot() {
  const email = $('#a-email').value.trim().toLowerCase();
  if (!email.includes('@')) return auth.err = 'Please enter your email', renderAuth();
  await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  toast('Reset link sent — check your inbox 📬');
  authGo('signin');
}

async function doNewPass() {
  const pass = $('#a-pass').value;
  if (pass.length < 6) return auth.err = 'Password needs at least 6 characters', renderAuth();
  const { error } = await sb.auth.updateUser({ password: pass });
  if (error) return auth.err = error.message, renderAuth();
  toast('Password updated! Welcome back 💗');
  const { data: { session } } = await sb.auth.getSession();
  ME = await loadProfile(session.user);
  finishSignin();
}

async function doCreatePortal() {
  const name = $('#a-pname').value.trim(), elder = $('#a-elder').value.trim();
  if (!name || !elder) return auth.err = 'Please fill in both names', renderAuth();
  const code = await cloudCreatePortal(name, elder);
  if (!code) return auth.err = 'Could not create the portal — try again', renderAuth();
  DB.session.portal = code;
  save();
  toast(`Portal created — invite code ${code} 💌`);
  enterApp();
}

async function doJoinPortal() {
  const code = $('#a-code').value.trim().toUpperCase();
  const ok = await cloudJoinPortal(code);
  if (!ok) return auth.err = 'No portal found with that code', renderAuth();
  DB.session.portal = code;
  save();
  toast(`Welcome to ${DB.portals[code].name}! 💗`);
  enterApp();
}

async function cloudCreatePortal(name, elder) {
  const code = newPortal(name, elder);
  const p = DB.portals[code];
  p.members.push({ name: ME.name, email: ME.email, role: 'Owner' });
  // membership first — the portal insert's RETURNING needs the select policy to pass
  const { error: mErr } = await sb.from('portal_members')
    .insert({ user_id: ME.id, portal_code: code, role: 'Owner', name: ME.name, email: ME.email });
  if (mErr) { delete DB.portals[code]; return null; }
  const { error } = await sb.from('portals')
    .insert({ code, name, owner_id: ME.id, data: p });
  if (error) {
    delete DB.portals[code];
    await sb.from('portal_members').delete().eq('user_id', ME.id).eq('portal_code', code);
    return null;
  }
  MY_CODES.push(code);
  return code;
}

async function cloudJoinPortal(code) {
  const { data } = await sb.rpc('portal_invite_lookup', { invite_code: code });
  if (!data?.length) return null;
  await sb.from('portal_members')
    .insert({ user_id: ME.id, portal_code: code, role: 'Family', name: ME.name, email: ME.email });
  const { data: row } = await sb.from('portals').select('data').eq('code', code).single();
  if (!row) return null;
  DB.portals[code] = { ...row.data, code };
  if (!DB.portals[code].members.some(m => m.email === ME.email)) {
    DB.portals[code].members.push({ name: ME.name, email: ME.email, role: 'Family' });
  }
  if (!MY_CODES.includes(code)) MY_CODES.push(code);
  return code;
}

function signOut() {
  stopSound();
  if (DB.session?.portal) syncPortal(DB.session.portal, true);
  if (!DEMO) sb.auth.signOut();
  ME = null; MY_CODES = []; DEMO = false;
  DB = { portals: {}, session: null };
  save();
  reminderQueue = [];
  ['reminder-overlay', 'sos-overlay', 'sheet-overlay', 'pin-overlay']
    .forEach(id => document.getElementById(id).classList.add('hidden'));
  authGo('welcome');
}

function demoLogin() {
  DEMO = true;
  ME = { id: 'demo', email: 'demo@memorybridge.app', name: 'Ananya', tfa: false };
  MY_CODES = Object.keys(DB.portals);
  if (!MY_CODES.length) {
    const code = newPortal("Rosie's Garden", 'Rosie');
    DB.portals[code].members.push({ name: 'Ananya', email: ME.email, role: 'Owner' });
    MY_CODES = [code];
  }
  DB.session = { portal: MY_CODES[0] };
  save();
  toast('Demo portal loaded 🌸');
  enterApp();
}

/* ══════════════ APP SHELL ══════════════ */
function enterApp() {
  applySettings();
  state.view = 'elderly';
  state.stack = ['home'];
  state.screen = 'home';
  state.unlocked = false;
  touchDay();
  $('#auth-screen').classList.remove('active');
  $('#app-shell').classList.add('active');
  $('#portal-name').textContent = P().name;
  renderSwitch();
  render();
  window.scrollTo(0, 0);
}

function applySettings() {
  const s = P()?.settings; if (!s) return;
  document.documentElement.className = ['', 'fs-1', 'fs-2', 'fs-3'][s.fs] || '';
  document.body.classList.toggle('hc', !!s.hc);
  document.body.classList.toggle('rm', !!s.rm);
  document.documentElement.style.filter = ['', 'brightness(.86)', 'brightness(1.07)'][s.bright || 0];
}

function renderSwitch() {
  $$('#view-switch .vs-btn').forEach(b => {
    const v = b.dataset.view;
    b.classList.toggle('active', v === state.view);
    b.classList.toggle('locked', !!P()?.settings.pin && v !== 'elderly' && state.view === 'elderly' && !state.unlocked);
  });
  document.body.classList.toggle('elderly-mode', state.view === 'elderly');
}

function requestView(v) {
  if (v === state.view) return;
  if (state.view === 'elderly' && P().settings.pin && !state.unlocked) {
    openPin({
      title: 'Enter PIN 🔒',
      sub: 'Ask a caregiver or family member for the PIN to leave this view',
      onOk: () => { state.unlocked = true; switchView(v); },
    });
    return;
  }
  switchView(v);
}
function switchView(v) {
  state.view = v;
  state.stack = [v === 'elderly' ? 'home' : 'dash'];
  state.screen = state.stack[0];
  renderSwitch();
  render();
  window.scrollTo(0, 0);
}

/* navigation */
function go(screen, param) { state.stack.push([screen, param]); syncTop(); render(); window.scrollTo(0, 0); }
function back() {
  if (state.screen === 'sounds') stopSound();
  state.stack.pop();
  if (!state.stack.length) state.stack.push(state.view === 'elderly' ? 'home' : 'dash');
  syncTop(); render(); window.scrollTo(0, 0);
}
function syncTop() {
  const top = state.stack[state.stack.length - 1];
  state.screen = top[0]; state.param = top[1];
}
function render() {
  touchDay();
  const views = { elderly: elderlyScreens, caregiver: caregiverScreens, family: familyScreens };
  const fn = views[state.view][state.screen] || views[state.view][state.view === 'elderly' ? 'home' : 'dash'];
  $('#view-area').innerHTML = fn(state.param);
}
const backBtn = () => `<button class="back-btn" onclick="back()">← Back</button>`;
const sosButton = () => `<button class="sos-big" onclick="openSos()">⚠️ EMERGENCY — Help</button>`;

/* ══════════════ SHEETS / PIN ══════════════ */
function openSheet(html) {
  $('#sheet-box').innerHTML = `<button class="x-btn" onclick="closeSheet()">✕</button>${html}`;
  $('#sheet-overlay').classList.remove('hidden');
}
function closeSheet() { $('#sheet-overlay').classList.add('hidden'); }

let pinCtx = null;
function openPin({ title, sub, onOk }) {
  pinCtx = { val: '', onOk };
  $('#pin-title').textContent = title;
  $('#pin-sub').textContent = sub || '';
  $('#pin-pad').innerHTML = [1,2,3,4,5,6,7,8,9,'',0,'⌫'].map(k =>
    k === '' ? '<span></span>' :
    `<button class="pin-key" onclick="pinKey('${k}')">${k}</button>`).join('');
  drawPinDots();
  $('#pin-overlay').classList.remove('hidden');
}
function drawPinDots() {
  $('#pin-dots').innerHTML = [0,1,2,3].map(i =>
    `<span class="pin-dot ${i < (pinCtx?.val.length || 0) ? 'full' : ''}"></span>`).join('');
}
function pinKey(k) {
  if (!pinCtx) return;
  if (k === '⌫') pinCtx.val = pinCtx.val.slice(0, -1);
  else if (pinCtx.val.length < 4) pinCtx.val += k;
  drawPinDots();
  if (pinCtx.val.length === 4) {
    const { onOk, val } = { onOk: pinCtx.onOk, val: pinCtx.val };
    if (val === P().settings.pin || !P().settings.pin) {
      closePin(); onOk();
    } else {
      pinCtx.val = '';
      setTimeout(drawPinDots, 50);
      $('#pin-sub').textContent = 'Not quite — try again 💗';
    }
  }
}
function closePin() { pinCtx = null; $('#pin-overlay').classList.add('hidden'); }

/* ══════════════ SOS ══════════════ */
function openSos() {
  $('#sos-title').textContent = 'Are you okay?';
  $('#sos-text').textContent = `Tap below and ${P().family[0]?.name || 'your caregiver'} & the family will come right away.`;
  $('#sos-confirm').textContent = 'YES, I need help';
  $('.sos-card').classList.remove('sent');
  $('#sos-overlay').classList.remove('hidden');
  reminderSound();
}
function closeSos() { $('#sos-overlay').classList.add('hidden'); }
function confirmSos() {
  $('.sos-card').classList.add('sent');
  $('#sos-title').textContent = 'Help is coming 💗';
  $('#sos-text').textContent = `Everyone in the family has been notified. Stay calm, dear ${P().patientName}.`;
  $('#sos-confirm').textContent = '✓ Everyone was notified';
  logActivity('🆘 SOS pressed — family notified');
  setTimeout(closeSos, 3200);
}

/* ══════════════ PORTAL SWITCHER ══════════════ */
function openPortalSheet() {
  openSheet(`
    <h2>Your portals 🏡</h2>
    <div class="sheet-list">
      ${MY_CODES.map(c => {
        const p = DB.portals[c];
        return `<button class="sheet-item ${c === DB.session.portal ? 'active' : ''}" onclick="switchPortal('${c}')">
          <span class="si-emoji">🏡</span>
          <div><div>${esc(p.name)}</div><div class="si-sub">for ${esc(p.patientName)} · code ${c}</div></div>
        </button>`;
      }).join('')}
    </div>
    <button class="btn btn-pink btn-block" onclick="sheetCreatePortal()">＋ Create a portal</button>
    <button class="btn btn-lav btn-block" onclick="sheetJoinPortal()">🔗 Join with invite code</button>
    <button class="btn btn-ghost btn-block" onclick="sheetRenamePortal()">✏️ Rename this portal</button>`);
}
function switchPortal(code) {
  DB.session.portal = code;
  save(); closeSheet();
  $('#portal-name').textContent = P().name;
  applySettings(); touchDay();
  state.stack = ['home']; syncTop();
  toast(`Now in ${P().name} 🌸`);
  render();
}
function sheetCreatePortal() {
  openSheet(`
    <h2>Create a portal 🏡</h2>
    <div class="field"><label>Portal name</label><input id="s-pname" placeholder="e.g. Rosie's Garden" /></div>
    <div class="field"><label>Older person's first name</label><input id="s-elder" placeholder="e.g. Rosie" /></div>
    <button class="btn btn-pink btn-big btn-block" onclick="doSheetCreate()">Create</button>`);
}
async function doSheetCreate() {
  const name = $('#s-pname').value.trim(), elder = $('#s-elder').value.trim();
  if (!name || !elder) return toast('Please fill in both names');
  if (DEMO) {
    const code = newPortal(name, elder);
    DB.portals[code].members.push({ name: ME.name, email: ME.email, role: 'Owner' });
    MY_CODES.push(code); save(); switchPortal(code);
    return toast(`Portal created — invite code ${code} 💌`);
  }
  const code = await cloudCreatePortal(name, elder);
  if (!code) return toast('Could not create the portal — try again');
  switchPortal(code);
  toast(`Portal created — invite code ${code} 💌`);
}
function sheetJoinPortal() {
  openSheet(`
    <h2>Join a portal 🔗</h2>
    <div class="field"><label>Invite code</label><input id="s-code" placeholder="e.g. K7P2QX" style="text-transform:uppercase" /></div>
    <button class="btn btn-pink btn-big btn-block" onclick="doSheetJoin()">Join</button>`);
}
async function doSheetJoin() {
  const code = $('#s-code').value.trim().toUpperCase();
  if (DEMO) {
    const p = DB.portals[code];
    if (!p) return toast('No portal found with that code');
    if (!MY_CODES.includes(code)) MY_CODES.push(code);
    save(); switchPortal(code); return;
  }
  const ok = await cloudJoinPortal(code);
  if (!ok) return toast('No portal found with that code');
  switchPortal(code);
}
function sheetRenamePortal() {
  openSheet(`
    <h2>Rename portal ✏️</h2>
    <div class="field"><label>Portal name</label><input id="s-pname" value="${esc(P().name)}" /></div>
    <button class="btn btn-pink btn-big btn-block" onclick="doSheetRename()">Save</button>`);
}
function doSheetRename() {
  const name = $('#s-pname').value.trim();
  if (!name) return toast('Please enter a name');
  P().name = name; save(); closeSheet();
  $('#portal-name').textContent = name;
  toast('Portal renamed 💗');
}

/* ══════════════ SETTINGS ══════════════ */
function openSettings() {
  const p = P(), s = p.settings;
  openSheet(`
    <h2>Settings ⚙️</h2>
    <div class="field"><label>Older person's name</label><input id="st-elder" value="${esc(p.patientName)}" /></div>
    <div class="field"><label>Portal name</label><input id="st-pname" value="${esc(p.name)}" /></div>
    <div class="field"><label>Home address</label><input id="st-addr" value="${esc(p.address)}" /></div>
    <div class="field"><label>Text size</label>
      <select id="st-fs">
        ${['Normal', 'Large', 'Larger', 'Largest'].map((l, i) => `<option value="${i}" ${s.fs === i ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    <div class="switch-row">High contrast <button class="tgl ${s.hc ? 'on' : ''}" id="st-hc" onclick="this.classList.toggle('on')"></button></div>
    <div class="switch-row">Reduce motion <button class="tgl ${s.rm ? 'on' : ''}" id="st-rm" onclick="this.classList.toggle('on')"></button></div>
    <div class="field"><label>Brightness</label>
      <select id="st-bright">
        ${['Normal', 'Soft / dim', 'Bright'].map((l, i) => `<option value="${i}" ${(s.bright || 0) === i ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    <div class="field"><label>Reminder sound</label>
      <select id="st-sound">
        ${[['chime', '🎐 Gentle chime'], ['bell', '🔔 Bell'], ['gentle', '🎵 Soft notes']].map(([v, l]) =>
          `<option value="${v}" ${s.sound === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    <div class="field"><label>View-lock PIN (4 digits — leaves the older person's view locked)</label>
      <input id="st-pin" inputmode="numeric" maxlength="4" value="${esc(s.pin)}" placeholder="Leave empty for no PIN" />
    </div>
    <button class="btn btn-pink btn-big btn-block" onclick="saveSettings()">Save settings</button>
    <button class="btn btn-danger btn-block" onclick="signOut()">Sign out</button>
    <p class="list-sub" style="text-align:center;margin-top:12px">${DEMO ? 'Demo mode — data is not saved to cloud' : `Signed in as ${esc(ME?.email || '')} · cloud sync on`}</p>`);
}
function saveSettings() {
  const p = P(), s = p.settings;
  p.patientName = $('#st-elder').value.trim() || p.patientName;
  p.name = $('#st-pname').value.trim() || p.name;
  p.address = $('#st-addr').value.trim();
  s.fs = Number($('#st-fs').value);
  s.hc = $('#st-hc').classList.contains('on');
  s.rm = $('#st-rm').classList.contains('on');
  s.bright = Number($('#st-bright').value);
  s.sound = $('#st-sound').value;
  s.pin = $('#st-pin').value.replace(/\D/g, '').slice(0, 4);
  if (s.pin.length && s.pin.length < 4) return toast('PIN must be 4 digits (or empty)');
  save(); closeSheet();
  $('#portal-name').textContent = p.name;
  applySettings(); renderSwitch(); render();
  toast('Settings saved 💗');
}

/* ═══════════════════════════════════════════════════
   OLDER PERSON'S VIEW
   ═══════════════════════════════════════════════════ */
const ring = (pct, color, label) => {
  const r = 40, c = 2 * Math.PI * r;
  return `<div class="ring"><svg width="92" height="92">
    <circle class="ring-bg" cx="46" cy="46" r="${r}" fill="none" stroke-width="10"/>
    <circle class="ring-fg" cx="46" cy="46" r="${r}" fill="none" stroke="${color}" stroke-width="10"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(1, pct))}"/>
  </svg><div class="ring-label-in">${label}</div></div>`;
};

const MOODS = [['😊', 'Happy', 5], ['🙂', 'Calm', 4], ['😌', 'Tired', 3], ['😟', 'Confused', 2], ['😢', 'Sad', 1]];
const moodEmoji = v => (MOODS.find(m => m[2] === v) || ['🙂', '—'])[0];

const elderlyScreens = {
  /* ── HOME ── */
  home() {
    const p = P(), d = p.day;
    const waterPct = p.goals.water ? d.water / p.goals.water : 0;
    const brainPct = p.goals.brain ? d.brain / p.goals.brain : 0;
    const sections = [
      ['Every day', [
        ['meds',    '💊', 'Medicines',   `${Object.values(d.meds).filter(Boolean).length}/${p.plan.meds.length} taken`],
        ['intake',  '🥤', 'Water & Food', `${d.water}/${p.goals.water} glasses`],
        ['mood',    '😊', 'How I Feel',   d.mood ? `${moodEmoji(d.mood)} logged` : 'tap to share'],
        ['sleep',   '🛏️', 'How I Slept',  d.sleepHrs ? `${d.sleepHrs}h` : 'last night'],
        ['day',     '✅', 'My Day',        'check things off'],
        ['talklog', '🎤', 'Talk to Log',  'speak, it writes'],
      ]],
      ['Keep my brain sharp', [
        ['brain',   '🧠', 'Brain Check',  d.quizScore != null ? `${d.quizScore}/5 today` : 'a little quiz'],
        ['famquiz', '👨‍👩‍👧', 'Family Quiz', 'who is this?'],
        ['streaks', '🔥', 'My Streaks',   'your badges'],
      ]],
      ['Family & memories', [
        ['memories', '🖼️', 'My Memories',   'photos & stories'],
        ['family',   '👪', 'My Family',      'tap a face to call'],
        ['events',   '📅', 'Family Events',  'countdowns'],
      ]],
      ['To feel better', [
        ['talkout', '💬', 'Talk It Out',   'a kind listener'],
        ['sounds',  '🎧', 'Calm Sounds',   playingSound ? 'playing…' : 'relax & rest'],
      ]],
      ['If I need help', [
        ['where',   '🧭', 'Where Am I?',      'you are safe'],
        ['comfort', '⚙️', 'Comfort Settings', 'make it yours'],
      ]],
    ];
    const nowTime = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const progRing = (pct, stroke, track, icon, big, small) => {
      const r = 62, c = 2 * Math.PI * r;
      return `<div class="ring-item">
        <div class="ring ring-lg"><svg width="150" height="150">
          <circle cx="75" cy="75" r="${r}" fill="none" stroke="${track}" stroke-width="13"/>
          <circle class="ring-fg" cx="75" cy="75" r="${r}" fill="none" stroke="${stroke}" stroke-width="13"
            stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(1, pct))}"/>
        </svg>
        <div class="ring-in"><span class="ring-ico">${icon}</span><span class="ring-val">${big}</span></div>
        </div>
        <div class="ring-sub2">${small}</div>
      </div>`;
    };
    return `
      <div class="hero">
        <div class="hero-time">${todayLine()} · ${nowTime}</div>
        <div class="hero-title">${timeGreeting()}, ${esc(p.patientName)}! Today is a beautiful day.</div>
        <div class="hero-sun"></div>
        <div class="hero-hill h1"></div>
        <div class="hero-hill h2"></div>
      </div>
      ${sosButton()}
      <div class="card rings-card">
        ${progRing(waterPct, '#5fb8ff', '#e3f3ff', '💧', `${d.water * 250} mL`, `of ${p.goals.water * 250} mL`)}
        ${progRing(brainPct, '#57c98a', '#e4f8ec', '🥗', `${d.brain}`, `of ${p.goals.brain} servings`)}
      </div>
      <div class="greeting" style="font-size:1.25rem;margin-bottom:4px">What would you like to do?</div>
      ${sections.map(([label, tiles]) => `
        <div class="section-label">${label}</div>
        <div class="tile-grid">
          ${tiles.map(([s, e, l, sub]) => `
            <button class="tile" onclick="go('${s}')">
              <span class="tile-emoji">${e}</span>
              <span class="tile-label">${l}</span>
              <span class="tile-sub">${sub}</span>
            </button>`).join('')}
        </div>`).join('')}`;
  },

  /* ── MEDICINES ── */
  meds() {
    const p = P(), d = p.day;
    return `
      ${backBtn()}
      <div class="greeting">My Medicines</div>
      <div class="date-line">Tap the circle when you take one</div>
      <div class="card">
        ${p.plan.meds.length ? p.plan.meds.map(m => `
          <div class="schedule-item ${d.meds[m.id] ? 'done' : ''}">
            <span class="schedule-time">${fmtTime(m.time)}</span>
            <span class="schedule-emoji">💊</span>
            <span class="schedule-what">${esc(m.name)}<br/><small style="color:var(--ink-soft)">${m.slot}</small></span>
            <span class="check-circle ${d.meds[m.id] ? 'done' : ''}" onclick="togglePlan('meds','${m.id}')">${d.meds[m.id] ? '✓' : ''}</span>
          </div>`).join('') : '<p class="list-sub">No medicines on the plan yet.</p>'}
      </div>`;
  },

  /* ── WATER & FOOD ── */
  intake() {
    const p = P(), d = p.day;
    return `
      ${backBtn()}
      <div class="greeting">Water & Food</div>
      <div class="date-line">Your body &amp; brain thank you 💗</div>
      <div class="card" style="text-align:center">
        <h3>💧 Water</h3>
        ${ring(p.goals.water ? d.water / p.goals.water : 0, '#3b82f6', `${d.water}/${p.goals.water}`)}
        <div class="goal-adj">
          <button class="goal-adj-btn" onclick="adjGoal('water',-1)">−</button>
          <span>Goal: <b>${p.goals.water}</b> glasses · ${p.goals.water * 250} mL</span>
          <button class="goal-adj-btn" onclick="adjGoal('water',1)">＋</button>
        </div>
        <div style="font-size:1.6rem;letter-spacing:3px;margin:6px 0">${'💧'.repeat(Math.min(d.water, 12)) || '·'}</div>
        <div class="counter-row">
          <button class="counter-btn" onclick="bumpWater(-1)">−</button>
          <button class="counter-btn" style="width:84px;height:84px;font-size:2.4rem" onclick="bumpWater(1)">＋</button>
          <span></span>
        </div>
        <div class="list-sub">Tap ＋ each time you drink a glass</div>
      </div>
      <div class="card" style="text-align:center">
        <h3>🫐 Brain food</h3>
        ${ring(p.goals.brain ? d.brain / p.goals.brain : 0, '#3a7bd5', `${d.brain}/${p.goals.brain}`)}
        <div class="goal-adj">
          <button class="goal-adj-btn" onclick="adjGoal('brain',-1)">−</button>
          <span>Goal: <b>${p.goals.brain}</b> servings</span>
          <button class="goal-adj-btn" onclick="adjGoal('brain',1)">＋</button>
        </div>
        <div class="pill-row" style="justify-content:center;margin-top:8px">
          <span class="pill">🫐 Berries</span><span class="pill">🥜 Nuts</span>
          <span class="pill">🐟 Fish</span><span class="pill">🥬 Greens</span>
        </div>
        <div class="counter-row">
          <button class="counter-btn" onclick="bumpBrain(-1)">−</button>
          <button class="counter-btn" style="width:84px;height:84px;font-size:2.4rem" onclick="bumpBrain(1)">＋</button>
          <span></span>
        </div>
        <div class="list-sub">Berries, nuts, fish &amp; greens feed your memory</div>
      </div>`;
  },

  /* ── HOW I FEEL ── */
  mood() {
    const p = P(), d = p.day;
    return `
      ${backBtn()}
      <div class="greeting">How I Feel</div>
      <div class="date-line">There's no wrong answer — just tap</div>
      <div class="card">
        <div class="mood-grid">
          ${MOODS.map(([e, l, v]) => `
            <button class="mood-btn ${d.mood === v ? 'picked' : ''}" onclick="logMood(${v})">
              ${e}<span>${l}</span>
            </button>`).join('')}
        </div>
      </div>
      ${d.mood ? `
      <div class="card">
        <h3>📝 Want to say more? (optional)</h3>
        <div class="field"><input id="mood-note" value="${esc(d.moodNote)}" placeholder="A few words about today…" /></div>
        <button class="btn btn-pink btn-block" onclick="saveMoodNote()">Save</button>
      </div>` : ''}`;
  },

  /* ── HOW I SLEPT ── */
  sleep() {
    const p = P(), d = p.day;
    return `
      ${backBtn()}
      <div class="greeting">How I Slept</div>
      <div class="date-line">About last night's sleep</div>
      <div class="card" style="text-align:center">
        <h3>⏰ How many hours?</h3>
        <div class="counter-row">
          <button class="counter-btn" onclick="bumpSleep(-0.5)">−</button>
          <div class="counter-num">${d.sleepHrs || '—'}</div>
          <button class="counter-btn" onclick="bumpSleep(0.5)">＋</button>
        </div>
      </div>
      <div class="card">
        <h3>🌙 How was it?</h3>
        <div class="mood-grid">
          ${[['😴', 'Slept well'], ['🌙', 'Okay'], ['🥱', 'Restless'], ['😣', 'Poorly']]
            .map(([e, l]) => `<button class="mood-btn ${d.sleepQ === l ? 'picked' : ''}" onclick="logSleep('${l}')">${e}<span>${l}</span></button>`).join('')}
        </div>
      </div>`;
  },

  /* ── MY DAY ── */
  day() {
    const p = P(), d = p.day;
    const items = p.plan.routine
      .map(r => ({ id: r.id, time: r.time, emoji: '📋', what: r.title, done: !!d.routine[r.id], key: 'routine' }))
      .sort((a, b) => a.time.localeCompare(b.time));
    const done = items.filter(i => i.done).length;
    return `
      ${backBtn()}
      <div class="greeting">My Day</div>
      <div class="date-line">${todayLine()} — ${done} of ${items.length} done ✅</div>
      <div class="card">
        ${items.map(i => `
          <div class="schedule-item ${i.done ? 'done' : ''}">
            <span class="schedule-time">${fmtTime(i.time)}</span>
            <span class="schedule-emoji">${i.emoji}</span>
            <span class="schedule-what">${esc(i.what)}</span>
            <span class="check-circle ${i.done ? 'done' : ''}" onclick="togglePlan('${i.key}','${i.id}')">${i.done ? '✓' : ''}</span>
          </div>`).join('')}
        ${done === items.length && items.length ? '<p style="text-align:center;font-weight:800;color:var(--primary)">All done — wonderful! 🌟</p>' : ''}
      </div>`;
  },

  /* ── TALK TO LOG ── */
  talklog() {
    const p = P(), d = p.day;
    const canDictate = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    return `
      ${backBtn()}
      <div class="greeting">Talk to Log</div>
      <div class="date-line">Speak — I'll write it down for you</div>
      <div class="card">
        <button class="mic-btn" id="mic-btn" onclick="dictate()">🎤 Tap &amp; speak</button>
        <div class="talk-bubble" id="dictation">${canDictate ? 'Your words will appear here…' : 'Typing works too — write below 👇'}</div>
        ${canDictate ? '' : `<div class="field"><input id="talk-text" placeholder="Type your thought…" /></div>`}
        <button class="btn btn-pink btn-block" onclick="saveTalk()">Save to my log 💗</button>
      </div>
      <div class="card">
        <h3>📔 Today's log</h3>
        ${d.talkLog.length ? d.talkLog.map(t => `
          <div class="list-row"><span class="list-emoji">💬</span>
            <div class="list-main"><div class="list-title">${esc(t.text)}</div><div class="list-sub">${t.time}</div></div>
          </div>`).join('') : '<p class="list-sub">Nothing yet — your words are safe here.</p>'}
      </div>`;
  },

  /* ── BRAIN CHECK ── */
  brain() {
    const d = P().day;
    if (!brainQuiz || brainQuiz.done) {
      return `
        ${backBtn()}
        <div class="greeting">Brain Check</div>
        <div class="date-line">A few gentle questions to keep the mind bright</div>
        <div class="card" style="text-align:center">
          <div style="font-size:4rem;padding:10px">🧩</div>
          ${d.quizScore != null ? `<p style="font-weight:800;font-size:1.2rem">Today you scored ${d.quizScore}/5 ${d.quizScore >= 4 ? '🌟' : '💗'}</p>
            <p class="list-sub">Come back tomorrow for new questions!</p>` :
          `<p class="list-sub" style="margin-bottom:16px">5 little questions — no pressure, just fun.</p>
            <button class="btn btn-pink btn-big" onclick="startBrain()">Start the quiz ▶</button>`}
        </div>`;
    }
    const q = brainQuiz.qs[brainQuiz.i];
    return `
      ${backBtn()}
      <div class="greeting">Question ${brainQuiz.i + 1} of ${brainQuiz.qs.length}</div>
      <div class="date-line">Take your time, dear</div>
      <div class="card">
        <h3 style="font-size:1.35rem;line-height:1.4">${q.q}</h3>
        ${q.note ? `<p class="list-sub" style="margin-bottom:10px">${q.note}</p>` : ''}
        ${q.opts.map((o, i) => `<button class="quiz-opt" id="qo-${i}" onclick="answerBrain(${i})">${esc(o)}</button>`).join('')}
      </div>`;
  },

  /* ── FAMILY QUIZ ── */
  famquiz() {
    const p = P(), d = p.day;
    if (!famQuiz || famQuiz.done) {
      return `
        ${backBtn()}
        <div class="greeting">Family Quiz</div>
        <div class="date-line">Can you name these lovely faces?</div>
        <div class="card" style="text-align:center">
          <div style="font-size:4rem;padding:10px">💗</div>
          ${d.famQuizScore != null ? `<p style="font-weight:800;font-size:1.2rem">Today you scored ${d.famQuizScore}/${famQuizTotal} ${d.famQuizScore >= famQuizTotal - 1 ? '🌟' : '💗'}</p>` :
          `<p class="list-sub" style="margin-bottom:16px">${p.family.length < 2 ? 'Ask the family to add members first 💌' : 'See a face, tap the name — nice and easy.'}</p>
            ${p.family.length >= 2 ? '<button class="btn btn-pink btn-big" onclick="startFamQuiz()">Start ▶</button>' : ''}`}
        </div>`;
    }
    const q = famQuiz.qs[famQuiz.i];
    return `
      ${backBtn()}
      <div class="greeting">Who is this? ${famQuiz.i + 1}/${famQuiz.qs.length}</div>
      <div class="date-line">Look at the face — who do you see?</div>
      <div class="card">
        <div class="quiz-face">${q.m.emoji}</div>
        ${q.opts.map((o, i) => `<button class="quiz-opt" id="qo-${i}" onclick="answerFam(${i})">${esc(o)}</button>`).join('')}
      </div>`;
  },

  /* ── STREAKS ── */
  streaks() {
    const p = P();
    const s = {
      water: streakOf(h => h.water >= p.goals.water),
      meds:  streakOf(h => h.medsTotal > 0 && h.medsDone >= h.medsTotal),
      quiz:  streakOf(h => h.quiz),
      mood:  streakOf(h => h.mood > 0),
    };
    return `
      ${backBtn()}
      <div class="greeting">My Streaks</div>
      <div class="date-line">Look how wonderfully you're doing!</div>
      <div class="badge-grid">
        ${[['💧', s.water, 'Water goal', s.water >= 3 ? '🌊 Hydration hero!' : ''],
           ['💊', s.meds, 'All medicines', s.meds >= 3 ? '⭐ Pill pro!' : ''],
           ['🧠', s.quiz, 'Brain checks', s.quiz >= 3 ? '🏆 Sharp mind!' : ''],
           ['😊', s.mood, 'Feelings shared', s.mood >= 3 ? '💗 So expressive!' : '']]
          .map(([e, n, l, sub]) => `
            <div class="badge-card"><div class="b-emoji">${e}</div>
              <div class="b-num">${n} day${n === 1 ? '' : 's'}</div>
              <div class="b-label">${l}</div>
              ${sub ? `<div class="b-label" style="color:var(--primary)">${sub}</div>` : ''}
            </div>`).join('')}
      </div>`;
  },

  /* ── MEMORIES ── */
  memories() {
    const p = P();
    const feat = p.memories.length ? p.memories[new Date().getDate() % p.memories.length] : null;
    return `
      ${backBtn()}
      <div class="greeting">My Memories</div>
      <div class="date-line">Moments that make you smile</div>
      ${feat ? `
      <div class="card featured-memory">
        <h3>✨ Today's special memory</h3>
        <div class="memory-photo" onclick="go('story','${feat.id}')">
          <div class="photo-img ${feat.grad}">${feat.emoji}</div>
          <div class="photo-cap">${esc(feat.cap)}</div>
        </div>
      </div>` : ''}
      <div class="card">
        <h3>🖼️ All my memories</h3>
        <div class="photo-grid">
          ${p.memories.map(m => `
            <div class="memory-photo" onclick="go('story','${m.id}')">
              <div class="photo-img ${m.grad}">${m.emoji}</div>
              <div class="photo-cap">${esc(m.cap)}</div>
            </div>`).join('') || '<p class="list-sub">The family will add photos soon 💌</p>'}
        </div>
      </div>`;
  },

  story(id) {
    const m = P().memories.find(x => x.id === id);
    if (!m) return `${backBtn()}<div class="card">Memory not found</div>`;
    return `
      ${backBtn()}
      <div class="card story-card">
        <div class="photo-img ${m.grad}">${m.emoji}</div>
        <h3 style="font-size:1.5rem">${esc(m.cap)}</h3>
        <p class="story-text">${esc(m.story || 'A precious moment 💗')}</p>
        <p class="list-sub" style="margin-top:14px">Shared by ${esc(m.by || 'family')}</p>
      </div>
      <button class="btn btn-lav btn-block" onclick="back()">← See all memories</button>`;
  },

  /* ── FAMILY TREE ── */
  family() {
    const p = P();
    return `
      ${backBtn()}
      ${sosButton()}
      <div class="greeting">My Family</div>
      <div class="date-line">See my family tree and call someone</div>
      <div class="card">
        <h3>🌳 Interactive Family Tree</h3>
        <p class="list-sub" style="margin-bottom:18px">Tap any relative to see their story</p>
        ${familyTreeHTML(p, 'You')}
      </div>`;
  },

  /* ── EVENTS ── */
  events() {
    const p = P();
    const upcoming = [...p.events].sort((a, b) => a.date.localeCompare(b.date));
    return `
      ${backBtn()}
      <div class="greeting">Family Events</div>
      <div class="date-line">Lovely things coming up</div>
      ${upcoming.map(e => {
        const n = daysUntil(e.date);
        const label = n < 0 ? `${-n}d ago` : n === 0 ? 'Today!' : n;
        return `<div class="count-card">
          <div class="count-bubble"><span class="cb-n">${label}</span>${n > 0 ? '<span class="cb-t">days</span>' : ''}</div>
          <div class="list-main">
            <div class="list-title">${e.emoji} ${esc(e.title)}</div>
            <div class="list-sub">${fmtDate(e.date)} · with ${esc(e.who)}</div>
          </div>
        </div>`;
      }).join('') || '<div class="card"><p class="list-sub">No events yet — the family will add some 💌</p></div>'}`;
  },

  /* ── TALK IT OUT ── */
  talkout() {
    return `
      ${backBtn()}
      <div class="greeting">Talk It Out</div>
      <div class="date-line">I'm here to listen, ${esc(P().patientName)}</div>
      <div class="chat-box">
        <div class="chat-head">🌿 Lily · your companion</div>
        <div class="chat-messages" id="chat-messages">
          <div class="bubble them">Hello ${esc(P().patientName)} 💗 How is your heart today?</div>
        </div>
        <div class="pill-row" style="padding:8px 10px 0;margin:0">
          ${['I feel lonely', 'I feel worried', 'Tell me something nice', 'I feel confused'].map(c =>
            `<button class="pill" onclick="talkSend('${c}')">${c}</button>`).join('')}
        </div>
        <div class="chat-input">
          <input id="chat-input" placeholder="Tell me anything… 💗" onkeydown="if(event.key==='Enter')talkSend()" />
          <button class="btn btn-pink" onclick="talkSend()">Send</button>
        </div>
      </div>`;
  },

  /* ── CALM SOUNDS ── */
  sounds() {
    const sounds = [
      ['rain',   '🌧️', 'Soft rain'],
      ['ocean',  '🌊', 'Ocean waves'],
      ['wind',   '🍃', 'Gentle wind'],
      ['chimes', '🎐', 'Wind chimes'],
    ];
    return `
      ${backBtn()}
      <div class="greeting">Calm Sounds</div>
      <div class="date-line">Tap to play — tap again to stop</div>
      <div class="sound-grid">
        ${sounds.map(([k, e, l]) => `
          <button class="sound-card ${playingSound === k ? 'playing' : ''}" onclick="toggleSound('${k}')">
            <span class="sc-emoji">${e}</span>${l}
            ${playingSound === k ? '<span class="waves"><i></i><i></i><i></i><i></i><i></i></span>' : ''}
          </button>`).join('')}
      </div>
      <p class="list-sub" style="text-align:center;margin-top:16px">Sound plays until you stop it or leave this page 🎧</p>`;
  },

  /* ── WHERE AM I ── */
  where() {
    const p = P();
    const now = new Date();
    return `
      ${backBtn()}
      ${sosButton()}
      <div class="greeting">Where Am I?</div>
      <div class="date-line">You are safe 💗</div>
      <div class="card">
        <div class="whoi-fact"><span class="f-emoji">🏡</span><div>
          <div class="f-label">You are at</div>
          <div class="f-value">Home — ${esc(p.address)}</div></div></div>
        <div class="whoi-fact"><span class="f-emoji">📅</span><div>
          <div class="f-label">Today is</div>
          <div class="f-value">${todayLine()}</div></div></div>
        <div class="whoi-fact"><span class="f-emoji">🕐</span><div>
          <div class="f-label">Right now it is</div>
          <div class="f-value" id="where-clock">${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</div></div></div>
        <div class="whoi-fact"><span class="f-emoji">👩‍⚕️</span><div>
          <div class="f-label">Your caregiver</div>
          <div class="f-value">${esc(p.family.find(f => f.rel === 'Caregiver')?.name || 'Meera')} is nearby</div></div></div>
      </div>
      <div class="card">
        <h3>📞 Need someone?</h3>
        <div class="family-circles">
          ${p.family.slice(0, 4).map(f => `
            <button class="family-person" onclick="toast('Calling ${esc(f.name)}… 📞💕');logActivity('📞 ${esc(p.patientName)} called ${esc(f.name)}')">
              <div class="person-face">${f.emoji}</div>
              <div class="person-name">${esc(f.nick || f.name)}</div>
            </button>`).join('')}
        </div>
      </div>`;
  },

  /* ── COMFORT SETTINGS ── */
  comfort() {
    const s = P().settings;
    return `
      ${backBtn()}
      <div class="greeting">Comfort Settings</div>
      <div class="date-line">Make the app feel just right</div>
      <div class="card">
        <h3>🔡 Bigger letters</h3>
        <div class="mood-grid">
          ${[['A', 'Normal'], ['A+', 'Large'], ['A++', 'Larger'], ['A+++', 'Largest']].map(([e, l], i) =>
            `<button class="mood-btn ${s.fs === i ? 'picked' : ''}" onclick="setFs(${i})" style="font-size:${1 + i * .25}rem">${e}<span>${l}</span></button>`).join('')}
        </div>
      </div>
      <div class="card">
        <h3>☀️ Brightness</h3>
        <div class="mood-grid">
          ${[['🌤️', 'Soft'], ['☀️', 'Normal'], ['🔆', 'Bright']].map(([e, l], i) =>
            `<button class="mood-btn ${(s.bright || 0) === i ? 'picked' : ''}" onclick="setBright(${i})">${e}<span>${l}</span></button>`).join('')}
        </div>
      </div>
      <div class="card">
        <div class="switch-row" style="font-size:1.15rem">🌓 Stronger colors
          <button class="tgl ${s.hc ? 'on' : ''}" onclick="setHc(this)"></button></div>
        <div class="switch-row" style="font-size:1.15rem">🍃 Less movement
          <button class="tgl ${s.rm ? 'on' : ''}" onclick="setRm(this)"></button></div>
      </div>
      <div class="card">
        <h3>🔔 Reminder sound</h3>
        <div class="mood-grid">
          ${[['chime', '🎐', 'Chime'], ['bell', '🔔', 'Bell'], ['gentle', '🎵', 'Soft']]
            .map(([v, e, l]) => `<button class="mood-btn ${s.sound === v ? 'picked' : ''}" onclick="setSound('${v}',this)">${e}<span>${l}</span></button>`).join('')}
        </div>
      </div>`;
  },
};

/* elderly interactions */
function togglePlan(key, id) {
  const d = P().day;
  d[key][id] = !d[key][id];
  const item = (key === 'meds' ? P().plan.meds : P().plan.routine).find(x => x.id === id);
  if (d[key][id]) logActivity(`${key === 'meds' ? '💊' : '✅'} Done: ${item.name || item.title}`);
  save(); render();
  if (d[key][id]) toast('Done! Well done ✅');
}
function adjGoal(key, n) {
  const g = P().goals;
  g[key] = Math.max(1, Math.min(key === 'water' ? 16 : 8, (g[key] || 1) + n));
  save(); render();
}
function bumpWater(n) {
  const d = P().day;
  d.water = Math.max(0, d.water + n);
  if (n > 0) logActivity(`💧 Glass of water (${d.water}/${P().goals.water})`);
  save(); render();
  if (d.water >= P().goals.water) toast('Water goal reached! 🌊💗');
}
function bumpBrain(n) {
  const d = P().day;
  d.brain = Math.max(0, d.brain + n);
  if (n > 0) logActivity(`🫐 Brain food (${d.brain}/${P().goals.brain})`);
  save(); render();
  if (d.brain >= P().goals.brain) toast('Brain food goal! 🧠✨');
}
function logMood(v) {
  const d = P().day;
  d.mood = v;
  logActivity(`${moodEmoji(v)} Mood logged: ${MOODS.find(m => m[2] === v)[1]}`);
  save(); render();
  toast('Thank you for sharing 💗');
}
function saveMoodNote() {
  P().day.moodNote = $('#mood-note').value.trim();
  save(); toast('Saved 💗');
}
function bumpSleep(n) {
  const d = P().day;
  d.sleepHrs = Math.max(0, Math.min(14, (d.sleepHrs || 0) + n));
  save(); render();
}
function logSleep(q) {
  const d = P().day;
  d.sleepQ = q;
  if (!d.sleepHrs) d.sleepHrs = 7;
  logActivity(`😴 Sleep logged: ${d.sleepHrs}h, ${q}`);
  save(); render();
  toast(`Sleep noted: ${d.sleepHrs}h, ${q} 😴`);
}

/* talk to log */
let recog = null;
function dictate() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast('Dictation not supported — type instead 💗');
  const btn = $('#mic-btn'), out = $('#dictation');
  if (recog) { recog.stop(); return; }
  recog = new SR();
  recog.lang = 'en-US';
  recog.interimResults = true;
  recog.onresult = e => {
    out.textContent = [...e.results].map(r => r[0].transcript).join(' ');
  };
  recog.onend = () => { recog = null; btn.classList.remove('listening'); btn.textContent = '🎤 Tap & speak'; };
  recog.onerror = recog.onend;
  btn.classList.add('listening');
  btn.textContent = '🎤 Listening… tap to stop';
  recog.start();
}
function saveTalk() {
  const d = P().day;
  const text = ($('#dictation').textContent || $('#talk-text')?.value || '').trim();
  const typed = $('#talk-text')?.value.trim();
  const val = typed || (text.includes('appear here') || text.includes('write below') ? '' : text);
  if (!val) return toast('Say or type something first 💗');
  d.talkLog.unshift({ text: val, time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) });
  logActivity(`💬 Log entry: "${val.slice(0, 50)}${val.length > 50 ? '…' : ''}"`);
  save(); render();
  toast('Saved to your log 📔');
}

/* brain check */
let brainQuiz = null, famQuiz = null, famQuizTotal = 3;
function startBrain() {
  const d = new Date();
  const dow = d.toLocaleDateString('en-US', { weekday: 'long' });
  const dowOpts = [...new Set([dow,
    new Date(d.getTime() + 86400000).toLocaleDateString('en-US', { weekday: 'long' }),
    new Date(d.getTime() - 86400000).toLocaleDateString('en-US', { weekday: 'long' }),
    'Friday'])].slice(0, 4).sort(() => Math.random() - .5);
  const season = ['Winter', 'Spring', 'Summer', 'Autumn'][Math.floor((d.getMonth() % 12) / 3)];
  const words = ['ROSE', 'BELL', 'BOOK'];
  brainQuiz = { i: 0, score: 0, done: false, qs: [
    { q: 'What day of the week is it today?', opts: dowOpts, a: dowOpts.indexOf(dow) },
    { q: 'Remember these three words 🧠', note: `${words.join('  ·  ')} — next question will ask about them!`, opts: ['I\'ve got them! 💗'], a: 0, free: true },
    { q: 'Which word was just in the list?', opts: ['ROSE', 'TABLE', 'CLOUD', 'RIVER'].sort(() => Math.random() - .5), a: 0 },
    { q: 'What season is it now?', opts: ['Winter', 'Spring', 'Summer', 'Autumn'].sort(() => Math.random() - .5), a: 0 },
    { q: 'What is 100 − 7?', opts: ['93', '97', '87', '103'].sort(() => Math.random() - .5), a: 0 },
  ]};
  brainQuiz.qs[2].a = brainQuiz.qs[2].opts.indexOf('ROSE');
  brainQuiz.qs[3].a = brainQuiz.qs[3].opts.indexOf(season);
  brainQuiz.qs[4].a = brainQuiz.qs[4].opts.indexOf('93');
  render();
}
function answerBrain(i) {
  const q = brainQuiz.qs[brainQuiz.i];
  if (q.free) { brainQuiz.i++; return render(); }
  const el = $(`#qo-${i}`);
  if (i === q.a) { el.classList.add('correct'); brainQuiz.score++; }
  else { el.classList.add('wrong'); $(`#qo-${q.a}`).classList.add('correct'); }
  brainQuiz.answered = true;
  setTimeout(() => {
    brainQuiz.i++;
    if (brainQuiz.i >= brainQuiz.qs.length) {
      brainQuiz.done = true;
      P().day.quizScore = brainQuiz.score;
      logActivity(`🧠 Brain Check: ${brainQuiz.score}/5`);
      save();
      toast(`You got ${brainQuiz.score}/5 — lovely work! 🌟`);
      brainQuiz = null;
    }
    render();
  }, 700);
}

/* family quiz */
function startFamQuiz() {
  const p = P();
  const members = [...p.family].sort(() => Math.random() - .5).slice(0, Math.min(3, p.family.length));
  const extras = ['Meera', 'Raju', 'Kamala', 'Joseph', 'Leela'];
  famQuizTotal = members.length;
  famQuiz = { i: 0, score: 0, done: false, qs: members.map(m => {
    const pool = [...new Set([m.name, ...p.family.filter(f => f.id !== m.id).map(f => f.name), ...extras])]
      .filter(n => n !== m.name).sort(() => Math.random() - .5).slice(0, 2);
    const opts = [m.name, ...pool].sort(() => Math.random() - .5);
    return { m, opts, a: opts.indexOf(m.name) };
  })};
  render();
}
function answerFam(i) {
  const q = famQuiz.qs[famQuiz.i];
  const el = $(`#qo-${i}`);
  if (i === q.a) { el.classList.add('correct'); famQuiz.score++; }
  else { el.classList.add('wrong'); $(`#qo-${q.a}`).classList.add('correct'); }
  setTimeout(() => {
    famQuiz.i++;
    if (famQuiz.i >= famQuiz.qs.length) {
      famQuiz.done = true;
      P().day.famQuizScore = famQuiz.score;
      logActivity(`👨‍👩‍👧 Family Quiz: ${famQuiz.score}/${famQuiz.qs.length}`);
      save();
      toast(`${famQuiz.score}/${famQuiz.qs.length} faces remembered 💗`);
      famQuiz = null;
    }
    render();
  }, 800);
}

/* interactive family tree markup — shared by elderly & family views */
function familyTreeHTML(p, centerLabel) {
  const relOf = f => (f.rel || '').toLowerCase();
  const grands = p.family.filter(f => /grand/.test(relOf(f)));
  const spouse = p.family.filter(f => !grands.includes(f) && /spouse|husband|wife|partner/.test(relOf(f)));
  const kids   = p.family.filter(f => !grands.includes(f) && !spouse.includes(f) && /daughter|son|child/.test(relOf(f)));
  const others = p.family.filter(f => !grands.includes(f) && !spouse.includes(f) && !kids.includes(f) && !/caregiver|caretaker|nurse/.test(relOf(f)));
  const face = (f, t) => `<div class="ft-face ${t}">${f.photo ? `<img src="${f.photo}" alt=""/>` : f.emoji}</div>`;
  const node = (f, i) => `
    <div class="ft-cell">
      <div class="ft-stub"></div>
      <button class="ft-node" onclick="openMember('${f.id}')">
        ${face(f, 't' + (i % 5))}
        <div class="ft-name">${esc(f.nick || f.name)}</div>
        <div class="ft-rel">${esc(f.rel)}</div>
      </button>
    </div>`;
  const rows = [kids, grands, others].filter(r => r.length);
  return `<div class="ftree">
    <div class="ft-couple">
      <div class="ft-node">
        <div class="ft-face you">❤️</div>
        <div class="ft-name">${centerLabel}</div>
      </div>
      ${spouse.map(f => `
        <button class="ft-node" onclick="openMember('${f.id}')">
          ${face(f, 't3')}
          <div class="ft-name">${esc(f.nick || f.name)}</div>
          <div class="ft-rel">${esc(f.rel)}</div>
        </button>`).join('')}
    </div>
    ${rows.map(r => `<div class="ft-line-v"></div><div class="ft-row">${r.map(node).join('')}</div>`).join('')}
    ${!p.family.length ? '<p class="list-sub" style="margin-top:14px">Ask the family to add members first 💌</p>' : ''}
  </div>`;
}

/* family member sheet */
function openMember(id) {
  const f = P().family.find(x => x.id === id);
  if (!f) return;
  openSheet(`
    <h2 style="text-align:center"><span style="font-size:2.4rem">${f.emoji}</span><br/>${esc(f.name)}</h2>
    <p style="text-align:center;font-weight:700;color:var(--ink-soft)">${esc(f.rel)} · "${esc(f.nick || f.name)}"</p>
    <div class="whoi-fact"><span class="f-emoji">🎨</span><div><div class="f-label">Loves</div><div class="f-value" style="font-size:1rem">${esc(f.hobbies)}</div></div></div>
    <div class="whoi-fact"><span class="f-emoji">💬</span><div><div class="f-label">We talk about</div><div class="f-value" style="font-size:1rem">${esc(f.topics)}</div></div></div>
    ${f.tips ? `<div class="whoi-fact"><span class="f-emoji">💡</span><div><div class="f-label">Tip</div><div class="f-value" style="font-size:1rem">${esc(f.tips)}</div></div></div>` : ''}
    <button class="btn btn-pink btn-big btn-block" onclick="callMember('${f.id}')">📞 Call ${esc(f.nick || f.name)}</button>`);
}
function callMember(id) {
  const f = P().family.find(x => x.id === id);
  closeSheet();
  toast(`Calling ${f.name}… 📞💕`);
  logActivity(`📞 Called ${f.name}`);
}

/* talk it out */
const TALK_REPLIES = [
  [/lonely|alone|miss/i, `You are so loved, ${'{}'} — your family thinks of you every single day. Would you like me to suggest calling someone? 💗`],
  [/worr|anx|scared|afraid|fear/i, `Take a slow, deep breath with me… in… and out. You are safe at home, and kind people are right here with you. 🌷`],
  [/sad|cry|upset|down/i, `It's okay to feel sad sometimes. I'm right here. Remember your rose garden? Something lovely is always around the corner. 🌹`],
  [/confus|lost|forget|remember/i, `That's alright — we all forget things. You are {}, today is a lovely day, and everyone here adores you. 💕`],
  [/nice|happy|good|story/i, `Here's something nice: you once danced in the rain at your own wedding, and everyone still talks about it! 🌸`],
  [/tired|sleep/i, `Rest is so important. Maybe some calm sounds would help? There's a lovely rain in the Calm Sounds page. 🌧️`],
];
const TALK_FALLBACK = [
  'I hear you, and I\'m right here. Tell me more? 💗',
  'Thank you for sharing that with me. You\'re doing so well today 🌷',
  'That sounds important. Your family loves hearing about your day too 💌',
];
let talkN = 0;
function talkSend(preset) {
  const input = $('#chat-input'), box = $('#chat-messages');
  const text = preset || input?.value.trim();
  if (!text) return;
  box.insertAdjacentHTML('beforeend', `<div class="bubble me">${esc(text)}</div>`);
  if (input) input.value = '';
  box.scrollTop = box.scrollHeight;
  const name = P().patientName;
  const hit = TALK_REPLIES.find(([re]) => re.test(text));
  const reply = hit ? hit[1].replace('{}', name) : TALK_FALLBACK[talkN++ % TALK_FALLBACK.length];
  setTimeout(() => {
    box.insertAdjacentHTML('beforeend', `<div class="bubble them">${esc(reply)}</div>`);
    box.scrollTop = box.scrollHeight;
  }, 900);
  logActivity(`💬 Talked with Lily the companion`);
  save();
}

/* comfort settings */
function setFs(i) { P().settings.fs = i; save(); applySettings(); render(); toast(`Text size: ${['Normal','Large','Larger','Largest'][i]} 🔡`); }
function setBright(i) { P().settings.bright = i; save(); applySettings(); render(); }
function setHc(el) { el.classList.toggle('on'); P().settings.hc = el.classList.contains('on'); save(); applySettings(); }
function setRm(el) { el.classList.toggle('on'); P().settings.rm = el.classList.contains('on'); save(); applySettings(); }
function setSound(v) { P().settings.sound = v; save(); reminderSound(); render(); }

/* ═══════════════════════════════════════════════════
   CAREGIVER DASHBOARD
   ═══════════════════════════════════════════════════ */
function safeguards() {
  const p = P(), d = p.day, h = new Date().getHours();
  const flags = [];
  p.plan.meds.forEach(m => {
    if (!d.meds[m.id] && m.time < nowHM() && (h - Number(m.time.slice(0, 2))) >= 1)
      flags.push(`💊 ${esc(m.name)} was due at ${fmtTime(m.time)} and isn't marked taken`);
  });
  if (h >= 14 && d.water < Math.ceil(p.goals.water / 3))
    flags.push(`💧 Low water intake — only ${d.water}/${p.goals.water} glasses by ${h}:00`);
  if (h >= 15 && d.brain < 1)
    flags.push(`🫐 No brain food logged yet today`);
  if (h >= 11 && !d.mood) flags.push(`😊 No mood logged today`);
  const y = hist(daysAgo(1));
  if (y.sleepHrs && y.sleepHrs < 5) flags.push(`😴 Poor sleep last night (${y.sleepHrs}h)`);
  return flags;
}

const caregiverScreens = {
  dash() {
    const p = P(), d = p.day;
    const medsDone = Object.values(d.meds).filter(Boolean).length;
    const waterPct = Math.min(100, (d.water / p.goals.water) * 100);
    const brainPct = Math.min(100, (d.brain / p.goals.brain) * 100);
    const flags = safeguards();
    const lastSleep = d.sleepHrs || hist(daysAgo(1)).sleepHrs;
    return `
      <div class="greeting">Caregiver dashboard</div>
      <div class="date-line">Caring for ${esc(p.patientName)} · ${todayLine()}</div>
      <div class="stat-grid">
        <div class="stat"><div class="s-emoji">${moodEmoji(d.mood)}</div><div class="s-num">${d.mood ? MOODS.find(m => m[2] === d.mood)[1] : '—'}</div><div class="s-label">MOOD</div></div>
        <div class="stat"><div class="s-emoji">💊</div><div class="s-num">${medsDone}/${p.plan.meds.length}</div><div class="s-label">MEDS TODAY</div></div>
        <div class="stat"><div class="s-emoji">😴</div><div class="s-num">${lastSleep ? lastSleep + 'h' : '—'}</div><div class="s-label">SLEEP</div></div>
      </div>
      <div class="card">
        <h3>📊 Daily intake</h3>
        <div class="bar-row"><div class="bar-head"><span>💧 Water</span><span>${d.water}/${p.goals.water}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${waterPct}%"></div></div></div>
        <div class="bar-row"><div class="bar-head"><span>🫐 Brain food</span><span>${d.brain}/${p.goals.brain}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${brainPct}%"></div></div></div>
        <div class="bar-row"><div class="bar-head"><span>💊 Medicines</span><span>${medsDone}/${p.plan.meds.length}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${p.plan.meds.length ? medsDone / p.plan.meds.length * 100 : 0}%"></div></div></div>
      </div>
      <div class="card ${flags.length ? 'alert-card' : 'ok-card'}">
        <h3>${flags.length ? '⚠️ Safeguards' : '✓ All looks well'}</h3>
        ${flags.length ? flags.map(f => `<div class="list-row"><div class="list-main"><div class="list-title">${f}</div></div></div>`).join('')
          : '<div class="list-sub">Intake and routine are on track. No unusual flags right now 💗</div>'}
      </div>
      <div class="section-label">Care tools</div>
      <div class="tile-grid">
        ${[["go('exam')",    '🩺', 'Examination',   'steps · vitals · meds'],
           ["go('careplan')",'📋', 'Care plan',     'meds & routines'],
           ["go('addmem')",  '🖼️', 'Add a memory',  'photo & story'],
           ["go('goals')",   '🎯', 'Goals',         'targets & limits'],
           ["go('report')",  '📊', 'Reports',       'summary & chart'],
           ["go('actlog')",  '🗒️', 'Activity log',  'what happened today'],
           ['openSettings()','⚙️', 'Settings',      'display & sound'],
          ].map(([a, e, l, sub]) => `
          <button class="tile" onclick="${a}">
            <span class="tile-emoji">${e}</span>
            <span class="tile-label" style="font-size:1rem">${l}</span>
            <span class="tile-sub">${sub}</span>
          </button>`).join('')}
      </div>`;
  },

  actlog() {
    const p = P();
    return `
      ${backBtn()}
      <div class="greeting">Activity log</div>
      <div class="date-line">Everything ${esc(p.patientName)} did today</div>
      <div class="card"><div class="timeline">
        ${p.activity.map(a => `
          <div class="tl-item"><div class="tl-time">${timeAgo(a.ts)}</div><div class="tl-text">${esc(a.text)}</div></div>`).join('')}
      </div></div>`;
  },

  goals() {
    const g = P().goals;
    return `
      ${backBtn()}
      <div class="greeting">Daily goals</div>
      <div class="date-line">Customize targets for ${esc(P().patientName)}</div>
      <div class="card">
        <div class="field"><label>💧 Water goal (glasses/day)</label>
          <input id="g-water" type="number" min="1" max="16" value="${g.water}" /></div>
        <div class="field"><label>🫐 Brain food goal (servings/day)</label>
          <input id="g-brain" type="number" min="1" max="8" value="${g.brain}" /></div>
        <button class="btn btn-pink btn-block" onclick="saveGoals()">Save goals</button>
      </div>
      <div class="card">
        <h3>ℹ️ Safeguards</h3>
        <p class="list-sub">The dashboard flags: medicines overdue by 1h+, low water after 2 PM, no brain food after 3 PM, no mood logged, and short sleep.</p>
      </div>`;
  },

  careplan() {
    const p = P();
    const slots = ['Morning', 'Afternoon', 'Evening', 'Bedtime'];
    const section = (title, list, key) => `
      <div class="card"><h3>${title}</h3>
        ${slots.map(sl => {
          const items = list.filter(i => i.slot === sl);
          if (!items.length) return '';
          return `<div class="section-label" style="margin:8px 0 4px">${sl}</div>` + items.map(i => `
            <div class="list-row">
              <span class="list-emoji">${key === 'meds' ? '💊' : '📋'}</span>
              <div class="list-main"><div class="list-title">${esc(i.name || i.title)}</div>
                <div class="list-sub"><span class="slot-tag">${sl}</span> ${fmtTime(i.time)}</div></div>
              <button class="btn btn-danger" onclick="delPlan('${key}','${i.id}')">✕</button>
            </div>`).join('');
        }).join('') || '<p class="list-sub">Nothing here yet.</p>'}
      </div>`;
    return `
      ${backBtn()}
      <div class="greeting">Care plan builder</div>
      <div class="date-line">Medicines &amp; routines by time of day</div>
      ${section('💊 Medicines', p.plan.meds, 'meds')}
      ${section('📋 Daily routine', p.plan.routine, 'routine')}
      <div class="card">
        <h3>＋ Add to plan</h3>
        <div class="form-row">
          <div class="field"><label>Type</label>
            <select id="cp-type"><option value="meds">💊 Medicine</option><option value="routine">📋 Routine</option></select></div>
          <div class="field"><label>Time of day</label>
            <select id="cp-slot">${slots.map(s => `<option>${s}</option>`).join('')}</select></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Name</label><input id="cp-name" placeholder="e.g. Vitamin B12" /></div>
          <div class="field"><label>Time</label><input id="cp-time" type="time" value="09:00" /></div>
        </div>
        <button class="btn btn-pink btn-block" onclick="addPlan()">Add to care plan</button>
      </div>`;
  },

  exam() {
    const p = P();
    return `
      ${backBtn()}
      <div class="greeting">Examination check-up</div>
      <div class="date-line">Log today's visit &amp; vitals</div>
      <div class="card">
        <h3>📝 Basics</h3>
        <div class="form-row">
          <div class="field"><label>Steps walked</label><input id="ex-steps" type="number" placeholder="e.g. 2400" /></div>
          <div class="field"><label>Intake (meals/fluids)</label><input id="ex-intake" placeholder="e.g. all meals eaten" /></div>
        </div>
        <div class="field"><label>Medicine review</label><input id="ex-meds" placeholder="e.g. all on time / missed evening dose" /></div>
      </div>
      <div class="card">
        <h3>💓 Vitals (all optional)</h3>
        <div class="form-row-3">
          <div class="field"><label>BP (sys/dia)</label><input id="ex-bp" placeholder="120/80" /></div>
          <div class="field"><label>Heart rate</label><input id="ex-hr" type="number" placeholder="72" /></div>
          <div class="field"><label>Temp °C</label><input id="ex-temp" type="number" step="0.1" placeholder="36.6" /></div>
          <div class="field"><label>Oxygen %</label><input id="ex-o2" type="number" placeholder="98" /></div>
          <div class="field"><label>Weight kg</label><input id="ex-wt" type="number" step="0.1" placeholder="62" /></div>
        </div>
        <button class="btn btn-pink btn-big btn-block" onclick="saveExam()">Save check-up</button>
      </div>
      <div class="card">
        <h3>📔 Past check-ups</h3>
        ${p.exams.length ? p.exams.slice().reverse().map(e => `
          <div class="list-row"><span class="list-emoji">🩺</span>
            <div class="list-main">
              <div class="list-title">${fmtDate(e.date)} — ${e.steps || '—'} steps</div>
              <div class="list-sub">${[
                e.bp && `BP ${e.bp}`, e.hr && `HR ${e.hr}`, e.temp && `${e.temp}°C`,
                e.o2 && `O₂ ${e.o2}%`, e.wt && `${e.wt}kg`].filter(Boolean).join(' · ') || 'No vitals'} · ${esc(e.intake || '')}</div>
            </div></div>`).join('') : '<p class="list-sub">No check-ups logged yet.</p>'}
      </div>`;
  },

  addmem() {
    return `
      ${backBtn()}
      <div class="greeting">Add a memory</div>
      <div class="date-line">It shows up right away in ${esc(P().patientName)}'s gallery</div>
      <div class="card">
        <div class="field"><label>Pick a picture</label>
          <div class="pill-row">
            ${['💒','👶','🌹','🐱','🏖️','🎂','🎣','🎄','🌻','✈️','🐕','🎹'].map((e, i) =>
              `<button class="pill mem-emoji ${i === 0 ? 'pink' : ''}" data-e="${e}" onclick="pickEmoji(this)">${e}</button>`).join('')}
          </div>
        </div>
        <div class="field"><label>Caption</label><input id="am-cap" placeholder="e.g. Our trip to the hills" /></div>
        <div class="field"><label>The story (told in the story view)</label>
          <textarea id="am-story" placeholder="A sentence or two ${esc(P().patientName)} will love to read…"></textarea></div>
        <button class="btn btn-pink btn-big btn-block" onclick="saveMemory(true)">Add to gallery 💗</button>
      </div>`;
  },

  report() {
    const p = P();
    const days = [...Array(7)].map((_, i) => daysAgo(6 - i));
    const H = days.map(hist);
    const medsPct = Math.round(H.reduce((a, h) => a + (h.medsTotal ? h.medsDone / h.medsTotal : 0), 0) / 7 * 100);
    const avgWater = (H.reduce((a, h) => a + h.water, 0) / 7).toFixed(1);
    const sleepDays = H.filter(h => h.sleepHrs);
    const avgSleep = sleepDays.length ? (sleepDays.reduce((a, h) => a + h.sleepHrs, 0) / sleepDays.length).toFixed(1) : '—';
    const moodDays = H.filter(h => h.mood);
    const avgMood = moodDays.length ? (moodDays.reduce((a, h) => a + h.mood, 0) / moodDays.length) : 0;

    /* correlation chart: water bars + mood line */
    const W = 560, CH = 150, PAD = 10;
    const bw = (W - PAD * 2) / 7;
    const bars = H.map((h, i) => {
      const bh = (h.water / p.goals.water) * (CH - 20);
      return `<rect x="${PAD + i * bw + 6}" y="${CH - Math.max(2, bh)}" width="${bw - 12}" height="${Math.max(2, bh)}" rx="6" fill="#9fcec7"/>`;
    }).join('');
    const pts = H.map((h, i) => h.mood ? `${PAD + i * bw + bw / 2},${CH - (h.mood / 5) * (CH - 20)}` : null).filter(Boolean);
    const line = pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" stroke="#3a7bd5" stroke-width="3" stroke-linecap="round"/>` : '';
    const dots = H.map((h, i) => h.mood ?
      `<circle cx="${PAD + i * bw + bw / 2}" cy="${CH - (h.mood / 5) * (CH - 20)}" r="5" fill="#3a7bd5"/>` : '').join('');
    const labels = days.map((dIso, i) =>
      `<text x="${PAD + i * bw + bw / 2}" y="${CH + 14}" text-anchor="middle" font-size="10" font-weight="700" fill="#5b7285">${fmtDate(dIso)}</text>`).join('');

    return `
      ${backBtn()}
      <div class="greeting">Reports</div>
      <div class="date-line">${esc(p.patientName)}'s week at a glance</div>
      <div class="stat-grid">
        <div class="stat"><div class="s-emoji">💊</div><div class="s-num">${medsPct}%</div><div class="s-label">MEDS ON TIME</div></div>
        <div class="stat"><div class="s-emoji">💧</div><div class="s-num">${avgWater}</div><div class="s-label">AVG GLASSES</div></div>
        <div class="stat"><div class="s-emoji">😴</div><div class="s-num">${avgSleep}h</div><div class="s-label">AVG SLEEP</div></div>
      </div>
      <div class="card">
        <h3>📈 Water ↔ mood correlation</h3>
        <div class="chart-box"><svg viewBox="0 0 ${W} ${CH + 20}" height="190">${bars}${line}${dots}${labels}</svg></div>
        <div class="chart-legend">
          <span class="lg"><span class="dot" style="background:#9fcec7"></span>Water glasses</span>
          <span class="lg"><span class="dot" style="background:#3a7bd5;border-radius:50%"></span>Mood (1–5)</span>
        </div>
        ${avgMood && avgWater >= p.goals.water * .8 ? '<p class="list-sub" style="margin-top:8px">💗 Good hydration days tend to be brighter days.</p>' : ''}
      </div>
      <div class="card">
        <h3>😊 Mood this week</h3>
        ${H.map((h, i) => `
          <div class="mood-bar-row"><span class="mood-bar-label">${fmtDate(days[i])}</span>
            <div class="mood-bar-track"><div class="mood-bar-fill" style="width:${h.mood ? h.mood * 20 : 3}%">${h.mood ? moodEmoji(h.mood) : ''}</div></div>
          </div>`).join('')}
      </div>
      <div class="card">
        <h3>💗 Weekly summary</h3>
        ${[
          ['💊', `${medsPct}% of doses on time`, medsPct >= 90 ? 'Excellent adherence' : 'Watch evening doses'],
          ['💧', `${avgWater} glasses/day average`, `Goal is ${p.goals.water}`],
          ['😴', `Sleep ${avgSleep}h average`, sleepDays.length < 3 ? 'More sleep logs needed' : ''],
          ['🧠', `Brain checks on ${H.filter(h => h.quiz).length}/7 days`, ''],
        ].map(([e, t, s]) => `
          <div class="list-row"><span class="list-emoji">${e}</span>
            <div class="list-main"><div class="list-title">${t}</div><div class="list-sub">${s}</div></div></div>`).join('')}
      </div>`;
  },
};

/* caregiver interactions */
function saveGoals() {
  const g = P().goals;
  g.water = Math.max(1, Number($('#g-water').value) || 8);
  g.brain = Math.max(1, Number($('#g-brain').value) || 2);
  save(); toast('Goals updated 🎯'); render();
}
function addPlan() {
  const type = $('#cp-type').value, name = $('#cp-name').value.trim(),
        slot = $('#cp-slot').value, time = $('#cp-time').value;
  if (!name || !time) return toast('Add a name and time');
  P().plan[type].push({ id: uid(), [type === 'meds' ? 'name' : 'title']: name, slot, time });
  save(); toast(`Added to ${slot} 💗`); render();
}
function delPlan(key, id) {
  const p = P();
  p.plan[key] = p.plan[key].filter(i => i.id !== id);
  save(); render();
}
function saveExam() {
  const v = id => $(id).value.trim();
  const e = { id: uid(), date: todayStr(), steps: v('#ex-steps'), intake: v('#ex-intake'),
    meds: v('#ex-meds'), bp: v('#ex-bp'), hr: v('#ex-hr'), temp: v('#ex-temp'), o2: v('#ex-o2'), wt: v('#ex-wt') };
  P().exams.push(e);
  logActivity(`🩺 Check-up logged${e.bp ? ` · BP ${e.bp}` : ''}`);
  save(); toast('Check-up saved 🩺💗'); render();
}
function pickEmoji(el) {
  $$('.mem-emoji').forEach(b => b.classList.remove('pink'));
  el.classList.add('pink');
}
function saveMemory(direct) {
  const cap = $('#am-cap').value.trim();
  if (!cap) return toast('Please add a caption');
  const emoji = $('.mem-emoji.pink')?.dataset.e || '📷';
  const mem = { id: uid(), emoji, cap, story: $('#am-story').value.trim(),
    by: user()?.name || 'Family', grad: 'g' + (1 + Math.floor(Math.random() * 6)) };
  if (direct) {
    P().memories.unshift(mem);
    logActivity(`📷 Memory added: ${cap}`);
    toast('Added to the gallery 💗');
  } else {
    P().queue.unshift(mem);
    toast('Sent for review — thank you! 💌');
  }
  save(); back();
}

/* ═══════════════════════════════════════════════════
   FAMILY PORTAL
   ═══════════════════════════════════════════════════ */
const familyScreens = {
  dash() {
    const p = P(), d = p.day;
    const medsDone = Object.values(d.meds).filter(Boolean).length;
    return `
      <div class="greeting">How is ${esc(p.patientName)} today?</div>
      <div class="date-line">${todayLine()} · ${esc(p.name)}</div>
      <div class="pill-row">
        <span class="pill pink">${moodEmoji(d.mood)} Mood: ${d.mood ? MOODS.find(m => m[2] === d.mood)[1] : 'not logged yet'}</span>
        <span class="pill green">💊 Meds ${medsDone}/${p.plan.meds.length}</span>
        <span class="pill lav">💧 Water ${d.water}/${p.goals.water}</span>
      </div>
      ${p.queue.length ? `<div class="card alert-card"><h3>📬 ${p.queue.length} memor${p.queue.length === 1 ? 'y' : 'ies'} waiting for review</h3>
        <button class="btn btn-pink" onclick="go('hub')">Review in Memory Hub →</button></div>` : ''}
      <div class="tile-grid">
        ${[["go('hub')",      '📬', 'Memory Hub',        `${p.queue.length} in queue`],
           ["go('contrib')",  '📤', 'Contribute memory', 'share a photo & story'],
           ["go('album')",    '📖', 'Keepsake album',    'print & treasure'],
           ["go('tree')",     '🌳', 'Family tree',       'profiles & tips'],
           ["go('calendar')", '🗓️', 'Calendar',          'events & visits'],
           ["go('progress')", '🏆', 'Progress',          'milestones & streaks'],
           ["go('invites')",  '🔗', 'Family invites',    'code & members'],
           ['openSettings()', '⚙️', 'Settings',          'display & sound'],
          ].map(([a, e, l, sub]) => `
          <button class="tile" onclick="${a}">
            <span class="tile-emoji">${e}</span>
            <span class="tile-label" style="font-size:1rem">${l}</span>
            <span class="tile-sub">${sub}</span>
          </button>`).join('')}
      </div>`;
  },

  hub() {
    const p = P();
    return `
      ${backBtn()}
      <div class="greeting">Memory Hub</div>
      <div class="date-line">Review what the family sends before ${esc(p.patientName)} sees it</div>
      <div class="card">
        <h3>⏳ Waiting for review (${p.queue.length})</h3>
        ${p.queue.length ? p.queue.map(m => `
          <div class="list-row">
            <span class="list-emoji">${m.emoji}</span>
            <div class="list-main"><div class="list-title">${esc(m.cap)}</div>
              <div class="list-sub">from ${esc(m.by)} · ${esc((m.story || '').slice(0, 60))}</div></div>
            <button class="btn btn-green" onclick="approveMem('${m.id}')">✓</button>
            <button class="btn btn-danger" onclick="rejectMem('${m.id}')">✕</button>
          </div>`).join('') : '<p class="list-sub">Nothing pending — send a memory from Contribute 💗</p>'}
      </div>
      <div class="card">
        <h3>🖼️ In the gallery (${p.memories.length})</h3>
        <div class="photo-grid">
          ${p.memories.map(m => `
            <div class="memory-photo"><div class="photo-img ${m.grad}">${m.emoji}</div>
              <div class="photo-cap">${esc(m.cap)}</div></div>`).join('')}
        </div>
      </div>`;
  },

  contrib() {
    return `
      ${backBtn()}
      <div class="greeting">Contribute a memory</div>
      <div class="date-line">Send a moment — it joins the review queue</div>
      <div class="card">
        <div class="field"><label>Pick a picture</label>
          <div class="pill-row">
            ${['💒','👶','🌹','🐱','🏖️','🎂','🎣','🎄','🌻','✈️','🐕','🎹'].map((e, i) =>
              `<button class="pill mem-emoji ${i === 0 ? 'pink' : ''}" data-e="${e}" onclick="pickEmoji(this)">${e}</button>`).join('')}
          </div>
        </div>
        <div class="field"><label>Caption</label><input id="am-cap" placeholder="e.g. Summer at the lake house" /></div>
        <div class="field"><label>The story</label>
          <textarea id="am-story" placeholder="Tell ${esc(P().patientName)} the story behind this moment…"></textarea></div>
        <button class="btn btn-pink btn-big btn-block" onclick="saveMemory(false)">Send for review 📤</button>
      </div>`;
  },

  album() {
    const p = P();
    return `
      ${backBtn()}
      <div class="no-print">
        <div class="greeting">Keepsake album</div>
        <div class="date-line">Print this page for a physical album to flip through together</div>
        <button class="btn btn-pink btn-big" onclick="window.print()">🖨️ Print the album</button>
      </div>
      <div class="card" style="margin-top:14px">
        <h3 style="font-size:1.5rem;text-align:center;justify-content:center">📖 ${esc(p.patientName)}'s Keepsake Album 📖</h3>
        <p class="list-sub" style="text-align:center;margin-bottom:14px">${esc(p.name)} · printed ${todayLine()}</p>
        <div class="photo-grid">
          ${p.memories.map(m => `
            <div class="memory-photo"><div class="photo-img ${m.grad}">${m.emoji}</div>
              <div class="photo-cap">${esc(m.cap)}<br/><small style="font-weight:600;color:var(--ink-soft)">${esc(m.story || '')}</small></div>
            </div>`).join('')}
        </div>
      </div>`;
  },

  tree() {
    const p = P();
    return `
      ${backBtn()}
      <div class="greeting">Family tree</div>
      <div class="date-line">Profiles help everyone connect with ${esc(p.patientName)}</div>
      <div class="card">
        <h3>🌳 Interactive Family Tree</h3>
        <p class="list-sub" style="margin-bottom:18px">Tap any relative to see their profile</p>
        ${familyTreeHTML(p, esc(p.patientName))}
      </div>
      <div class="card">
        <h3>＋ Add a member</h3>
        <div class="form-row">
          <div class="field"><label>Name</label><input id="fm-name" placeholder="e.g. Arjun" /></div>
          <div class="field"><label>Relationship</label><input id="fm-rel" placeholder="e.g. Son" /></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Face (emoji)</label><input id="fm-emoji" placeholder="👨" maxlength="4" /></div>
          <div class="field"><label>Nickname</label><input id="fm-nick" placeholder="e.g. Arju" /></div>
        </div>
        <div class="field"><label>Hobbies</label><input id="fm-hobbies" placeholder="e.g. Cooking, cricket" /></div>
        <div class="field"><label>Topics ${esc(p.patientName)} loves</label><input id="fm-topics" placeholder="e.g. His kids, old songs" /></div>
        <div class="field"><label>Communication tip</label><input id="fm-tips" placeholder="e.g. Call after lunch; keep it short" /></div>
        <button class="btn btn-pink btn-block" onclick="addMember()">Add member 💗</button>
      </div>`;
  },

  calendar() {
    const p = P();
    const now = new Date();
    const y = now.getFullYear(), mo = now.getMonth();
    const first = new Date(y, mo, 1).getDay();
    const days = new Date(y, mo + 1, 0).getDate();
    const evFor = dIso => p.events.filter(e => e.date === dIso);
    return `
      ${backBtn()}
      <div class="greeting">Milestone calendar</div>
      <div class="date-line">${now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</div>
      <div class="card">
        <div class="cal-grid">
          ${['S','M','T','W','T','F','S'].map(d => `<div class="cal-dow">${d}</div>`).join('')}
          ${[...Array(first)].map(() => '<div class="day-cell empty"></div>').join('')}
          ${[...Array(days)].map((_, i) => {
            const iso = `${y}-${String(mo + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
            const evs = evFor(iso);
            return `<div class="day-cell ${evs.length ? 'event' : ''} ${iso === todayStr() ? 'today' : ''}">
              ${i + 1}${evs.length ? `<span class="ev-dot">${evs.map(e => e.emoji).join('')}</span>` : ''}
            </div>`;
          }).join('')}
        </div>
      </div>
      <div class="card">
        <h3>📅 Upcoming</h3>
        ${p.events.slice().sort((a, b) => a.date.localeCompare(b.date)).map(e => {
          const n = daysUntil(e.date);
          return `<div class="list-row"><span class="list-emoji">${e.emoji}</span>
            <div class="list-main"><div class="list-title">${esc(e.title)}</div>
              <div class="list-sub">${fmtDate(e.date)} · ${esc(e.who)} · ${n < 0 ? `${-n}d ago` : n === 0 ? 'today!' : `in ${n}d`}</div></div></div>`;
        }).join('')}
      </div>
      <div class="card">
        <h3>＋ Add event</h3>
        <div class="form-row">
          <div class="field"><label>Title</label><input id="ev-title" placeholder="e.g. Birthday lunch" /></div>
          <div class="field"><label>Date</label><input id="ev-date" type="date" /></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Who</label><input id="ev-who" placeholder="e.g. Ananya" /></div>
          <div class="field"><label>Emoji</label><input id="ev-emoji" placeholder="🎂" maxlength="4" /></div>
        </div>
        <button class="btn btn-pink btn-block" onclick="addEvent()">Add event 🎉</button>
      </div>`;
  },

  progress() {
    const p = P();
    const days = [...Array(7)].map((_, i) => daysAgo(6 - i));
    const H = days.map(hist);
    const medsWeek = H.reduce((a, h) => a + h.medsDone, 0);
    const medsTot = H.reduce((a, h) => a + h.medsTotal, 0);
    const waterDays = H.filter(h => h.water >= p.goals.water).length;
    const quizDays = H.filter(h => h.quiz).length;
    const milestones = [
      ['💊', 'Medicine week', `${medsWeek}/${medsTot} doses`, medsTot && medsWeek === medsTot],
      ['💧', 'Hydration hero', `${waterDays}/7 days at goal`, waterDays >= 5],
      ['🧠', 'Sharp mind', `${quizDays}/7 brain checks`, quizDays >= 4],
      ['📷', 'Memory keeper', `${p.memories.length} memories saved`, p.memories.length >= 10],
      ['💗', 'Stayed connected', `${p.activity.filter(a => a.text.includes('📞')).length} calls this week`, p.activity.filter(a => a.text.includes('📞')).length >= 3],
    ];
    return `
      ${backBtn()}
      <div class="greeting">Progress milestones</div>
      <div class="date-line">Celebrating ${esc(p.patientName)}'s wins</div>
      <div class="card">
        ${milestones.map(([e, t, s, hit]) => `
          <div class="milestone">
            <div class="ms-dot ${hit ? '' : 'dim'}">${hit ? e : '·'}</div>
            <div><div class="list-title">${t} ${hit ? '✨' : ''}</div><div class="list-sub">${s}</div></div>
          </div>`).join('')}
      </div>`;
  },

  invites() {
    const p = P();
    return `
      ${backBtn()}
      <div class="greeting">Family invites</div>
      <div class="date-line">Share this code so family can join</div>
      <div class="card" style="text-align:center">
        <p class="list-sub">Portal invite code</p>
        <div class="code-chip">${p.code}</div>
        <p class="list-sub">Family members sign up → "Join a portal" → enter this code</p>
        <button class="btn btn-pink btn-block" onclick="navigator.clipboard?.writeText('${p.code}');toast('Code copied! 💌')">Copy code</button>
      </div>
      <div class="card">
        <h3>👨‍👩‍👧 Members (${p.members.length})</h3>
        ${p.members.map(m => `
          <div class="list-row"><span class="list-emoji">${m.role === 'Owner' ? '👑' : '💗'}</span>
            <div class="list-main"><div class="list-title">${esc(m.name)}</div>
              <div class="list-sub">${esc(m.email)} · ${esc(m.role)}</div></div></div>`).join('')}
      </div>`;
  },
};

/* family interactions */
function approveMem(id) {
  const p = P();
  const i = p.queue.findIndex(m => m.id === id);
  if (i < 0) return;
  p.memories.unshift(p.queue.splice(i, 1)[0]);
  logActivity('📷 A new memory was added to the gallery');
  save(); render(); toast('Approved — now in the gallery 💗');
}
function rejectMem(id) {
  const p = P();
  p.queue = p.queue.filter(m => m.id !== id);
  save(); render(); toast('Removed from queue');
}
function addMember() {
  const v = id => $(id).value.trim();
  const name = v('#fm-name');
  if (!name) return toast('Please add a name');
  P().family.push({ id: uid(), name, rel: v('#fm-rel') || 'Family', emoji: v('#fm-emoji') || '💗',
    nick: v('#fm-nick') || name, hobbies: v('#fm-hobbies') || '—', topics: v('#fm-topics') || '—',
    tips: v('#fm-tips') || '—', phone: '' });
  save(); render(); toast(`${name} joined the family tree 🌳`);
}
function addEvent() {
  const v = id => $(id).value.trim();
  const title = v('#ev-title'), date = $('#ev-date').value;
  if (!title || !date) return toast('Add a title and date');
  P().events.push({ id: uid(), title, date, who: v('#ev-who') || 'Family', emoji: v('#ev-emoji') || '🎉' });
  save(); render(); toast('Event added 🎉');
}

/* ══════════════ REMINDERS ══════════════ */
let reminderQueue = [];
function checkReminders() {
  if (!DB.session?.portal || state.view !== 'elderly') return;
  const p = P(), d = p.day, now = nowHM();
  const tryAdd = (key, emoji, title, text, action) => {
    if (reminded.has(key)) return;
    reminded.add(key);
    reminderQueue.push({ emoji, title, text, action });
  };
  p.plan.meds.forEach(m => {
    if (m.time === now && !d.meds[m.id])
      tryAdd('m' + m.id + d.date, '💊', 'Medicine time', `Time for ${esc(m.name)}`, () => togglePlan('meds', m.id));
  });
  p.plan.routine.forEach(r => {
    if (r.time === now && !d.routine[r.id])
      tryAdd('r' + r.id + d.date, '📋', 'Routine time', `It's time for: ${esc(r.title)}`, () => togglePlan('routine', r.id));
  });
  if (['11:00', '15:00', '18:00'].includes(now) && d.water < p.goals.water)
    tryAdd('w' + now + d.date, '💧', 'Water break', `You've had ${d.water} of ${p.goals.water} glasses — time for a sip!`, () => { bumpWater(1); });
  if (['13:00', '17:00'].includes(now) && d.brain < p.goals.brain)
    tryAdd('b' + now + d.date, '🫐', 'Brain food', 'A few berries or nuts would be lovely 🧠', () => { bumpBrain(1); });
  if (reminderQueue.length) showReminder(reminderQueue[0]);
}
let currentReminder = null;
function showReminder(r) {
  if (!$('#reminder-overlay').classList.contains('hidden')) return;
  currentReminder = r;
  $('#reminder-emoji').textContent = r.emoji;
  $('#reminder-title').textContent = r.title;
  $('#reminder-text').innerHTML = r.text;
  $('#reminder-overlay').classList.remove('hidden');
  reminderSound();
}
function reminderDone() {
  $('#reminder-overlay').classList.add('hidden');
  currentReminder?.action?.();
  currentReminder = null;
  reminderQueue.shift();
  if (reminderQueue.length) setTimeout(() => showReminder(reminderQueue[0]), 400);
}
function reminderLater() {
  $('#reminder-overlay').classList.add('hidden');
  const r = reminderQueue.shift();
  if (r) setTimeout(() => { reminderQueue.push(r); showReminder(r); }, 10 * 60 * 1000);
  currentReminder = null;
}

/* ══════════════ WIRE UP ══════════════ */
$$('#view-switch .vs-btn').forEach(b =>
  b.addEventListener('click', () => requestView(b.dataset.view)));
$('#gear-btn').addEventListener('click', openSettings);
$('#portal-btn').addEventListener('click', openPortalSheet);
$('#sos-confirm').addEventListener('click', confirmSos);
$('#sos-cancel').addEventListener('click', closeSos);
$('#reminder-done').addEventListener('click', reminderDone);
$('#reminder-later').addEventListener('click', reminderLater);
$('#pin-cancel').addEventListener('click', closePin);
$('#sheet-overlay').addEventListener('click', e => { if (e.target.id === 'sheet-overlay') closeSheet(); });

setInterval(checkReminders, 20000);
setInterval(() => {
  const c = $('#where-clock');
  if (c) c.textContent = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}, 30000);

/* boot */
sb.auth.onAuthStateChange(event => {
  if (event === 'PASSWORD_RECOVERY') authGo('newpass');
});

(async () => {
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (session) {
      ME = await loadProfile(session.user);
      await loadMyPortals();
      if (MY_CODES.length) {
        const keep = MY_CODES.includes(DB.session?.portal) ? DB.session.portal : MY_CODES[0];
        DB.session = { portal: keep };
        save();
        enterApp();
        return;
      }
      authGo('onboard');
      return;
    }
  } catch (e) { /* offline / no session */ }
  // demo session restore
  if (DB.session?.portal && DB.portals[DB.session.portal]) {
    DEMO = true;
    ME = { id: 'demo', email: 'demo@memorybridge.app', name: 'Ananya', tfa: false };
    MY_CODES = Object.keys(DB.portals);
    enterApp();
    return;
  }
  renderAuth();
})();
