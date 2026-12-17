import { spawn } from 'node:child_process';

export function runJsonProcess(binary, args, {env=process.env, input, timeout=180_000, maxBuffer=16*1024*1024}={}) {
  return new Promise((resolve, reject) => {
    const grouped=process.platform!=='win32';
    const child=spawn(binary,args,{env,stdio:['pipe','pipe','pipe'],windowsHide:true,detached:grouped});
    const chunks=[];let bytes=0,reason=null,killer;
    const stop=error=>{
      if(reason)return;reason=error;
      const signal=name=>{try{if(grouped&&child.pid)process.kill(-child.pid,name);else child.kill(name);}catch{}};
      signal('SIGTERM');killer=setTimeout(()=>signal('SIGKILL'),1500);
    };
    const fail=(message,code)=>Object.assign(new Error(message),{code});
    const timer=setTimeout(()=>stop(fail('补充驱动执行超时；请核对平台结果后重试','PROVIDER_TIMEOUT')),timeout);
    child.stdout.on('data',chunk=>{bytes+=chunk.length;if(bytes>maxBuffer)stop(fail('补充驱动响应过大','PROVIDER_OUTPUT_LIMIT'));else chunks.push(chunk);});
    child.stderr.on('data',chunk=>{bytes+=chunk.length;if(bytes>maxBuffer)stop(fail('补充驱动输出过大','PROVIDER_OUTPUT_LIMIT'));});
    child.stdin.on('error',()=>{if(input!=null)stop(fail('无法传入补充驱动参数','PROVIDER_STDIN_ERROR'));});
    child.on('error',()=>{reason=fail('无法启动补充驱动，请检查依赖安装','PROVIDER_START_ERROR');});
    child.on('close',code=>{
      clearTimeout(timer);clearTimeout(killer);if(reason)return reject(reason);
      let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reject(fail('补充驱动未返回有效 JSON','PROVIDER_INVALID_JSON'));}
      if(code!==0||value?.ok===false)return reject(fail('补充驱动请求未成功，请检查账号或平台验证要求','PROVIDER_REQUEST_FAILED'));
      resolve(value);
    });
    child.stdin.end(input);
  });
}
