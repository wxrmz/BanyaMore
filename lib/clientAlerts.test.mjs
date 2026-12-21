import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { announcePosts, editWatch, runWatches, watchOf } from './clientAlerts.ts';
import { createPost, updatePost } from './clientContent.ts';
import { saveSubscriber, getSubscriber } from './clientSubscribers.ts';
import { deliver, verifiedClickRef } from './clientNotifications.ts';
import { DEFAULT_BATHS } from './yclientsConfig.ts';
import { computeCleaningTasks, DEFAULT_CLEANING_SETTINGS } from './cleaning.ts';

const dir = process.cwd();
const originalFetch = globalThis.fetch;
const date = '2026-12-14';
const booking = { id: 1, staff_id: DEFAULT_BATHS[0].staffId, datetime: date+'T12:00:00+10:00', seance_length:9000, technical_break_duration:1800 };
const request = {bath:'small',date,from:'12:00',to:'14:00'};

async function setup(t) {
  const temp = await mkdtemp(join(tmpdir(),'bm-alerts-'));
  process.chdir(temp);
  t.after(async()=>{ process.chdir(dir);globalThis.fetch=originalFetch;await rm(temp,{recursive:true,force:true}); });
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-13T01:00:00+10:00')});
  const device = n => saveSubscriber({subscription:{endpoint:'https://fcm.googleapis.com/fcm/send/test'+n,keys:{p256dh:'p'.repeat(60),auth:'a'.repeat(16)}},
    categories:{windows:true,news:n===1},consents:{personalData:true,marketing:n===1}});
  const a=await device(1), b=await device(2);
  const sent=[];
  const send = input => deliver(input, async ([sub],payload)=>{
    sent.push(payload);
    return [{ok:true,gone:false,endpoint:sub.endpoint}];
  });
  return {a:await getSubscriber(a.id), read:()=>getSubscriber(a.id), other:()=>getSubscriber(b.id),send,sent};
}

for (const state of [{deleted:true},{attendance:-1}]) test('whole small bath interval, partial conflict, cleaning and duplicate jobs '+JSON.stringify(state),async t=>{
  const {a,read,other,send,sent}=await setup(t);
  let rows=[booking],starts=['12:00'];
  globalThis.fetch=async input=>Response.json({success:true,data:String(input).includes('/records/')?rows:starts});
  await editWatch(a,request);
  await editWatch(a,request);
  assert.equal((await read()).watches.length,1);
  rows=[{...booking,...state},{...booking,id:2,datetime:date+'T13:30:00+10:00'}];
  await runWatches(send);
  rows[1].datetime=date+'T14:00:00+10:00';
  await runWatches(send);
  assert.equal(sent.length,0);
  rows.pop();
  await Promise.all([runWatches(send),runWatches(send)]);
  await runWatches(send);
  assert.equal(sent.length,1);
  assert.match(sent[0].body,/Малая баня.*14.12.2026.*12:00–14:00/);
  assert.equal((await read()).inbox[0].body,sent[0].body);
  assert.equal((await other()).inbox,undefined);
  await assert.rejects(editWatch(a,request),/уже свободно/);
  assert.throws(()=>watchOf({...request,to:'12:30'}),/два часа/);
});

test('publish, history, signed link, consent, edit, delayed publication',async t=>{
  const {a,read,other,send,sent}=await setup(t);
  const fields={title:'Новость',body:'Полный текст '.repeat(100).trim(),type:'news',status:'published'};
  const p=await createPost({...fields,status:'draft'});
  await announcePosts(send);
  assert.equal(sent.length,0);
  await updatePost(p.id,fields);
  await Promise.all([announcePosts(send),announcePosts(send)]);
  await updatePost(p.id,{...fields,title:'Изменено'});
  await announcePosts(send);
  assert.equal(sent.length,1);
  const msg=(await read()).inbox[0];
  assert.equal(msg.body,fields.body);
  assert.equal(msg.url,'/app#post-'+p.id);
  const query=new URL(sent[0].url,'https://example.test').searchParams;
  assert.equal(await verifiedClickRef(msg.id,query.get('s')),a.ref);
  assert.equal(await verifiedClickRef(msg.id,'wrong'),null);
  assert.equal((await other()).inbox,undefined);
  await createPost({...fields,publishAt:'2026-12-13T02:00'});
  await announcePosts(send);
  assert.equal(sent.length,1);
  t.mock.timers.tick(3600000);
  await announcePosts(send);
  assert.equal(sent.length,2);
});

test('cleaning shifts after transfer to another bath and extension',()=>{
  const window={from:Date.parse(date+'T06:00:00+10:00'),to:Date.parse(date+'T23:59:00+10:00')};
  const get=r=>computeCleaningTasks([r],DEFAULT_CLEANING_SETTINGS,window)[0];
  const initial=get(booking);
  assert.equal(initial.bookingEnd,Date.parse(date+'T14:00:00+10:00'));
  assert.equal(initial.requiredMinutes,30);
  const moved=get({...booking,staff_id:DEFAULT_BATHS[1].staffId,datetime:date+'T13:00:00+10:00',seance_length:10800});
  assert.notEqual(moved.bathId,initial.bathId);
  assert.equal(moved.bookingEnd,initial.bookingEnd+90*60000);
});

test('watch fires when a no-show frees the interval even if YCLIENTS still holds the start', async t => {
  const {a,send,sent}=await setup(t);
  let rows=[{...booking, seance_length: 3.5*3600+1800}];
  globalThis.fetch=async input=>Response.json({success:true,data:String(input).includes('/records/')?rows:[]});
  await editWatch(a,{bath:'small',date,from:'12:00',to:'15:30'});
  await runWatches(send);
  assert.equal(sent.length,0);
  rows=[{...rows[0],attendance:-1}];
  await runWatches(send);
  await runWatches(send);
  assert.equal(sent.length,1);
  assert.match(sent[0].body,/12:00–15:30/);
});

test('watch across midnight waits for the next-day part to free up', async t => {
  const {a,send,sent}=await setup(t);
  const night={...booking,id:5,datetime:'2026-12-15T00:30:00+10:00'};
  let rows=[{...booking,datetime:date+'T22:00:00+10:00'},night];
  globalThis.fetch=async input=>Response.json({success:true,data:String(input).includes('/records/')?rows:[]});
  await editWatch(a,{bath:'small',date,from:'22:00',to:'01:00'});
  rows=[night];
  await runWatches(send);
  assert.equal(sent.length,0);
  rows=[{...night,deleted:true}];
  await runWatches(send);
  assert.equal(sent.length,1);
  assert.match(sent[0].body,/22:00–01:00 следующего дня/);
});

test('one watch run reads YCLIENTS records once per date, not once per watched interval', async t => {
  const {a,send}=await setup(t);
  const rows=[booking,{...booking,id:2,staff_id:DEFAULT_BATHS[1].staffId}];
  let reads=0;
  globalThis.fetch=async input=>{ if(String(input).includes('/records/')) reads++; return Response.json({success:true,data:String(input).includes('/records/')?rows:[]}); };
  await editWatch(a,request);
  await editWatch(a,{...request,bath:DEFAULT_BATHS[1].id});
  await editWatch(a,{...request,from:'13:00',to:'15:00'});
  reads=0;
  await runWatches(send);
  assert.equal(reads,1);
});
