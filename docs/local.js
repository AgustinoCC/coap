// Reemplaza en el navegador lo que la página de Claude recibe de claude.ai:
// guardado, fotos, descargas y la IA (con la clave del usuario).
"use strict";
(()=>{
/* ---------- guardado en el celular (IndexedDB) ---------- */
const abrir=new Promise((ok,mal)=>{
  const r=indexedDB.open("mi-cocina",1);
  r.onupgradeneeded=()=>{r.result.createObjectStore("docs");r.result.createObjectStore("fotos")};
  r.onsuccess=()=>ok(r.result);r.onerror=()=>mal(r.error);
});
async function tx(almacen,modo,op){
  const bd=await abrir;
  return new Promise((ok,mal)=>{
    const t=bd.transaction(almacen,modo),r=op(t.objectStore(almacen));
    t.oncomplete=()=>ok(r&&r.result);t.onerror=t.onabort=()=>mal(t.error);
  });
}
const nuevoId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const urls=new Map();
window.urlFoto=id=>urls.get(id)||"";

let oyente=null;
async function emitir(){
  if(!oyente)return;
  const [claves,valores]=await Promise.all([tx("docs","readonly",s=>s.getAllKeys()),tx("docs","readonly",s=>s.getAll())]);
  oyente({docs:claves.map((id,i)=>({id,data:()=>valores[i]})),metadata:{fromCache:false}});
}
const coleccion={
  doc:id=>({
    async set(d){await tx("docs","readwrite",s=>s.put(d,id));await emitir()},
    async update(d){
      const antes=await tx("docs","readonly",s=>s.get(id));
      if(!antes)throw new Error("no existe");
      await tx("docs","readwrite",s=>s.put({...antes,...d},id));await emitir();
    },
    async delete(){await tx("docs","readwrite",s=>s.delete(id));await emitir()}
  }),
  onSnapshot(siguiente,error){
    oyente=siguiente;
    (async()=>{
      const [ids,blobs]=await Promise.all([tx("fotos","readonly",s=>s.getAllKeys()),tx("fotos","readonly",s=>s.getAll())]);
      ids.forEach((id,i)=>urls.set(id,URL.createObjectURL(blobs[i])));
      await emitir();
    })().catch(error);
  }
};
const fotos={
  async upload(blob){const id=nuevoId();await tx("fotos","readwrite",s=>s.put(blob,id));urls.set(id,URL.createObjectURL(blob));return {id}},
  async delete(id){await tx("fotos","readwrite",s=>s.delete(id));URL.revokeObjectURL(urls.get(id));urls.delete(id)}
};
const descargas={async save({filename,data}){
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([data]));a.download=filename;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}};

/* ---------- IA ---------- */
const PROVEEDORES={
  gemini:{nombre:"Gemini",donde:"aistudio.google.com/apikey",
    cabeceras:k=>({"x-goog-api-key":k}),
    modelos:"https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",
    lista:d=>d.models.filter(m=>(m.supportedGenerationMethods||[]).includes("generateContent")).map(m=>m.name.replace("models/","")),
    // el "flash" de versión más alta que no sea de imagen, voz ni en vivo
    elegir:l=>l.filter(m=>/^gemini-[\d.]+-flash$/.test(m)).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))[0]||l.find(m=>/flash/.test(m))||l[0],
    async pedir(k,modelo,texto,imgs,signal){
      const d=await llamar("https://generativelanguage.googleapis.com/v1beta/models/"+encodeURIComponent(modelo)+":generateContent",this.cabeceras(k),
        {contents:[{role:"user",parts:[{text:texto},...imgs.map(i=>({inlineData:{mimeType:i.tipo,data:i.datos}}))]}],generationConfig:{responseMimeType:"application/json"}},signal);
      return (d.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||"").join("");
    }},
  openai:{nombre:"ChatGPT (OpenAI)",donde:"platform.openai.com/api-keys",
    cabeceras:k=>({Authorization:"Bearer "+k}),
    modelos:"https://api.openai.com/v1/models",
    lista:d=>d.data.map(m=>m.id).filter(m=>/^(gpt|o\d)/.test(m)&&!/audio|realtime|tts|transcribe|image|search|embed|instruct|codex/.test(m)).sort(),
    elegir:l=>{const v=a=>[...a].sort((x,y)=>y.localeCompare(x,undefined,{numeric:true}))[0];
      return v(l.filter(m=>/^gpt-[\d.]+-(terra|mini)$/.test(m)))||v(l.filter(m=>/^gpt-[\d.]+$/.test(m)))||l[0]},
    async pedir(k,modelo,texto,imgs,signal){
      const d=await llamar("https://api.openai.com/v1/chat/completions",this.cabeceras(k),
        {model:modelo,response_format:{type:"json_object"},messages:[{role:"user",content:[{type:"text",text:texto},...imgs.map(i=>({type:"image_url",image_url:{url:"data:"+i.tipo+";base64,"+i.datos}}))]}]},signal);
      return d.choices?.[0]?.message?.content||"";
    }},
  anthropic:{nombre:"Claude (Anthropic)",donde:"platform.claude.com",
    cabeceras:k=>({"x-api-key":k,"anthropic-version":"2026-10-21","anthropic-dangerous-direct-browser-access":"true"}),
    modelos:"https://api.anthropic.com/v1/models?limit=100",
    lista:d=>d.data.map(m=>m.id),
    elegir:l=>l.includes("claude-opus-5-6")?"claude-opus-5-6":l[0],
    async pedir(k,modelo,texto,imgs,signal){
      const respaldo=/^claude-(opus-5|sonnet-5-[56]|fable-5-[12])/.test(modelo);
      const d=await llamar("https://api.anthropic.com/v1/messages",{...this.cabeceras(k),...(respaldo?{"anthropic-beta":"server-side-fallback-2026-07-01"}:{})},
        {model:modelo,max_tokens:16000,...(respaldo?{fallbacks:"default"}:{}),
          messages:[{role:"user",content:[...imgs.map(i=>({type:"image",source:{type:"base64",media_type:i.tipo,data:i.datos}})),{type:"text",text:texto}]}]},signal);
      if(d.stop_reason==="refusal")throw {code:"refused",mensaje:"La IA no quiso responder esa petición."};
      return (d.content||[]).filter(b=>b.type==="text").map(b=>b.text).join("");
    }}
};
const falla=(code,mensaje)=>({code,mensaje});
async function llamar(url,cabeceras,cuerpo,signal){
  let r;
  try{r=await fetch(url,{method:cuerpo?"POST":"GET",headers:{...cabeceras,...(cuerpo?{"Content-Type":"application/json"}:{})},body:cuerpo?JSON.stringify(cuerpo):undefined,signal});}
  catch(e){throw e.name==="AbortError"?{code:"cancelled"}:falla("red","No hay conexión con la IA. Revisa tu internet.")}
  const d=await r.json().catch(()=>null);
  if(r.ok&&d)return d;
  const detalle=String(d?.error?.message||"").slice(0,200);
  if(r.status===401||r.status===403)throw falla("clave","La clave no es válida o no tiene permiso. Revísala en ⚙ Ajustes.");
  if(r.status===429)throw falla("rate_limited","Llegaste al límite de uso de esa IA. Espera un rato o cambia de IA en ⚙ Ajustes.");
  if(r.status===404)throw falla("modelo","Ese modelo no está disponible. Elige otro en ⚙ Ajustes.");
  throw falla("error","La IA respondió con un error ("+r.status+"). "+detalle);
}
const leer=()=>{try{return {proveedor:"gemini",claves:{},modelos:{},...JSON.parse(localStorage.getItem("mi-cocina-ia"))}}catch(_){return {proveedor:"gemini",claves:{},modelos:{}}}};
const guardar=c=>localStorage.setItem("mi-cocina-ia",JSON.stringify(c));
window.nombreIA=()=>PROVEEDORES[leer().proveedor].nombre;

async function aBase64(blob){
  const img=await createImageBitmap(blob),k=Math.min(1,1280/Math.max(img.width,img.height));
  const c=document.createElement("canvas");c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
  c.getContext("2d").drawImage(img,0,0,c.width,c.height);
  return {tipo:"image/jpeg",datos:c.toDataURL("image/jpeg",0.85).split(",")[1]};
}
function sample(){return Promise.reject(falla("no_usado",""))}
sample.limits=async()=>({images:{maxCount:4}});
sample.json=async(texto,{images,signal}={})=>{
  const c=leer(),p=PROVEEDORES[c.proveedor],clave=c.claves[c.proveedor],modelo=c.modelos[c.proveedor];
  if(!clave||!modelo){ajustes();throw falla("sin_clave","Primero configura la clave de tu IA en ⚙ Ajustes.")}
  const imgs=[];
  try{for(const f of images?[].concat(images):[])imgs.push(await aBase64(f));}
  catch(_){throw {code:"image_rejected"}}
  const t=await p.pedir(clave,modelo,texto,imgs,signal);
  try{return JSON.parse(t.slice(t.indexOf("{"),t.lastIndexOf("}")+1));}
  catch(_){throw falla("json","La IA no respondió en el formato esperado. Inténtalo de nuevo.")}
};

/* ---------- pantalla de ajustes ---------- */
let dialogo=null;
function el(tag,props,...hijos){const e=Object.assign(document.createElement(tag),props);e.append(...hijos);return e}
function ajustes(){
  if(dialogo?.open)return;
  dialogo?.remove();
  const c=leer();
  const prov=el("select",{id:"aj-ia"},...Object.entries(PROVEEDORES).map(([v,p])=>el("option",{value:v,textContent:p.nombre})));
  const clave=el("input",{id:"aj-clave",type:"password",autocomplete:"off"});
  const modelo=el("select",{id:"aj-modelo"}),ayuda=el("p",{className:"mut"}),estado=el("p",{className:"note",hidden:true,role:"status"});
  const decir=t=>{estado.hidden=!t;estado.textContent=t};
  const opciones=(l,sel)=>modelo.replaceChildren(...l.map(m=>el("option",{value:m,textContent:m,selected:m===sel})));
  const mostrar=()=>{
    const v=prov.value;clave.value=c.claves[v]||"";opciones(c.modelos[v]?[c.modelos[v]]:[],c.modelos[v]);
    ayuda.textContent="La clave se crea en "+PROVEEDORES[v].donde+". Queda guardada solo en este celular.";decir("");
  };
  prov.value=c.proveedor;prov.onchange=mostrar;
  // Pide la lista de modelos con la clave: sirve de prueba y evita nombres desactualizados
  const conectar=el("button",{type:"button",textContent:"Probar clave",onclick:async()=>{
    const v=prov.value,p=PROVEEDORES[v],k=clave.value.trim();
    if(!k){decir("Pega tu clave primero.");return}
    decir("Probando…");
    try{
      const l=p.lista(await llamar(p.modelos,p.cabeceras(k)));
      const sel=l.includes(modelo.value)?modelo.value:p.elegir(l);
      opciones(l,sel);decir("La clave funciona. Modelo elegido: "+sel+".");
    }catch(e){decir(e.mensaje||"No se pudo probar la clave.")}
  }});
  const ok=el("button",{type:"button",className:"pri",textContent:"Guardar",onclick:()=>{
    const v=prov.value,k=clave.value.trim();
    if(k&&!modelo.value){decir("Toca «Probar clave» para elegir un modelo.");return}
    c.proveedor=v;c.claves[v]=k;c.modelos[v]=modelo.value;guardar(c);dialogo.close();
  }});
  const borrar=el("button",{type:"button",textContent:"Borrar clave",onclick:()=>{
    delete c.claves[prov.value];delete c.modelos[prov.value];guardar(c);mostrar();decir("Clave borrada.");
  }});
  dialogo=el("dialog",{className:"ajustes"},el("h2",{textContent:"Ajustes de IA"}),
    el("label",{htmlFor:"aj-ia",textContent:"IA que responde"}),prov,
    el("label",{htmlFor:"aj-clave",textContent:"Clave de API"}),clave,ayuda,
    el("label",{htmlFor:"aj-modelo",textContent:"Modelo"}),modelo,estado,
    el("div",{className:"row"},conectar,ok,borrar,el("button",{type:"button",textContent:"Cerrar",onclick:()=>dialogo.close()})));
  document.body.append(dialogo);mostrar();dialogo.showModal();
}
addEventListener("DOMContentLoaded",()=>{
  document.head.append(el("style",{textContent:".engrane{position:fixed;top:calc(8px + env(safe-area-inset-top));right:8px;z-index:5}dialog.ajustes{width:min(92vw,480px);border:1px solid var(--line);border-radius:14px;background:var(--bg);color:var(--ink)}dialog.ajustes .row{margin-top:12px}"}));
  document.body.append(el("button",{className:"engrane",textContent:"⚙ Ajustes",onclick:ajustes}));
  navigator.storage?.persist?.();
  if("serviceWorker" in navigator&&location.protocol.startsWith("http"))navigator.serviceWorker.register("sw.js");
});

const capacidades={db:{collection:()=>coleccion},user:{id:async()=>"local"},assets:fotos,downloads:descargas,sample};
window.claude={use:async n=>{
  if(n==="db")try{await abrir}catch(_){return null}
  return capacidades[n]||null;
}};
})();
