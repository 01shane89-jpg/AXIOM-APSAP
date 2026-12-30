// The standby's sign-in screen. Sent with status 401, so the service worker passes it on and never saves it over the app (sw.js).
export const PAGE = (nonce) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AXIOM OSAP</title>
<style nonce="${nonce}">body{font:16px/1.5 system-ui,sans-serif;background:#DEE3E9;color:#141B23;margin:0;padding:24px 16px;display:grid;min-height:90vh;place-items:center}main{background:#fff;max-width:400px;width:100%;box-sizing:border-box;padding:24px;border-radius:8px}h1{font-size:20px;margin:0 0 8px}label{display:block;margin:16px 0 4px;font-weight:600}input,button{font:inherit;width:100%;box-sizing:border-box;min-height:44px;padding:8px 12px;border-radius:6px;border:1px solid #6B7785}button{margin-top:12px;background:#1D5A86;border-color:#1D5A86;color:#fff}button.alt{background:none;color:#1D5A86;border:0;text-decoration:underline}[hidden]{display:none}</style>
<main><h1>OSAP is on its backup server</h1><p>The main server is down. Sign in with a code sent to your account's email. Your password stays with the main server and is not needed.</p>
<form id="a"><label for="e">Email</label><input id="e" type="email" autocomplete="email" required><button>Email me a code</button></form>
<form id="b" hidden><label for="c">Code from the email</label><input id="c" inputmode="numeric" autocomplete="one-time-code" maxlength="12" required><button>Sign in</button></form>
<p id="m" role="status"></p><button class="alt" id="s">Use what this device has saved</button>
<p>Until the main server is back, you cannot create an account, change a plan or edit team records.</p></main>
<script nonce="${nonce}">
var $=function(i){return document.getElementById(i)},say=function(t){$("m").textContent=t};
function post(p,o){return fetch(p,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(o)}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error);return j})})}
$("a").onsubmit=function(ev){ev.preventDefault();say("Sending…");post("/standby/code",{email:$("e").value}).then(function(){$("b").hidden=false;$("c").focus();say("If that email has an OSAP account, a code is on its way. It works for 10 minutes.")},function(e){say(e.message)})};
$("b").onsubmit=function(ev){ev.preventDefault();say("Checking…");post("/standby/enter",{email:$("e").value,code:$("c").value}).then(function(){
/* the app opens only on a device that is signed in; a sign-in from the main server is left alone, so it works again afterwards */
try{if(!localStorage.getItem("osap-auth"))localStorage.setItem("osap-auth",JSON.stringify({access_token:"standby",refresh_token:"standby",until:Date.now()+432e5}))}catch(e){}
location.reload()},function(e){say(e.message)})};
$("s").onclick=function(){document.cookie="osap_standby_skip=1; path=/; max-age=43200; secure; samesite=lax";location.reload()};
</script></html>`;
