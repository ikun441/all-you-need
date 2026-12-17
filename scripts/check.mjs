import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
async function scan(dir){const files=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory()&&e.name!=='fixtures')files.push(...await scan(p));else if(e.isFile()&&/\.m?js$/.test(p))files.push(p);}return files;}
const files=['serve.mjs',...await scan('server'),...await scan('scripts'),...await scan('src'),...await scan('public')];
for(const file of files){const r=spawnSync(process.execPath,['--check',file],{stdio:'inherit'});if(r.status!==0)process.exit(r.status||1);}console.log('Syntax OK: '+files.length+' files');
