import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,writeFile,readFile,chmod,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const assets={
  'darwin-arm64':['xiaohongshu-mcp-darwin-arm64','0153025d0c3b05d51e93f8d281fd05bbcc4c63727a9ff54f174c2449b674384b'],
  'linux-x64':['xiaohongshu-mcp-linux-amd64','6bdf39856c42afa0c60c226b82441817ec49511579ba7bbe3a87b164cb3d9cdd'],
  'win32-x64':['xiaohongshu-mcp-windows-amd64.exe','b687e45f5368c419b8657f93e3247bbec49cd6b11a71c6629b128365f53e54b2'],
};
const asset=assets[process.platform+'-'+process.arch];
if(!asset)throw new Error('No pinned XHS binary for '+process.platform+'-'+process.arch);
function download(url,path){return new Promise((done,fail)=>{const child=spawn('curl',['-fsSL','--retry','2','--max-time','300','--proto','=https','--proto-redir','=https','-o',path,url],{stdio:'inherit'});child.on('error',fail);child.on('close',code=>code===0?done():fail(new Error('Download failed: '+code)));});}
const dir=join(root,'.local-tools','bin');await mkdir(dir,{recursive:true});
const downloadPath=join(dir,asset[0]+'.download');
await download('https://github.com/xpzouying/xiaohongshu-mcp/releases/download/v2.8.0/'+asset[0],downloadPath);
const bytes=await readFile(downloadPath);
if(createHash('sha256').update(bytes).digest('hex')!==asset[1])throw new Error('XHS SHA256 mismatch; refusing installation');
const target=join(dir,process.platform==='win32'?'xiaohongshu-mcp.exe':'xiaohongshu-mcp');
await writeFile(target+'.tmp',bytes,{mode:0o755});await rename(target+'.tmp',target);await chmod(target,0o755);
await download('https://raw.githubusercontent.com/xpzouying/xiaohongshu-mcp/v2.8.0/LICENSE',join(root,'.local-tools','XHS-LICENSE'));
await writeFile(join(root,'.local-tools','xhs.json'),JSON.stringify({version:'v2.8.0',repository:'xpzouying/xiaohongshu-mcp',asset:asset[0],sha256:asset[1],license:'Apache-2.0'},null,2));
console.log('Installed SHA256-verified XHS v2.8.0; first start prepares upstream browser cache');
