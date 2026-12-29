import {readFileSync} from 'node:fs';
import path from 'node:path';
import {describe,expect,it,vi} from 'vitest';
import {compareHolidayLanding} from '../../../scripts/verify-holiday-landing-hashes.mjs';
describe('read-only landing hash verification',()=>{
  it('compares served bytes against both pages and all active scripts and styles',async()=>{
    const request=vi.fn(async(input:Parameters<typeof fetch>[0])=>{
      const url=new URL(input instanceof Request?input.url:String(input));
      return new Response(readFileSync(path.join(process.cwd(),'ops/holiday-landing',path.basename(url.pathname))));
    });
    const r=await compareHolidayLanding('https://example.test/holiday-class/',{request});
    expect(r.match).toBe(true);
    expect(r.results.map((f:{file:string})=>f.file).sort()).toEqual([
      'daftar.html','holiday-v1.js','index.html','meta-tracking-v1.css','meta-tracking-v4.js','meta-tracking-v5.js',
      'pixel-v1.html','preview2-v10.css','preview2-v5.js','registration-v3.css','registration-v9.js',
    ]);
    expect(request.mock.calls.every((call:unknown[])=>String(call[0]).startsWith('https://example.test/holiday-class/'))).toBe(true);
  });
  it('reports mismatched bytes and missing files rather than publishing anything',async()=>{
    const request=vi.fn(async()=>new Response('old version'));
    expect((await compareHolidayLanding('https://example.test/holiday-class/',{request})).match).toBe(false);
    expect((await compareHolidayLanding('https://example.test/holiday-class/',{request:async()=>new Response('',{status:404})})).match).toBe(false);
  });
  it('rejects URLs containing secrets or an unencrypted remote host',async()=>{
    for(const url of ['https://user:pass@example.test/','https://example.test/?token=test','http://example.test/'])await expect(compareHolidayLanding(url)).rejects.toThrow();
  });
});
