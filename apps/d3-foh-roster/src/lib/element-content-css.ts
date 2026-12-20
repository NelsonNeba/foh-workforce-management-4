import type { ElementContent } from './page-content';
export function elementContentCss(id:string,v:ElementContent){
  const px=(n:number|undefined)=>n===undefined?undefined:n+'px';
  const pairs:Record<string,string|number|undefined>={
    'background-color':v.background,color:v.color,'font-size':px(v.fontSize),'font-weight':v.fontWeight,
    'padding-top':px(v.paddingTop),'padding-bottom':px(v.paddingBottom),'padding-left':px(v.paddingLeft),'padding-right':px(v.paddingRight),
    'margin-top':px(v.marginTop),'margin-bottom':px(v.marginBottom),'border-radius':px(v.borderRadius),
    width:px(v.width),height:px(v.height),'max-width':v.width!==undefined?'none':undefined,'box-sizing':v.width!==undefined?'border-box':undefined,
    'aspect-ratio':v.aspectRatio,'text-align':v.align,opacity:v.opacity,
    'border-color':v.borderColor,'border-width':px(v.borderWidth),'border-style':v.borderWidth!==undefined?'solid':undefined,
    'line-height':v.lineHeight,'letter-spacing':px(v.letterSpacing),gap:px(v.gap),display:v.visible===false?'none':v.display,
    'flex-direction':v.direction,'justify-content':v.justify,'align-items':v.itemsAlign,
    transform:v.x!==undefined||v.y!==undefined||v.rotation!==undefined?'translate('+(v.x??0)+'px,'+(v.y??0)+'px) rotate('+(v.rotation??0)+'deg)':undefined,
    fill:v.fill,'object-fit':v.src?'cover':undefined,
  };
  return '[data-v-id="'+id.replace(/[^a-zA-Z0-9_.:-]/g,'')+'"]{'+Object.entries(pairs).filter(([,value])=>value!==undefined).map(([key,value])=>key+':'+value+'!important;').join('')+'}';
}
