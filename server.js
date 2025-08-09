import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { v4 as uuidv4 } from 'uuid';

const app = express();
app.use(helmet());
app.use(cors()); // demo: allow all origins
app.use(express.json());
app.use(morgan('dev'));

const MAX_VIEWS_PER_DAY = 3;
const users = new Map();
const campaigns = [
  { id: 'ooredoo1', brand: 'Ooredoo', title: 'Campagne Ooredoo — 30s', length: 30, payout: 50, youtubeId: 'ASZAzlRvh5g' },
  { id: 'cocacola1', brand: 'Coca-Cola', title: 'Coca-Cola — 30s', length: 30, payout: 50, youtubeId: 'V3u96pvOSCE' }
];
const wallet = new Map();
const idempotency = new Set();
const dayCounters = new Map();
const logs = [];

const todayKey = () => new Date().toISOString().slice(0,10);
const getCounters = (phone) => {
  const k = todayKey();
  const e = dayCounters.get(phone);
  if(!e || e.day !== k){ dayCounters.set(phone, { day:k, views:0, shares:0 }); return dayCounters.get(phone); }
  return e;
};

app.get('/health', (req,res)=>res.json({status:'ok', time:new Date().toISOString()}));

app.post('/auth/send-otp', (req,res)=>{
  const { phone } = req.body || {};
  if(!phone) return res.status(400).json({ error:'phone required' });
  const otp = process.env.DEMO_OTP || '123456';
  users.set(phone, { phone, otp, verified:false });
  res.json({ ok:true, message:'OTP sent (demo)', otp });
});
app.post('/auth/verify-otp', (req,res)=>{
  const { phone, otp } = req.body || {};
  const u = users.get(phone);
  if(!u || u.otp !== otp) return res.status(401).json({ error:'invalid otp' });
  u.verified = true;
  if(!wallet.has(phone)) wallet.set(phone, { balance:0, txs:[] });
  getCounters(phone);
  res.json({ ok:true, user:{ phone } });
});

app.get('/campaigns', (req,res)=>res.json({ items: campaigns }));
app.get('/limits/:phone', (req,res)=>{
  const c = getCounters(req.params.phone);
  res.json({ day:c.day, views:c.views, shares:c.shares, maxViewsPerDay:MAX_VIEWS_PER_DAY, remainingViews: Math.max(0, MAX_VIEWS_PER_DAY - c.views) });
});

app.post('/reward', (req,res)=>{
  const { phone, amount, idempotency_token, reason } = req.body || {};
  if(!phone || !amount || !idempotency_token) return res.status(400).json({ error:'phone, amount, idempotency_token required' });
  if(idempotency.has(idempotency_token)) return res.json({ status:'duplicate', message:'Already processed', token:idempotency_token });
  idempotency.add(idempotency_token);

  const counters = getCounters(phone);
  if((reason || 'view') === 'view' && counters.views >= MAX_VIEWS_PER_DAY){
    return res.status(429).json({ error:'daily view limit reached', views:counters.views, max:MAX_VIEWS_PER_DAY });
  }

  logs.unshift({ ts:new Date().toISOString(), phone, amount, token:idempotency_token, reason:reason||'view' });
  if((reason || 'view') === 'view') counters.views += 1; else if(reason === 'share_bonus') counters.shares += 1;
  dayCounters.set(phone, counters);

  const w = wallet.get(phone) || { balance:0, txs:[] };
  w.balance += amount;
  const tx = { id: uuidv4(), desc: `${amount} DZD — ${reason==='share_bonus'?'Bonus partage (Crédit Internet mobile)':'Vue certifiée (Crédit Internet mobile)'}`, amount, date: new Date().toISOString() };
  w.txs.unshift(tx);
  wallet.set(phone, w);

  res.json({ status:'success', message:'Credit added successfully', token:idempotency_token, balance:w.balance, tx, counters });
});

app.get('/wallet/:phone', (req,res)=>{
  const { phone } = req.params;
  const w = wallet.get(phone) || { balance:0, txs:[] };
  const c = getCounters(phone);
  res.json({ ...w, counters:c, maxViewsPerDay:MAX_VIEWS_PER_DAY });
});

app.get('/logs', (req,res)=>res.json({ items: logs.slice(0,200) }));

const port = process.env.PORT || 10000;
app.listen(port, ()=>console.log(`PARAD backend listening on :${port}`));
