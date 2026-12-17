import {spawn} from 'node:child_process';
import {mkdir,copyFile,chmod,writeFile,readFile,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const source=join(root,'work','upstreams','atp');
const revision='adfb90b477a79b677414eb2c1fcae4792cebc325';
function command(bin,args,{cwd=root,capture=false}={}) {return new Promise((resolveRun,reject)=>{const child=spawn(bin,args,{cwd,stdio:capture?['ignore','pipe','inherit']:'inherit'});let out='';if(capture)child.stdout.on('data',c=>out+=c);child.on('error',reject);child.on('close',code=>code===0?resolveRun(out.trim()):reject(new Error(bin+' exited '+code)));});}
await mkdir(join(root,'work','upstreams'),{recursive:true});
try {await access(join(source,'.git'));} catch {await command('git',['clone','--filter=blob:none','https://github.com/WindustH/atp.git',source]);}
const actual=await command('git',['rev-parse','HEAD'],{cwd:source,capture:true});
if(actual!==revision){const dirty=await command('git',['status','--porcelain'],{cwd:source,capture:true});if(dirty)throw new Error('ATP source has local modifications; refusing checkout');await command('git',['fetch','origin',revision],{cwd:source});await command('git',['checkout','--detach',revision],{cwd:source});}
const manifest=await readFile(join(source,'Cargo.toml'),'utf8');if(!manifest.includes('license = "MIT"'))throw new Error('Unexpected ATP license');
await command('cargo',['build','--release','--locked','--no-default-features','--features','cli,weibo,kuaishou,bilibili,xianyu','--bin','atp'],{cwd:source});
const binDir=join(root,'.local-tools','bin');await mkdir(binDir,{recursive:true});
await copyFile(join(source,'target','release',process.platform==='win32'?'atp.exe':'atp'),join(binDir,process.platform==='win32'?'atp.exe':'atp'));
await chmod(join(binDir,process.platform==='win32'?'atp.exe':'atp'),0o755);
await copyFile(join(source,'LICENSE'),join(root,'.local-tools','ATP-LICENSE'));
await writeFile(join(root,'.local-tools','atp.json'),JSON.stringify({repository:'WindustH/atp',revision,features:['cli','weibo','kuaishou','bilibili','xianyu'],license:'MIT'},null,2));
console.log('Installed pinned ATP in .local-tools/bin');
