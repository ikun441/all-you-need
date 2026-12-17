#!/usr/bin/env node
// A local test process only; never loaded by the application runtime.
import { readFile, writeFile, mkdir, appendFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
const args=process.argv.slice(2), root=process.env.CATBUS_HOME, p=args[0], r=args[1], a=args[2];
const dir=join(root,'fixture'); await mkdir(dir,{recursive:true});
const alias=args[args.indexOf('--account')+1];
const file=join(dir,String(alias)+'.json');
const out=(data,page=null)=>process.stdout.write(JSON.stringify({ok:true,data,page,error:null}));
if(args.includes('--version')) { console.log('0.3.0-test'); process.exit(); }
await appendFile(join(dir,'commands.jsonl'),JSON.stringify(args)+'\n');
if(args.includes('--help')) {
 console.log(' --limit <n>\n --time <all|day|week|half_year>\n --text <值>\n --title <值>\n --image <值>\n --video <值>\n --reply-to <值>\n --root <值>\n --to <值>\n --conversation <值>\n --item <值>'); process.exit();
}
if(p==='platforms') {
 out({commands:[['item','search'],['item','publish'],['comment','add'],['msg','send']].map(([resource,action])=>({resource,action,endpoint:'web',status:p==='xhs'&&resource==='comment'?'planned':'implemented',upstream:'full'}))}); process.exit();
}
if(r==='auth'&&a==='login') {
 let id;
 if(args[args.indexOf('--method')+1]==='cookie') {
  let input='';for await(const chunk of process.stdin)input+=chunk;
  id=/u=(\w+)/.exec(input)?.[1];if(!id)process.exit(1);
 } else {
  const png=join(root,'cache',p,'qrcode.png');await mkdir(join(root,'cache',p),{recursive:true});
  await writeFile(png,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'));
  process.stderr.write('[catbus] 已扫码，请在手机上确认\n');
  for(let i=0;i<300;i++) {try{id=JSON.parse(await readFile(join(dir,alias+'.ack'),'utf8')).id;break;}catch{await delay(10);}}
  if(!id)process.exit(1);
 }
 await writeFile(file,JSON.stringify({id}));out({user:{id,name:'Fixture '+id},account:alias});process.exit();
}
if(r==='auth'&&a==='status') {let v=null;try{v=JSON.parse(await readFile(file,'utf8'));}catch{}out({logged_in:!!v,user:v?{id:v.id,name:'Fixture '+v.id}:null});process.exit();}
if(r==='auth'&&a==='logout') {const{rm}=await import('node:fs/promises');await rm(file,{force:true});out({logged_out:true});process.exit();}
if(r==='item'&&a==='search') {out(args.includes('many')?Array.from({length:40},(_,i)=>({id:'p'+i,cookie:'fixture-hidden'})):[{id:'p1'},{id:'p2'}],{has_more:false,cursor:'last'});process.exit();}
out({id:'fixture-result',resource:r,action:a});
