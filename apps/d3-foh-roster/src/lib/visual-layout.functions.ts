import { z } from 'zod';
import { signedInFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireAdmin } from './data.server';
import { parseLayout,screenSchema,ACCENTS } from './visual-design';
export * from './visual-design';
export const getVisualLayout=signedInFn({method:'GET',description:'Reads visual configuration for a roster screen'}).validator(z.object({screen:screenSchema})).handler(async({data,context})=>{await requireAdmin(context.user);const row=await zite.visualLayouts.findOne({filters:{screen:data.screen}});const layout=parseLayout(data.screen,row?.layoutJson);return {...layout,configured:!!row?.layoutJson,settings:{...layout.settings,primary:ACCENTS[layout.settings.accent]}};});
export const getDayBoardVisualLayout=getVisualLayout;
