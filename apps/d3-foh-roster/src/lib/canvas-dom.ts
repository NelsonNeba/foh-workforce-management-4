import { identity, safeUrl, type ElementContent, type ElementSelection, type PageContent, type ElementKind } from './page-content';
export type CanvasRect={x:number;y:number;width:number;height:number};
export type CanvasLayer=ElementSelection & {parentId:string|null;rect:CanvasRect};
type State={screen:string;content:PageContent;edit:boolean;selected:string;selectedIds?:string[]};
type Options={getState:()=>State;registered:Map<string,(node:HTMLElement)=>ElementSelection>;send:(message:object)=>void};
const ROOTS='#foh-page,[role="dialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]';
const SKIP=new Set(['SCRIPT','STYLE','NOSCRIPT','OPTION','DEFS','CLIPPATH','LINEARGRADIENT','STOP']);
export const rectOf=(e:Element):CanvasRect=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
function hex(c:string){const n=c.match(/[\d.]+/g);return c.startsWith('#')?c:n&&n.length>=3?'#'+n.slice(0,3).map(v=>Math.round(Number(v)).toString(16).padStart(2,'0')).join(''):'#111827';}
function ownText(e:Element){return [...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent??'').join('');}
function kindOf(e:Element):ElementKind{const tag=e.tagName.toLowerCase();return tag==='img'?'image':/^h[1-6]$/.test(tag)?'heading':['button','a','input','select','textarea'].includes(tag)?'button':ownText(e).trim()?'text':/card/.test(e.className?.toString()??'')?'card':'section';}
function defaults(e:HTMLElement):ElementContent{
 const cs=getComputedStyle(e),r=e.getBoundingClientRect(),n=(v:string)=>parseFloat(v)||0;
 const weight=['300','400','500','600','700','800','900'].includes(cs.fontWeight)?cs.fontWeight:'400';
 return {text:['input','textarea'].includes(e.tagName.toLowerCase())?e.getAttribute('placeholder')??'':ownText(e).trim(),src:e.getAttribute('src')??'',alt:e.getAttribute('alt')??'',href:e.getAttribute('href')??'',fontSize:n(cs.fontSize),fontWeight:weight as ElementContent['fontWeight'],color:hex(cs.color),background:hex(cs.backgroundColor),width:Math.round(r.width),height:Math.round(r.height),paddingTop:n(cs.paddingTop),paddingBottom:n(cs.paddingBottom),paddingLeft:n(cs.paddingLeft),paddingRight:n(cs.paddingRight),borderRadius:n(cs.borderRadius),borderWidth:n(cs.borderTopWidth),borderColor:hex(cs.borderTopColor),opacity:n(cs.opacity),gap:n(cs.gap),letterSpacing:n(cs.letterSpacing),visible:cs.display!=='none',fill:hex(cs.fill)};
}
/** Inventory every rendered page primitive, including uninstrumented library internals and portals.
 * React-owned data is never edited: only explicit visual overrides are reapplied after renders. */
export function installCanvasDom(options:Options){
 let layers:CanvasLayer[]=[],catalog='',frame=0,disposed=false;
 const nodes=new Map<string,HTMLElement>();
 const baselines=new WeakMap<Element,Map<string,string|null>>();
 const textBaselines=new WeakMap<Node,string>();
 const generated=new WeakSet<Element>();
 const withBase=(e:Element,key:string,value:string|undefined)=>{
  let original=baselines.get(e);if(!original){original=new Map();baselines.set(e,original);}
  if(value!==undefined){if(!original.has(key))original.set(key,e.getAttribute(key));if(e.getAttribute(key)!==value)e.setAttribute(key,value);}
  else if(original.has(key)){const v=original.get(key);if(v===null)e.removeAttribute(key);else e.setAttribute(key,v!);original.delete(key);}
 };
 const apply=(e:HTMLElement,v:ElementContent)=>{
   // Plain direct text nodes only: keep nested icons, controls, event handlers and React children.
   const direct=[...e.childNodes].filter(n=>n.nodeType===3);
   direct.forEach((n,i)=>{if(v.text!==undefined){if(!textBaselines.has(n))textBaselines.set(n,n.textContent??'');const t=i===0?v.text:'';if(n.textContent!==t)n.textContent=t;}else if(textBaselines.has(n)){n.textContent=textBaselines.get(n)!;textBaselines.delete(n);}});
   if(e.tagName==='IMG'){withBase(e,'src',v.src===undefined?undefined:safeUrl(v.src,true));withBase(e,'alt',v.alt);}
   if(e.tagName==='A'){withBase(e,'href',v.href===undefined?undefined:safeUrl(v.href));withBase(e,'target',v.target);if(v.target==='_blank')withBase(e,'rel','noopener noreferrer');else withBase(e,'rel',undefined);}
   if(['INPUT','TEXTAREA'].includes(e.tagName))withBase(e,'placeholder',v.text);
 };
 const locked=(id:string)=>layers.find(l=>l.id===id)?.parents.some(p=>options.getState().content[p.blockId]?.elements[p.id]?.locked)||layers.some(l=>l.id===id&&options.getState().content[l.blockId]?.elements[id]?.locked);
 const choose=(e:Event)=>{
  const state=options.getState();if(!state.edit||!(e.target instanceof Element))return;
  // Navigation menu opener stays reachable; Browse handles normal app actions.
  if(e.target.closest('[aria-label="Open navigation menu"],[aria-label="More navigation"],[data-foh-nav-id]'))return;
  const node=e.target.closest<HTMLElement>('[data-v-id]');if(!node||!nodes.has(node.dataset.vId!))return;
  e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();
  if(e.type==='pointerdown')return; // Select exactly once, at click rather than down+click.
  const layer=layers.find(l=>l.id===node.dataset.vId);if(!layer||locked(layer.id))return;
  const {parentId,rect,...selection}=layer;
  options.send({type:'foh-canvas-select',screen:state.screen,kind:'inner',selection,rect:rectOf(node),additive:(e as MouseEvent).shiftKey||(e as MouseEvent).metaKey||(e as MouseEvent).ctrlKey});
 };
 const measure=()=>{const s=options.getState(),node=nodes.get(s.selected);options.send({type:'foh-canvas-bounds',screen:s.screen,rect:node?rectOf(node):null});};
 const focus=(event:MessageEvent)=>{
  // The provider validates source, origin and session before dispatching this local event.
 };
 const onFocus=(event:Event)=>{const id=(event as CustomEvent<string>).detail;nodes.get(id)?.scrollIntoView({block:'nearest',inline:'nearest'});measure();};
 const scan=()=>{
   frame=0;if(disposed)return;observer.disconnect();nodes.clear();
   const state=options.getState();
   const roots=[...document.querySelectorAll<HTMLElement>(ROOTS)].filter(r=>!r.parentElement?.closest(ROOTS));
   const all=roots.flatMap(r=>[r,...r.querySelectorAll<HTMLElement>('*')]).filter(e=>!SKIP.has(e.tagName.toUpperCase())&&!e.closest('[data-visual-editor-badge]'));
   // First assign identity in DOM order. Anchor fallback paths to explicit React visual ids.
   for(const e of all){
    if(!e.dataset.vId){
     const anchor=e.parentElement?.closest<HTMLElement>('[data-v-id]');
     let path=e.tagName.toLowerCase();let p:Element|null=e;
     while(p&&p!==anchor){const key=p.getAttribute('data-cell-key')||p.getAttribute('data-staff-id');const index=p.parentElement?[...p.parentElement.children].filter(x=>x.tagName===p!.tagName).indexOf(p):0;path=p.tagName.toLowerCase()+':'+(key??index)+'/'+path;p=p.parentElement;}
     e.dataset.vId='dom-'+identity(state.screen+'/'+(anchor?.dataset.vId??'root')+'/'+path);generated.add(e);
    }
    nodes.set(e.dataset.vId!,e);
    const block=e.closest<HTMLElement>('[data-foh-element]')?.dataset.fohElement??'dom';
    // Explicit VisualElements retain their React renderer; fallback DOM gets reversible attributes/text.
    if(generated.has(e))apply(e,state.content[block]?.elements[e.dataset.vId!]??{});
   }
   const byId=new Map<string,CanvasLayer>();layers=[];
   for(const e of all){
    const id=e.dataset.vId!,parent=e.parentElement?.closest<HTMLElement>('[data-v-id]'),parentLayer=parent?byId.get(parent.dataset.vId!):undefined;
    const registered=options.registered.get(id),base=registered?registered(e):null;
    const kind=base?.kind??kindOf(e),text=ownText(e).trim()||e.getAttribute('aria-label')||e.getAttribute('alt')||'';
    const d={...defaults(e),...base?.defaults};
    const entry:CanvasLayer={screen:state.screen,id,blockId:base?.blockId??(e.closest<HTMLElement>('[data-foh-element]')?.dataset.fohElement??'dom'),kind,label:(text?text.slice(0,55):kind==='section'?e.tagName.toLowerCase():kind),tag:e.tagName.toLowerCase(),defaults:d,canAdd:base?.canAdd??false,parentId:parentLayer?.id??null,parents:parentLayer?[...parentLayer.parents,{...parentLayer,parents:undefined,rect:undefined,parentId:undefined} as unknown as Omit<ElementSelection,'parents'>]:[],rect:rectOf(e)};
    layers.push(entry);byId.set(id,entry);
    if(state.edit){e.setAttribute('data-v-kind',kind);e.toggleAttribute('data-editor-locked',!!state.content[entry.blockId]?.elements[id]?.locked);const active=(state.selectedIds??[state.selected]).includes(id);if(active)e.setAttribute('data-editor-selected','');else e.removeAttribute('data-editor-selected');}
    else {e.removeAttribute('data-editor-selected');e.removeAttribute('data-editor-locked');}
   }
   // Exclude rects from signature so a scroll doesn't resend the entire inventory.
   if(state.edit){const signature=JSON.stringify(layers.map(({rect,...v})=>v));if(signature!==catalog){catalog=signature;const size=100;for(let i=0;i<layers.length||i===0;i+=size)options.send({type:'foh-canvas-layers',screen:state.screen,reset:i===0,done:i+size>=layers.length,layers:layers.slice(i,i+size).map(l=>({...l,parents:[]}))});}measure();}
   observer.observe(document.body,{childList:true,subtree:true,characterData:true});
 };
 const schedule=()=>{if(!frame&&!disposed)frame=requestAnimationFrame(scan);};
 const observer=new MutationObserver(schedule);
 observer.observe(document.body,{childList:true,subtree:true,characterData:true});schedule();
 document.addEventListener('pointerdown',choose,true);document.addEventListener('click',choose,true);
 document.addEventListener('foh-editor-focus',onFocus);
 window.addEventListener('scroll',measure,true);window.addEventListener('resize',schedule);
 const resize=new ResizeObserver(()=>{if(options.getState().edit)measure();});if(document.querySelector('#foh-page'))resize.observe(document.querySelector('#foh-page')!);
 return {refresh:schedule,destroy:()=>{disposed=true;observer.disconnect();resize.disconnect();cancelAnimationFrame(frame);document.removeEventListener('pointerdown',choose,true);document.removeEventListener('click',choose,true);document.removeEventListener('foh-editor-focus',onFocus);window.removeEventListener('scroll',measure,true);window.removeEventListener('resize',schedule);}};
}
