
/* EAGLENEST_OFFICES_PHASE1_2 — private staff-only visit details editor */
window.EAGLENEST_EDIT_OFFICE_VISIT=async function(v,office,save){
  const dialog=document.createElement('dialog');dialog.style.cssText='max-width:95vw;width:440px;padding:20px;border-radius:12px';
  const form=document.createElement('form');const h=document.createElement('h3');h.textContent='Visit details — '+(v.name||v.osis);form.append(h);
  const label=document.createElement('label');label.textContent='Visit reason (optional) ';const select=document.createElement('select');select.append(new Option('Quick check-in',''),...[...new Set([...(office.reasons||[]),v.reason].filter(Boolean))].map(x=>new Option(x,x)));select.value=v.reason||'';label.append(select);form.append(label);
  const noteLabel=document.createElement('label');noteLabel.style.display='block';noteLabel.textContent='Private office note (optional)';const note=document.createElement('textarea');note.rows=5;note.maxLength=2000;note.style.width='100%';note.value=v.office_note||'';noteLabel.append(note);form.append(noteLabel);
  const status=document.createElement('p');status.setAttribute('role','status');const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.onclick=()=>dialog.close();const submit=document.createElement('button');submit.type='submit';submit.textContent='Save details';form.append(status,cancel,submit);dialog.append(form);document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;cancel.disabled=true;try{await save({office_id:office.id,date:v.date,visit_id:v.id,revision:v.annotation_revision||0,reason:select.value,note:note.value});dialog.close();}catch(err){status.textContent=err.message||String(err);}finally{submit.disabled=false;cancel.disabled=false;}};
  dialog.addEventListener('cancel',e=>{if(submit.disabled)e.preventDefault();});dialog.showModal();
};
