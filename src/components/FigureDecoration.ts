import { Extension } from '@tiptap/core'
import { Plugin,PluginKey } from '@tiptap/pm/state'
import { Decoration,DecorationSet } from '@tiptap/pm/view'
import type { SourceFigure } from '../sourceFigures'

export const figureKey=new PluginKey<DecorationSet>('source-figures')
// Keep image bytes out of document JSON, history, and subsequent AI requests.
export const FigureDecoration=Extension.create({
  name:'sourceFigures',
  addProseMirrorPlugins(){
    return [new Plugin({
      key:figureKey,
      state:{
        init:()=>DecorationSet.empty,
        apply(tr,previous){
          const figures=tr.getMeta(figureKey) as SourceFigure[]|undefined
          if(!figures)return previous.map(tr.mapping,tr.doc)
          const decorations:Decoration[]=[]
          tr.doc.forEach((node,pos,index)=>{
            for(const fig of figures){
              if(fig.anchor?fig.anchor!==node.attrs.id:fig.after!==index)continue
              decorations.push(Decoration.widget(pos+node.nodeSize,()=>{
                const el=document.createElement('figure'),img=document.createElement('img')
                const label=document.createElement('figcaption'),source=document.createElement('small')
                el.className='source-figure';el.contentEditable='false'
                img.src=fig.image;img.alt=fig.caption;img.loading='lazy';img.draggable=false
                source.textContent=fig.source+' · 第 '+fig.page+' 页'
                label.textContent=fig.caption;label.append(source);el.append(img,label)
                return el
              },{side:-1,ignoreSelection:true}))
            }
          })
          return DecorationSet.create(tr.doc,decorations)
        },
      },
      props:{decorations:state=>figureKey.getState(state)},
    })]
  },
})
