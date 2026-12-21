import { z } from 'zod';
export const SCREEN_BLOCKS = {
 'day-board':['approvals','stats','coverage','filters','staff','legend'],
 'weekly-roster':['toolbar','roster'], 'absence-log':['summary','year','alerts','filters','episodes'],
 'leave-plan':['calendar','guidance'], 'ph-ledger':['summary','holidays','filters','balances','ledger'],
 timesheet:['employee','timesheet','totals'], onboarding:['staff','checklist'], appraisals:['summary','cycle','reviews'],
 insights:['period','tabs','metrics','charts'], setup:['tabs','panel'], 'auto-schedule':['controls','issues','draft'],
 schedule:['controls','health','grid'], 'my-shifts':['tabs','content'], navigation:['navigation'],
} as const;
export type VisualScreen=keyof typeof SCREEN_BLOCKS;
export const NAV_IDS=['day-board','schedule','weekly-roster','auto-schedule','absence-log','leave-plan','ph-ledger','timesheet','onboarding','appraisals','insights','setup','my-shifts'] as const;
export type NavId=typeof NAV_IDS[number];
export const ICON_NAMES=['LayoutGrid','CalendarDays','CalendarRange','Sun','Sparkles','HeartPulse','FileText','UserPlus','ClipboardCheck','Activity','Settings','Smartphone','Plane'] as const;
export type IconName=typeof ICON_NAMES[number];
export type NavConfig={order:NavId[];hidden:NavId[];labels:Partial<Record<NavId,string>>;icons?:Partial<Record<NavId,IconName>>;quick:NavId[];style:'pill'|'plain';density:'comfortable'|'compact';background?:string;color?:string};
export const DEFAULT_NAV:NavConfig={order:[...NAV_IDS],hidden:[],labels:{},quick:['day-board','schedule','absence-log','my-shifts'],style:'pill',density:'comfortable'};
export type VisualSettings={width:'compact'|'standard'|'wide';accent:'blue'|'teal'|'violet'|'amber'};
export const DEFAULT_SETTINGS:VisualSettings={width:'standard',accent:'blue'};
export type ElementStyle={visible:boolean;tone:'surface'|'accent'|'muted';size:'compact'|'standard'|'large';corners:'square'|'rounded'|'pill';background?:string;color?:string;borderColor?:string;fontSize?:number;padding?:number};
export const DEFAULT_ELEMENT:ElementStyle={visible:true,tone:'surface',size:'standard',corners:'rounded'};
export type VisualLayout={version:3;blocks:string[];settings:VisualSettings;elements:Record<string,ElementStyle>;navigation?:NavConfig};
export const COMMON_ELEMENTS=['page-title','buttons','cards','tables'];
export function editableElements(screen:VisualScreen):string[]{const wired:Partial<Record<VisualScreen,string[]>>={'day-board':['approvals','stats','coverage','filters','staff','legend'],'weekly-roster':['toolbar','roster'],'absence-log':['summary','year','alerts','filters','episodes'],'leave-plan':['calendar','guidance'],'ph-ledger':['summary','holidays','filters','balances','ledger'],'timesheet':['employee','timesheet','totals'],'onboarding':['staff','checklist'],'appraisals':['summary','cycle','reviews'],setup:['tabs','panel'],insights:['tabs','panel'],schedule:['controls','health','grid']};return screen==='navigation'?[]:[...new Set([...(wired[screen]??[]),...COMMON_ELEMENTS])];}
export function canReorder(screen:VisualScreen){return ['day-board','weekly-roster','absence-log','leave-plan','ph-ledger','appraisals','schedule'].includes(screen);}
const colorSchema=z.string().regex(/^#[0-9a-f]{6}$/i).optional();
export const elementSchema=z.object({visible:z.boolean(),tone:z.enum(['surface','accent','muted']),size:z.enum(['compact','standard','large']),corners:z.enum(['square','rounded','pill']),background:colorSchema,color:colorSchema,borderColor:colorSchema,fontSize:z.number().min(10).max(24).optional(),padding:z.number().min(0).max(40).optional()});
export const navSchema=z.object({order:z.array(z.enum(NAV_IDS)).length(13).refine(a=>new Set(a).size===a.length,'Each navigation item must occur once'),hidden:z.array(z.enum(NAV_IDS)).max(13),labels:z.record(z.string(),z.string().max(40)),icons:z.record(z.string(),z.enum(ICON_NAMES)).optional(),quick:z.array(z.enum(NAV_IDS)).max(5).refine(a=>new Set(a).size===a.length,'Quick tabs must be unique'),style:z.enum(['pill','plain']),density:z.enum(['comfortable','compact']),background:colorSchema,color:colorSchema});
export const screenSchema=z.enum(Object.keys(SCREEN_BLOCKS) as [VisualScreen,...VisualScreen[]]);
export const saveSchema=z.object({screen:screenSchema,layout:z.object({version:z.literal(3),blocks:z.array(z.string()).min(1).max(10),settings:z.object({width:z.enum(['compact','standard','wide']),accent:z.enum(['blue','teal','violet','amber'])}),elements:z.record(z.string(),elementSchema),navigation:navSchema.optional()})}).superRefine(({screen,layout},ctx)=>{const allowed=SCREEN_BLOCKS[screen] as readonly string[];if(layout.blocks.length!==allowed.length||new Set(layout.blocks).size!==allowed.length||layout.blocks.some(id=>!allowed.includes(id)))ctx.addIssue({code:'custom',message:'Unsupported screen components',path:['layout','blocks']});if(Object.keys(layout.elements).some(id=>!editableElements(screen).includes(id)))ctx.addIssue({code:'custom',message:'Unsupported visual element',path:['layout','elements']});if(screen==='navigation'&&!layout.navigation)ctx.addIssue({code:'custom',message:'Navigation is required',path:['layout','navigation']});});
export function defaultLayout(screen:VisualScreen):VisualLayout{return {version:3,blocks:[...SCREEN_BLOCKS[screen]],settings:{...DEFAULT_SETTINGS},elements:{},...(screen==='navigation'?{navigation:structuredClone(DEFAULT_NAV)}:{})};}
export function parseLayout(screen:VisualScreen,raw?:string|null):VisualLayout{
 const fallback=defaultLayout(screen);if(!raw)return fallback;
 try{const v=JSON.parse(raw);if(!v||typeof v!=='object')return fallback;const allowed=SCREEN_BLOCKS[screen] as readonly string[];
 const blocks=Array.isArray(v.blocks)&&v.blocks.length===allowed.length&&new Set(v.blocks).size===allowed.length&&v.blocks.every((id:unknown)=>typeof id==='string'&&allowed.includes(id))?v.blocks:[...allowed];
 const elements:Record<string,ElementStyle>={};for(const id of editableElements(screen)){const result=elementSchema.safeParse(v.elements?.[id]);if(result.success)elements[id]=result.data;}
 const n=navSchema.safeParse(v.navigation);return {version:3,blocks,settings:{width:['compact','wide'].includes(v.settings?.width)?v.settings.width:'standard',accent:['teal','violet','amber'].includes(v.settings?.accent)?v.settings.accent:'blue'},elements,...(screen==='navigation'?{navigation:n.success?n.data:structuredClone(DEFAULT_NAV)}:{})};
 }catch{return fallback;}
}
export const ACCENTS={blue:'203.8863 88.2845% 37%',teal:'173 78% 27%',violet:'263 70% 48%',amber:'32 85% 42%'} as const;
export function elementSelector(id:string){const special:Record<string,string>={'page-title':'#foh-page h1',buttons:'#foh-page button:not([role=tab]):not([data-foh-cell])',cards:'#foh-page .bg-card',tables:'#foh-page table:not([data-foh-grid])',tabs:'#foh-page [role=tablist]',panel:'#foh-page [role=tabpanel]',period:'#foh-page [data-foh-period]',charts:'#foh-page [role=tabpanel]'};return special[id]??'#foh-page [data-foh-element="'+id+'"]';}
export function elementCss(layout:VisualLayout|undefined){if(!layout)return '';return Object.entries(layout.elements).filter(([id])=>/^[a-z-]+$/.test(id)).map(([id,e])=>{
 const selector=elementSelector(id);const font=e.fontSize??(e.size==='compact'?12:e.size==='large'?18:undefined);const pad=e.padding??(e.size==='compact'?8:e.size==='large'?20:undefined);
 const background=e.background??(e.tone==='accent'?'hsl('+ACCENTS[layout.settings.accent]+')':e.tone==='muted'?'hsl(var(--muted))':undefined);
 const rules=[!e.visible?'display:none!important;':'',background?'background-color:'+background+'!important;':'',e.color?'color:'+e.color+'!important;':'',e.borderColor?'border:1px solid '+e.borderColor+'!important;':'',font?'font-size:'+font+'px!important;':'',pad!==undefined?'padding:'+pad+'px!important;':'','border-radius:'+(e.corners==='square'?0:e.corners==='pill'?24:12)+'px!important;'].join('');
 const children=(font||e.color)?selector+' :where(span,p,div,td,th,label,h2,h3){'+(font?'font-size:'+font+'px!important;':'')+(e.color?'color:'+e.color+'!important;':'')+'}':'';
 return selector+'{'+rules+'}'+children;
 }).join('\n');}
