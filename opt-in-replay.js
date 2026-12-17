// Optional, site-scoped Microsoft Clarity. No network activity until a separate opt-in.
(() => {
  'use strict';
  const {host, project, routes, languages, spa, needsAnalytics} = {"host":"favicondl.com","project":"zueddpmli7","routes":["/","/favicon-checker","/documentation","/brand-kit-api","/brandfetch-alternative","/clearbit-logo-alternative"],"languages":["en","zh","ja","ko","es"],"spa":false,"needsAnalytics":false};
  if (location.origin !== 'https://' + host || window.self !== window.top ||
      document.getElementById('optional-clarity') || window.clarity ||
      navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
  let path = location.pathname.replace(/(?:\/index)?\.html$/, '').replace(/\/$/, '') || '/';
  let language = document.documentElement.lang.split('-')[0].toLowerCase();
  const folder = path.split('/')[1];
  if (languages.includes(folder) && folder !== 'en') {
    language = folder;
    path = path.slice(folder.length+1) || '/';
  }
  if (!routes.includes(path) || location.search || location.hash || /[?#@]/.test(document.referrer)) return;
  if (spa && !window.navigation) return; // Require a pre-navigation signal before leaving a public SPA route.
  const copy = {
  "en": [
    "Optional session replay settings",
    "Allow this site and Microsoft Clarity to use cookies (_clck, _clsk) and device, click and scroll data on selected public pages to improve navigation with heatmaps and text-masked session replay? Ad storage is off. Your choice is stored here for 90 days. You can decline or withdraw in this panel at any time.",
    "Allow",
    "Decline",
    "Microsoft privacy statement",
    "On",
    "Off"
  ],
  "zh": [
    "可选的会话回放设置",
    "是否允许本站与 Microsoft Clarity 在部分公开页面使用 Cookie（_clck、_clsk）和设备、点击及滚动数据，生成热图和遮盖文字的会话回放以改进导航？广告存储关闭。选择在本机保存 90 天，可随时在此拒绝或撤回。",
    "允许",
    "拒绝",
    "微软隐私声明",
    "已启用",
    "已关闭"
  ],
  "ja": [
    "セッション再生の設定（任意）",
    "使いやすさの改善のため、一部の公開ページで当サイトと Microsoft Clarity が Cookie（_clck、_clsk）、端末情報、クリック、スクロールを使ってヒートマップと文字を隠したセッション再生を作成することを許可しますか？ 広告用の保存は無効です。選択は端末に 90 日間保存され、ここでいつでも拒否または撤回できます。",
    "許可する",
    "拒否する",
    "Microsoft のプライバシーに関する声明",
    "オン",
    "オフ"
  ],
  "ko": [
    "세션 다시 보기 설정 (선택)",
    "사이트 이용 환경 개선을 위해 이 사이트와 Microsoft Clarity가 일부 공개 페이지에서 쿠키(_clck, _clsk)와 기기 정보, 클릭 및 스크롤 데이터를 사용하여 히트맵과 텍스트를 가린 세션 다시 보기를 생성하도록 허용할까요? 광고 저장은 꺼져 있습니다. 선택은 이 기기에 90일 동안 저장되며 언제든 여기에서 거부하거나 철회할 수 있습니다.",
    "허용",
    "거부",
    "Microsoft 개인정보처리방침",
    "켜짐",
    "꺼짐"
  ],
  "es": [
    "Ajustes de reproducción de sesiones (opcional)",
    "¿Permites que este sitio y Microsoft Clarity utilicen cookies (_clck, _clsk), información del dispositivo, clics y desplazamientos para crear mapas de calor y reproducir sesiones con el texto oculto en ciertas páginas públicas? La finalidad es mejorar la navegación. El almacenamiento publicitario está desactivado. Puedes rechazar o retirar el permiso aquí. Tu elección se guarda en este dispositivo durante 90 días.",
    "Permitir",
    "Rechazar",
    "Privacidad de Microsoft",
    "Activado",
    "Desactivado"
  ]
};
  const [title,notice,yes,no,policy,on,off] = copy[language] || copy[languages[0]];
  const key = 'clarity.opt-in.v1.' + project;
  const domain = host.replace(/^www\./,'');
  let running=false, stopped=false;
  function read() {
    try {
      const record=JSON.parse(localStorage.getItem(key));
      if (record && record.expires>Date.now() && typeof record.allowed==='boolean') return record.allowed;
    } catch {}
    return null;
  }
  function eligible() {
    if (!needsAnalytics) return true;
    try {return localStorage.getItem('xchat-cookie-consent')==='accepted'} catch {return false}
  }
  const area=document.createElement('aside');
  area.id='optional-clarity';
  area.setAttribute('aria-label',title);
  area.style.cssText='display:block;clear:both;position:relative;box-sizing:border-box;color-scheme:light dark;background:Canvas;color:CanvasText;padding:10px 18px;text-align:center;font:14px/1.55 system-ui,sans-serif';
  const box=document.createElement('details');
  const label=document.createElement('summary');
  label.style.cssText='cursor:pointer;font:inherit;display:list-item;list-style-position:inside';
  const text=document.createElement('p');
  text.style.cssText='margin:10px auto;max-width:68ch;color:inherit;font:inherit';
  text.textContent=notice+' ';
  const link=document.createElement('a');
  link.href='https://privacy.microsoft.com/privacystatement';
  link.rel='noopener noreferrer';link.target='_blank';link.textContent=policy;
  link.style.cssText='color:inherit;text-decoration:underline';
  text.append(link);
  box.append(label,text);
  for(const [value,caption] of [[false,no],[true,yes]]){
    const button=document.createElement('button');
    button.type='button'; button.textContent=caption;
    button.style.cssText='cursor:pointer;background:transparent;color:inherit;border:1px solid currentColor;border-radius:6px;margin:4px;padding:7px 14px;font:inherit';
    button.addEventListener('click',()=>choose(value));
    box.append(button);
  }
  area.append(box);
  function clearCookies() {
    for(const name of ['_clck','_clsk'])for(const scope of ['', '; Domain='+domain,'; Domain='+host])
      document.cookie=name+'=; Max-Age=0; Path=/; Secure; SameSite=Lax'+scope;
  }
  function end(revoke=false){
    if (running) {
      if (revoke) window.clarity('consentv2',{ad_Storage:'denied',analytics_Storage:'denied'});
      window.clarity('stop');
      running=false;
    }
    if(revoke) clearCookies();
  }
  function leave(){
    stopped=true;
    area.hidden=true;area.style.display='none';
    end();
  }
  function load(){
    if(running || stopped || document.prerendering || !eligible() || window.clarity) return;
    if(document.querySelector('[contenteditable="true"]') ||
       Array.from(document.querySelectorAll('input[type=text],input:not([type]),input[type=url],input[type=email],input[type=search],input[type=password],input[type=file],textarea')).some(e=>e.value)) return;
    document.body.setAttribute('data-clarity-mask','true');
    const clarity=window.clarity=function(){(clarity.q ||= []).push(arguments)};
    clarity('consentv2',{ad_Storage:'denied',analytics_Storage:'granted'});
    const tag=document.createElement('script');
    tag.async=true;
    tag.referrerPolicy='no-referrer';
    tag.src='https://www.clarity.ms/tag/'+project;
    running=true;
    document.head.append(tag);
  }
  function sync(){
    if(stopped)return;
    const enabled=eligible(),decision=read();
    area.hidden=!enabled;area.style.display=enabled?'block':'none';
    label.textContent=title+(decision===true?' · '+on:decision===false?' · '+off:'');
    if(enabled && decision===true)load();
    else if(running){end(true);location.reload()}
  }
  function choose(value){
    if(value && !eligible())return;
    try{localStorage.setItem(key,JSON.stringify({allowed:value,expires:Date.now()+90*86400000}))}catch{}
    box.open=false;
    label.focus();
    if(!value) {
      const wasRunning=running;
      end(true);
      if(wasRunning){location.reload();return}
    }
    sync();
  }
  function ready(){
    // End before tool input, file selection, embedded media output, or an SPA route change.
    document.addEventListener('focusin',e=>{
      if(e.target.closest('input, textarea, [contenteditable="true"], [role="textbox"]'))leave();
    },true);
    for(const name of ['beforeinput','drop','paste','submit'])document.addEventListener(name,leave,true);
    window.navigation?.addEventListener('navigate',leave);
    window.addEventListener('storage',e=>{
      if(e.key===null || e.key===key || (needsAnalytics && e.key==='xchat-cookie-consent'))sync();
    });
    if(needsAnalytics)window.addEventListener('cookie-consent-updated',sync);
    window.addEventListener('pageshow',e=>{if(e.persisted)sync()});
    box.open=read()===null;
    document.body.append(area);
    sync();
  }
  if(document.prerendering)document.addEventListener('prerenderingchange',ready,{once:true});
  else ready();
})();
