// Read-only: no SSH, local writes, uploads, restarts or deployment actions.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const baseline={
  "meta-tracking-v3.js": "546094b7daac9f54798936d9acf61ab510217e0b115aceed88676f2acc834faa",
  "preview2-v4.js": "af6a428d60f3ab730b4cb6c434747a0a5ebadeb2a6826682839ff9615ab47180",
  "registration-v8.js": "d73a88feaaccd129901726a40690984979f9063cedeafdc0ef0cbe6f030f196b",
  "meta-tracking-v1.css": "5a7436c4a25251ffe77aaecb6784e866cd45a6cb7f4e3a98b19f5d030fba3849",
  "preview2-v9.css": "a5efc89eca99b7a5aac3f316a142351f0e1a594325c90798fa0a25da66ff34d1",
  "registration-v2.css": "dd9cf0766ee370b562dc2d4455fd1a699ba9c1a4bb4c551c72e4db92adcfebd8",
  "index.html": "9bffc2dad589b26a39c97b90b328e0700a95719bff2f878d2d151e59fd3a6b52"
};
export async function compareHolidayLanding(base,{baselineOnly=false,request=fetch,root=path.join(process.cwd(),'ops/holiday-landing')}={}) {
  const url=new URL(base);
  if(url.username||url.password||url.search||url.hash||!['https:','http:'].includes(url.protocol)||url.protocol==='http:'&&!['localhost','127.0.0.1'].includes(url.hostname))throw Error('Use an HTTPS landing directory URL, without credentials, query or fragment.');
  if(!url.pathname.endsWith('/'))url.pathname+='/';
  const files=baselineOnly?Object.keys(baseline):['index.html','daftar.html','pixel-v1.html'];
  if (!baselineOnly) {
    const assets=new Set();
    for (const page of files) {
      const html=await fs.readFile(path.join(root,page),'utf8');
      for (const match of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["']\.\/([^"']+\.(?:js|css))["']/g)) {
        if(!/^[-a-zA-Z0-9.]+\.(?:js|css)$/.test(match[1]))throw Error('Invalid local asset reference');
        assets.add(match[1]);
      }
    }
    files.push(...assets);
  }
  const results=[];
  for(const file of files) {
    const expected=baselineOnly?baseline[file]:hash(await fs.readFile(path.join(root,file)));
    const response=await request(new URL(file,url),{method:'GET',headers:{'Cache-Control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(15000)});
    const actual=response.ok?hash(Buffer.from(await response.arrayBuffer())):null;
    results.push({file,status:response.status,expected,actual,match:actual===expected});
  }
  return {mode:baselineOnly?'captured-baseline':'local-candidate',match:results.every(r=>r.match),results};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const url=process.argv.slice(2).find(x=>!x.startsWith('--'));
  if(!url)console.log('Usage: node scripts/verify-holiday-landing-hashes.mjs <https://host/holiday-class/> [--baseline]. Read-only; mismatch exits 2.');
  else compareHolidayLanding(url,{baselineOnly:process.argv.includes('--baseline')}).then(result=>{console.log(JSON.stringify(result,null,2));if(!result.match)process.exitCode=2;}).catch(()=>{console.error('Read-only landing hash verification failed. Check URL, redirects and availability. No files were modified.');process.exitCode=1;});
}
