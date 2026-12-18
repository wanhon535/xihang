import '../styles/quick-info.css';
const api='/api/knowledge-quick', root=document.getElementById('quick');
let generation=0;
function el(tag,text,cls){
  const e=document.createElement(tag); e.textContent=text??''; if(cls)e.className=cls;return e;
}
function action(text,fn){
  const b=el('button',text);b.type='button';b.onclick=async()=>{
    b.disabled=true;try{await fn(b)}catch(e){alert(e.message)}finally{b.disabled=false}
  };return b;
}
function copy(text,label='复制'){
  return action(label,async b=>{await navigator.clipboard.writeText(text);b.textContent='已复制';setTimeout(()=>b.textContent=label,1300)});
}
async function save(i,data){
  const image=data instanceof File;
  const r=await fetch(`${api}/${i.id}`,{method:'PUT',headers:{'X-Quick-Edit':'1','If-Match':String(i.rev),'Content-Type':image?'application/octet-stream':'application/json'},body:image?data:JSON.stringify(data)});
  if(!r.ok)throw Error(r.status===409?'资料已更新，请刷新后再试。':r.status===400||r.status===413?'请检查内容，图片需为 5 MB 内的静态 PNG、JPEG 或 WebP。':'保存失败，请刷新并检查权限。');
  await loadQuick();
}
function settings(i,people){
  const d=el('dialog',null,'qdialog'),list=el('div',null,'qpeople');
  const all=el('input'),labelAll=el('label');all.type='checkbox';all.checked=i.readers.includes('all');
  labelAll.append(all,document.createTextNode('所有登录成员（含以后新增的成员）'));
  all.onchange=()=>{list.hidden=all.checked};all.onchange();
  d.append(el('h3',`${i.category} / ${i.label}`),labelAll,el('p','取消全员可见后，可指定成员。管理员和资料创建人始终可见。'),list);
  for(const p of people){
    const label=el('label'),box=el('input');box.type='checkbox';box.checked=i.readers.includes(Number(p.id));box.value=p.id;
    label.append(box,document.createTextNode(`${p.nick||'成员'} (${p.username})`));list.append(label);
  }
  const foot=el('div',null,'qfoot');foot.append(action('取消',()=>d.close()),action('保存权限',async()=>{
    await save(i,all.checked?{allMembers:true}:{readers:[...list.querySelectorAll(':checked')].map(x=>Number(x.value))});d.close();
  }));d.append(foot);root.append(d);d.onclose=()=>d.remove();d.showModal();
}
function upload(i){
  const input=el('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';
  input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    if(file.size>5242880)return alert('图片不能超过 5 MB');
    if(i.mime&&!confirm('替换这张图片？原有查看权限将保留。'))return;
    try{await save(i,file)}catch(e){alert(e.message)}
  };input.click();
}
let videoBusy=false;
function reference(i){
  const panel=el('div',null,'qskill'),bar=el('div',null,'qhead'),tools=el('div',null,'qbuttons');
  const url=`${api}/${i.id}/video?v=${i.rev}`;
  bar.append(el('strong','参考视频'),tools);panel.append(bar);
  if(i.hasVideo){
    const video=el('video');video.controls=true;video.playsInline=true;video.preload='metadata';video.src=url;video.setAttribute('aria-label','Cocolura 参考视频');panel.append(video);
    tools.append(action('下载视频',()=>{const a=el('a');a.href=url+'&download=1';a.download='Cocolura-reference.mp4';a.click()}));
  }
  if(i.canEdit){
    const pick=el('input');pick.type='file';pick.accept='.mp4,video/mp4';pick.hidden=true;
    const hint=el('div','MP4（H.264），最大 100 MB。与提示词共用可见范围。','qlabel');
    const btn=action(i.hasVideo?'替换视频':'上传参考视频',()=>pick.click());tools.append(btn);panel.append(pick,hint);
    pick.onchange=async()=>{
      const file=pick.files[0];pick.value='';if(!file||videoBusy)return;
      if(!/\.mp4$/i.test(file.name)||file.size>100*1024*1024||!file.size)return alert('请选择 100 MB 以内的 MP4 视频');
      if(!confirm(`${i.hasVideo?'替换原视频':'上传参考视频'}？${i.readers.includes('all')?'所有登录成员均可观看和下载。':'仅提示词可见成员可观看和下载。'}`))return;
      videoBusy=true;btn.disabled=true;btn.textContent='上传中…';
      try{
        const r=await fetch(`${api}/${i.id}/video`,{method:'PUT',headers:{'X-Quick-Edit':'1','If-Match':String(i.rev),'Content-Type':'application/octet-stream'},body:file});
        if(!r.ok)throw Error(r.status===409?'资料已更新，请刷新后重试。':r.status===415?'请使用 H.264 编码的 MP4 视频。':r.status===413?'文件大小不符合要求。':'上传失败，请检查权限和网络。');
        await loadQuick();
      }catch(e){alert(e.message)}finally{videoBusy=false;btn.disabled=false;btn.textContent=i.hasVideo?'替换视频':'上传参考视频'}
    };
  }
  return panel;
}
let fwSiteId=null;
async function loadFileWorkshopSite(){
  if(fwSiteId)return;
  try{
    const r=await fetch('/api/nav/groups',{cache:'no-store'});if(!r.ok)return;
    const data=await r.json();
    const sites=(data.groups||[]).flatMap(g=>g.sites||[]);
    const hit=sites.find(s=>/upload\.xigouoa\.xyz/i.test(String(s.url||'')))||sites.find(s=>/文件工坊/.test(String(s.name||'')));
    if(hit&&Number(hit.id))fwSiteId=Number(hit.id);
  }catch{}
}
function draw({items,people}){
  root.replaceChildren();root.hidden=!items.length;if(!items.length)return;
  const header=el('div',null,'qhead'),grid=el('div',null,'qgrid');
  const tools=el('div',null,'qbuttons');
  header.append(el('h2','常用资料'),tools);root.append(header,grid);
  tools.append(action('文件工坊',()=>{if(!fwSiteId)return alert('文件工坊入口还在加载，请稍后再点一次。');window.open(`/api/sso/authorize?siteId=${fwSiteId}`,'_blank','noopener,noreferrer')}));
  const info=items.filter(i=>i.body!==null && ['企业资料','对公账户'].includes(i.category));
  if(info.length)tools.append(copy(info.map(i=>`${i.label}：${i.body}`).join('\n'),'复制公司资料'),action('下载公司资料',()=>{
    const link=el('a');link.href=`${api}/company.txt`;link.download='公司资料.txt';link.click();
  }));
  for(const category of new Set(items.map(i=>i.category))){
    const entries=items.filter(i=>i.category===category), skills=entries.filter(i=>i.body!==null && category==='Cocolura');
    const group=entries.filter(i=>!skills.includes(i)),images=group[0]?.body===null;
    const card=el('section',null,'qcard'),title=el('div',null,'qhead'),content=el('div',null,images?'qimages':'qtext');
    title.append(el('h3',category));card.append(title,content);grid.append(card);
    if(group.length && !images)title.append(copy(group.map(i=>`${i.label}：${i.body}`).join('\n'),'复制本组'));
    for(const i of group){
      const row=el('div',null,images?'qtile':'qr'),buttons=el('div',null,'qbuttons');
      row.append(el('span',i.label,'qlabel'));
      if(!images){
        row.append(el('span',i.body,'qvalue'));buttons.append(copy(i.body));
        if(i.canEdit || i.readers)buttons.append(action('编辑',async()=>{const body=prompt(i.label,i.body);if(body?.trim()&&body!==i.body)await save(i,{body})}));
      }else{
        if(i.mime){
          const link=el('a'),pic=el('img');link.href=`${api}/${i.id}/image?v=${i.rev}`;link.download=`${category}-${i.label}.${i.mime.split('/')[1]}`;pic.src=link.href;pic.alt=i.label;link.append(pic);row.append(link);
          buttons.append(action('下载',()=>link.click()));
        }else row.append(el('div','待上传','qempty'));
        if(i.canEdit || i.readers)buttons.append(action(i.mime?'替换':'上传',()=>upload(i)));
      }
      if(i.readers)buttons.append(action(i.readers.includes('all')?'权限 · 全员':i.readers.length?`权限 (${i.readers.length})`:'权限 · 仅管理方',()=>settings(i,people)));
      row.append(buttons);content.append(row);
    }
    for(const i of skills){
      const box=el('div',null,'qskill'),bar=el('div',null,'qhead'),buttons=el('div',null,'qbuttons');
      const details=el('details');details.append(el('summary','查看完整提示词'),el('div',i.body,'qprompt'));
      buttons.append(copy(i.body,'复制提示词'));
      if(i.canEdit)buttons.append(action('编辑',()=>{
        const d=el('dialog'),field=el('textarea'),foot=el('div',null,'qfoot');
        field.value=i.body;field.maxLength=600;field.rows=12;field.setAttribute('aria-label',i.label);
        foot.append(action('取消',()=>d.close()),action('保存',async()=>{
          if(!field.value.trim())throw Error('请输入提示词');
          if(field.value!==i.body)await save(i,{body:field.value});d.close();
        }));d.append(el('h3',i.label),field,el('p','最多 600 字'),foot);root.append(d);d.onclose=()=>d.remove();d.showModal();
      }));
      if(i.readers)buttons.append(action(i.readers.includes('all')?'权限 · 全员':'权限 · 受限',()=>settings(i,people)));
      bar.append(el('strong',i.label),buttons);box.append(bar,details);card.append(box);
      if(i.hasVideo||i.canEdit)card.append(reference(i));
    }
  }
}
export async function loadQuick(){
  const seq=++generation;
  try{await loadFileWorkshopSite();const r=await fetch(api,{cache:'no-store'});if(!r.ok)throw Error();const data=await r.json();if(seq===generation)draw(data)}
  catch{if(seq===generation){root.hidden=false;root.textContent='常用资料加载失败，请刷新重试。'}}
}
window.addEventListener('pagehide',()=>{generation++;root.replaceChildren();root.hidden=true});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.addEventListener('focus',()=>{if(!videoBusy&&!root.querySelector('dialog,video')&&!root.hidden)void loadQuick()});
