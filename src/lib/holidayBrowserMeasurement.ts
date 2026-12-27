'use client';

let bridge:HTMLIFrameElement|undefined;
function measurementAllowed() {
  try { return localStorage.getItem('clevio-holiday-analytics') !== 'no'; }
  catch { return false; }
}
/** Keep third-party code off the invoice document and its bearer-token URL. */
export async function sendHolidayBrowserMeasurement(name:string,id:string,value?:number):Promise<boolean> {
  // Match the landing page marker. The iframe handles concurrent messages,
  // while this key survives invoice reloads, method changes and regenerated QR codes.
  const key = `clevio-holiday-measured:${name}:${id}`;
  if (!measurementAllowed()) return false;
  try {
    if (sessionStorage.getItem(key) === '1') return true;
  } catch { /* The iframe still deduplicates within this document. */ }
  if(!bridge){
    bridge=document.createElement('iframe');
    bridge.src='/holiday-measurement';bridge.hidden=true;bridge.title='Pengukuran Holiday Class';
    bridge.referrerPolicy='no-referrer';bridge.sandbox.add('allow-scripts');
    document.body.appendChild(bridge);
  }
  const frame=bridge;
  return new Promise(resolve=>{
    let finished=false;
    const nonce=crypto.randomUUID();
    const finish=(ok:boolean)=>{
      if(finished)return;
      finished=true;
      clearInterval(retry);
      clearTimeout(timeout);
      window.removeEventListener('message',receive);
      if (ok) {
        try { sessionStorage.setItem(key, '1'); } catch { /* Storage is optional. */ }
      }
      resolve(ok);
    };
    const receive=(event:MessageEvent)=>{if(event.source===frame.contentWindow&&event.data?.type==='HOLIDAY_MEASURED'&&event.data?.nonce===nonce)finish(true);};
    const send=()=>{
      if (!measurementAllowed()) return finish(false);
      frame.contentWindow?.postMessage({type:'HOLIDAY_MEASURE',name,id,value,nonce},'*');
    };
    window.addEventListener('message',receive);
    const retry=setInterval(send,150);
    const timeout=setTimeout(()=>finish(false),2500);
    send();
  });
}
