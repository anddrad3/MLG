/* Shared photo editor. Account transport encrypts profile updates before synchronization. */
(() => {
  const statuses={online:['Online','#36c990'],away:['Ausente','#f3b64e'],busy:['Ocupado','#ee6678'],offline:['Offline','#8892a4']};
  function dialog(html,cls=''){const d=document.createElement('dialog');d.className='mlg-dialog '+cls;d.innerHTML=html;d.addEventListener('close',()=>d.remove(),{once:true});document.body.append(d);d.showModal();return d;}
  const close=d=>{d.close();d.remove();};
  async function editPhoto(file){
    if(!file||!/^image\/(png|jpeg|webp|gif)$/.test(file.type)||file.size>8e6)throw Error('Escolha PNG, JPG ou WebP de até 8 MB.');
    const bitmap=await createImageBitmap(file);
    return new Promise(resolve=>{
      const d=dialog('<div class="mlg-account-form"><h2>Ajustar foto</h2><p>Arraste a imagem para enquadrar seu rosto.</p><canvas class="mlg-crop" width="320" height="320" aria-label="Prévia do recorte"></canvas><label>Zoom<input data-zoom type="range" min="1" max="4" step="0.01" value="1"></label><label>Posição horizontal<input data-x type="range" min="-1" max="1" step="0.01" value="0"></label><label>Posição vertical<input data-y type="range" min="-1" max="1" step="0.01" value="0"></label><div class="mlg-form-actions"><button data-reset>Centralizar</button><button data-cancel>Cancelar</button><button class="mlg-primary" data-save>Usar foto</button></div></div>','mlg-photo-editor');
      const c=d.querySelector('canvas'),ctx=c.getContext('2d'),zoom=d.querySelector('[data-zoom]'),x=d.querySelector('[data-x]'),y=d.querySelector('[data-y]');let drag;const crop={x:16,y:16,size:288};
      d.querySelector('p').textContent='Arraste a foto, use a roda do mouse para ampliar e ajuste os cantos do quadro.';
      const cropControl=document.createElement('label');cropControl.textContent='Tamanho do recorte';const cropSize=document.createElement('input');cropSize.type='range';cropSize.min='80';cropSize.max='320';cropSize.value='288';cropSize.setAttribute('aria-label','Tamanho do recorte');cropControl.append(cropSize);zoom.closest('label').after(cropControl);
      function draw(overlay=true){const scale=Math.max(320/bitmap.width,320/bitmap.height)*Number(zoom.value),w=bitmap.width*scale,h=bitmap.height*scale;ctx.clearRect(0,0,320,320);ctx.drawImage(bitmap,(320-w)/2+Number(x.value)*(w-320)/2,(320-h)/2+Number(y.value)*(h-320)/2,w,h);if(overlay){ctx.fillStyle='#0008';ctx.beginPath();ctx.rect(0,0,320,320);ctx.rect(crop.x,crop.y,crop.size,crop.size);ctx.fill('evenodd');ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.strokeRect(crop.x,crop.y,crop.size,crop.size);ctx.fillStyle='#fff';for(const dx of [0,crop.size])for(const dy of [0,crop.size])ctx.fillRect(crop.x+dx-5,crop.y+dy-5,10,10);}}
      cropSize.oninput=()=>{crop.size=Number(cropSize.value);crop.x=crop.y=(320-crop.size)/2;draw();};
      c.addEventListener('wheel',e=>{e.preventDefault();zoom.value=String(Math.max(1,Math.min(4,Number(zoom.value)*Math.exp(-e.deltaY*.0015))));draw();},{passive:false});
      [zoom,x,y].forEach(el=>el.oninput=draw);
      c.onpointerdown=e=>{const r=c.getBoundingClientRect(),px=(e.clientX-r.left)*320/r.width,py=(e.clientY-r.top)*320/r.height;let corner=null;for(const dx of [0,1])for(const dy of [0,1])if(Math.hypot(px-crop.x-dx*crop.size,py-crop.y-dy*crop.size)<20)corner={dx,dy};drag={x:e.clientX,y:e.clientY,ox:Number(x.value),oy:Number(y.value),corner,crop:{...crop}};c.setPointerCapture(e.pointerId);};
      c.onpointermove=e=>{if(!drag)return;const scale=Math.max(320/bitmap.width,320/bitmap.height)*Number(zoom.value),ratio=320/c.getBoundingClientRect().width;if(drag.corner){const {dx,dy}=drag.corner,old=drag.crop,ax=old.x+(1-dx)*old.size,ay=old.y+(1-dy)*old.size;const delta=((e.clientX-drag.x)*(dx?1:-1)+(e.clientY-drag.y)*(dy?1:-1))*ratio/2;crop.size=Math.max(80,Math.min(old.size+delta,dx?320-ax:ax,dy?320-ay:ay));crop.x=dx?ax:ax-crop.size;crop.y=dy?ay:ay-crop.size;cropSize.value=crop.size;}else{x.value=Math.max(-1,Math.min(1,drag.ox+2*(e.clientX-drag.x)*ratio/Math.max(1,bitmap.width*scale-320)));y.value=Math.max(-1,Math.min(1,drag.oy+2*(e.clientY-drag.y)*ratio/Math.max(1,bitmap.height*scale-320)));}draw();};c.onpointerup=c.onpointercancel=()=>drag=null;
      const finish=v=>{bitmap.close();close(d);resolve(v);};d.oncancel=e=>{e.preventDefault();finish(null);};d.querySelector('[data-cancel]').onclick=()=>finish(null);d.querySelector('[data-reset]').onclick=()=>{zoom.value=1;x.value=y.value=0;crop.x=crop.y=16;crop.size=288;cropSize.value=288;draw();};d.querySelector('[data-save]').onclick=()=>{draw(false);const output=document.createElement('canvas');output.width=output.height=320;output.getContext('2d').drawImage(c,crop.x,crop.y,crop.size,crop.size,0,0,320,320);finish(output.toDataURL('image/webp',.9));};draw();
    });
  }
  function photoPicker(container,initial=''){
    container.innerHTML='<button type="button" class="mlg-photo-drop"><img alt="Prévia da foto"><span>Arraste sua foto aqui<br><small>ou clique para escolher e ajustar</small></span></button><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden><button type="button" class="mlg-photo-remove">Remover foto</button><p role="status"></p>';
    let photo=initial;const drop=container.querySelector('.mlg-photo-drop'),input=container.querySelector('input'),img=container.querySelector('img'),status=container.querySelector('[role=status]');
    const render=()=>{img.src=photo||'/assets/logo.png?v=2';container.querySelector('.mlg-photo-remove').hidden=!photo;};
    const choose=async file=>{try{status.textContent='';const next=await editPhoto(file);if(next)photo=next;render();}catch(e){status.textContent=e.message;}input.value='';};
    drop.onclick=()=>input.click();input.onchange=()=>choose(input.files[0]);drop.ondragover=e=>{e.preventDefault();drop.classList.add('is-over');};drop.ondragleave=()=>drop.classList.remove('is-over');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('is-over');choose(e.dataTransfer.files[0]);};container.querySelector('.mlg-photo-remove').onclick=()=>{photo='';render();};render();return ()=>photo;
  }
  function normalizeEmoji(value){
    const first=[...new Intl.Segmenter('pt',{granularity:'grapheme'}).segment(String(value||'').trim())][0]?.segment||'';
    return /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(first)?first.slice(0,32):'';
  }
  let emojiLoad;
  function loadEmojis(){
    if(window.MLGEmojis)return Promise.resolve(window.MLGEmojis);
    if(!emojiLoad)emojiLoad=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='/assets/js/emojis.js';
      script.onload=()=>window.MLGEmojis?resolve(window.MLGEmojis):reject(Error());
      script.onerror=reject;
      document.head.append(script);
    }).catch(error=>{emojiLoad=null;throw error;});
    return emojiLoad;
  }
  async function emojiPicker(onChoose,anchor){
    const existing=document.querySelector('.mlg-emoji-popover');if(existing){existing.remove();return;}
    const d=document.createElement('section');d.className='mlg-emoji-popover';d.setAttribute('aria-label','Escolher emoji');
    d.innerHTML='<div class="mlg-account-form"><header><h2>Seu emoji</h2><button type="button" data-close aria-label="Fechar emojis">×</button></header><input aria-label="Buscar emoji" placeholder="Buscar pelo nome (em inglês)…"><select aria-label="Categoria"><option>Todos</option></select><div class="mlg-emoji-grid"></div></div>';
    (anchor?.closest('.mlg-status-fields')||document.querySelector('.mlg-settings form')||document.body).append(d);
    const close=()=>{d.remove();anchor?.focus({preventScroll:true});};
    d.querySelector('[data-close]').onclick=close;
    d.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}});
    const select=d.querySelector('select'),input=d.querySelector('input'),grid=d.querySelector('.mlg-emoji-grid');
    let catalog=window.MLGEmojis||[],matches=[],count=0;
    function more(){
      const fragment=document.createDocumentFragment(),end=Math.min(count+70,matches.length);
      while(count<end){
        const [emoji,label]=matches[count++];
        const b=document.createElement('button');b.type='button';b.textContent=emoji;b.title=label;b.setAttribute('aria-label',label);fragment.append(b);
      }
      grid.append(fragment);
    }
    function render(){
      const q=input.value.toLowerCase().trim();
      matches=catalog.filter(([e,label,group])=>(select.value==='Todos'||group===select.value)&&(!q||label.includes(q)||e===q));
      count=0;grid.replaceChildren();grid.scrollTop=0;more();
      if(!matches.length){const empty=document.createElement('small');empty.style.gridColumn='1 / -1';empty.textContent='Nenhum emoji encontrado.';grid.append(empty);}
    }
    grid.onclick=e=>{const b=e.target.closest('button');if(b){onChoose(b.textContent);close();}};
    grid.onscroll=()=>{if(count<matches.length && grid.scrollHeight-grid.scrollTop-grid.clientHeight<128)more();};
    grid.onfocusin=e=>{if(e.target===grid.lastElementChild && count<matches.length)more();};
    input.oninput=select.onchange=render;
    if(!catalog.length){
      catalog=Array.from('😀😃😄😁😆😅😂🤣😊😇🙂🙃😉😌😍🥰😘😎🤓🤩🥳😴🤔🤗🥹👍🔥💙',e=>[e,e,'']);
      render();
      try {catalog=await loadEmojis();}catch{if(d.isConnected)input.placeholder='Catálogo indisponível. Reabra para tentar.';return;}
    }
    if(!d.isConnected)return;
    for(const group of new Set(catalog.map(e=>e[2]))){const o=document.createElement('option');o.textContent=group;select.append(o);}
    render();
  }
  function backup(){if(MLGAccount.profile?.cloud)return MLGCloud.backupDialog();const data=MLGAccount.exportProfile();delete data.storage["mlg.aiKeys"];const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='mlg-backup-perfil.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function openSettings(){
    if(document.querySelector('.mlg-settings'))return;
    loadEmojis().catch(()=>{});
    const p=MLGAccount.profile;
    const d=dialog('<form class="mlg-account-form"><div class="mlg-form-actions"><h2 class="mlg-grow">Meu perfil</h2><button type="button" data-close aria-label="Fechar perfil">×</button></div><div data-photo></div><label>Nome de usuário<input name="username" minlength="2" maxlength="60" required></label><div class="mlg-status-fields"><label>Seu emoji<input name="emoji" type="hidden"><button type="button" data-emoji-open aria-label="Alterar emoji do perfil">＋</button></label><label>Mensagem de status<input name="message" maxlength="120" placeholder="Como está seu dia?"></label></div><button type="button" data-emoji="">Remover emoji</button><label>Sobre você<textarea name="bio" maxlength="240" rows="2"></textarea></label><div class="mlg-two"><label>Meu status<select name="presence"><option value="online">Online</option><option value="away">Ausente</option><option value="busy">Ocupado</option><option value="offline">Offline</option></select></label><label>Bloquear após<select name="idle"><option value="1">1 minuto</option><option value="5">5 minutos</option><option value="15">15 minutos</option><option value="30">30 minutos</option><option value="60">1 hora</option></select></label></div><button type="button" data-quick>Acesso rápido · PIN e desenho</button><details><summary>Trocar senha</summary><p class="mlg-password-warning">Não há recuperação por e-mail. Guarde a nova senha: esquecê-la exige excluir o perfil e os dados deste navegador para recomeçar.</p><button type="button" data-forgot>Esqueci minha senha atual</button><label>Senha atual<input name="currentPassword" type="password" autocomplete="current-password"></label><label>Nova senha<input name="newPassword" type="password" minlength="8" maxlength="128" autocomplete="new-password"></label><label>Confirmar nova senha<input name="confirmPassword" type="password" autocomplete="new-password"></label></details><p data-error role="status"></p><button class="mlg-primary" type="submit">Salvar perfil</button><div class="mlg-two"><button type="button" data-backup>Baixar backup</button><button type="button" data-lock>Sair / bloquear</button></div><details class="mlg-danger"><summary>Excluir este perfil</summary><p>Remove somente este perfil, suas finanças e notas. Os demais perfis serão preservados. Baixe um backup antes.</p><label>Digite APAGAR para confirmar<input name="eraseConfirm" autocomplete="off"></label><button type="button" data-erase>Apagar meus dados locais</button></details></form>','mlg-settings');
    const form=d.querySelector('form'),f=form.elements,photo=photoPicker(d.querySelector('[data-photo]'),p.photo);f.username.value=p.name;f.bio.value=p.bio||(window.MLGStorage||localStorage).getItem('userBio')||'';f.emoji.value=p.emoji||'';f.message.value=p.message||'';const emojiButton=d.querySelector('[data-emoji-open]');const setEmoji=value=>{f.emoji.value=value;emojiButton.textContent=value||'＋';};setEmoji(p.emoji||'');emojiButton.onclick=()=>emojiPicker(setEmoji,emojiButton);d.querySelectorAll('[data-emoji]').forEach(b=>b.onclick=()=>setEmoji(b.dataset.emoji));f.presence.value=p.presence||'online';f.idle.value=String(p.idleMinutes||15);
    window.MLGCloud?.eyes(d);if(p.cloud){d.querySelector('.mlg-password-warning').textContent='Seus dados acompanham sua conta. Confirme seu e-mail para poder redefinir a senha.';const row=document.createElement('div');row.className='mlg-two';const mfa=document.createElement('button');mfa.type='button';mfa.textContent='Authenticator';mfa.onclick=()=>MLGCloud.mfaSetup();const logout=document.createElement('button');logout.type='button';logout.textContent='Sair da conta';logout.onclick=()=>MLGCloud.logout().catch(e=>d.querySelector('[data-error]').textContent=e.message);const sync=document.createElement('button');sync.type='button';sync.textContent='Sincronização e backup';sync.onclick=()=>MLGCloud.resolveConflict();const recovery=document.createElement('button');recovery.type='button';recovery.textContent='Recuperação por e-mail';recovery.onclick=()=>MLGCloud.recoverySettings();row.append(mfa,logout,sync,recovery);d.querySelector('[data-quick]').after(row);const label=document.createElement('label');label.textContent='Código Authenticator para trocar senha, se ativado';const input=document.createElement('input');input.name='mfaCode';input.inputMode='numeric';input.maxLength=6;label.append(input);f.confirmPassword.closest('label').after(label);d.querySelector('[data-erase]').textContent='Excluir conta e dados do servidor';}
    d.querySelector('[data-quick]').onclick=()=>MLGAccount.configureQuickAccess();d.querySelector('[data-forgot]').onclick=()=>forgotPassword(p.id);d.querySelector('[data-close]').onclick=()=>close(d);const backupButton=d.querySelector('[data-backup]');backupButton.onclick=backup;if(p.cloud){backupButton.textContent="Baixar backup cifrado";const restore=document.createElement("button");restore.type="button";restore.textContent="Restaurar backup";restore.onclick=()=>MLGCloud.backupDialog(true);backupButton.after(restore);d.querySelector('.mlg-danger summary').textContent='Excluir conta';d.querySelector('.mlg-danger p').textContent='Apaga os dados do servidor em todos os dispositivos. Para restaurá-los depois em uma nova conta, baixe um backup cifrado antes de excluir.';}d.querySelector('[data-lock]').onclick=()=>{close(d);MLGAccount.lock();};
    d.querySelector('[data-erase]').onclick=()=>{if(f.eraseConfirm.value!=='APAGAR'){d.querySelector('[data-error]').textContent='Digite APAGAR para confirmar.';return;}MLGAccount.deleteProfile(p.id);};
    form.onsubmit=async e=>{e.preventDefault();const b=d.querySelector('[type=submit]');b.disabled=true;try{if(f.username.value.trim().length<2)throw Error('Digite seu nome.');if(f.newPassword.value!==f.confirmPassword.value)throw Error('As novas senhas não coincidem.');await MLGAccount.updateProfile({name:f.username.value.trim(),bio:f.bio.value.trim(),photo:photo(),presence:f.presence.value,idleMinutes:Number(f.idle.value),emoji:f.emoji.value,message:f.message.value},f.currentPassword.value,f.newPassword.value,f.mfaCode?.value);close(d);}catch(error){d.querySelector('[data-error]').textContent=error.message;}finally{b.disabled=false;}};
  }
  function forgotPassword(profileId=MLGAccount.profile?.id){
    if(window.MLGCloud?.enabled&&MLGAccount.profile?.cloud){MLGCloud.emailRecovery();return;}
    if(document.querySelector('.mlg-forgot-dialog'))return;
    const d=dialog('<form class="mlg-account-form"><h2>Esqueceu sua senha?</h2><p>Sua conta é local. Não temos sua senha nem uma cópia dos seus dados em um servidor, e não há redefinição por e-mail.</p><p>Você pode tentar novamente. Para recomeçar, exclua o perfil: isso também apaga as finanças, fotos e notas deste perfil. Outros perfis serão preservados. A exclusão não pode ser desfeita. Um backup financeiro exportado anteriormente pode ser importado depois.</p><label>Digite EXCLUIR PERFIL para confirmar<input name="confirmation" autocomplete="off"></label><p role="status"></p><div class="mlg-form-actions"><button type="button" data-back>Voltar e tentar novamente</button><button type="submit" class="mlg-clear-confirm" disabled>Excluir perfil e dados locais</button></div></form>','mlg-forgot-dialog');
    const input=d.querySelector('input'),submit=d.querySelector('[type=submit]');input.oninput=()=>submit.disabled=input.value!=='EXCLUIR PERFIL';d.querySelector('[data-back]').onclick=()=>close(d);
    d.querySelector('form').onsubmit=e=>{e.preventDefault();if(input.value!=='EXCLUIR PERFIL')return;MLGAccount.deleteProfile(profileId);};
  }
  window.MLGProfile={emojiPicker,normalizeEmoji,statuses,editPhoto,photoPicker,openSettings,backup,forgotPassword};
})();
