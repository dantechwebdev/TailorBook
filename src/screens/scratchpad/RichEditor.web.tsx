import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { sanitizeHtml } from '../../services/scratch/richText';
import type { RichEditorHandle, EditorState } from './RichEditor';

interface Props {
  initialHtml: string;
  onChange: (html: string, plain: string) => void;
  onState?: (state: EditorState) => void;
}

// Web preview of the writing surface: same contentEditable page in an
// iframe (react-native-webview has no web support). Native uses RichEditor.
const RichEditorWeb = forwardRef<RichEditorHandle, Props>(({ initialHtml, onChange, onState }, ref) => {
  const frameRef = useRef<any>(null);
  const { colors } = useTheme();
  const callbacks = useRef({ onChange, onState });
  callbacks.current = { onChange, onState };

  const page = useMemo(() => {
    const body = sanitizeHtml(initialHtml);
    return `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>html,body{margin:0;padding:0;background:${colors.surface};}
#ed{min-height:52vh;padding:18px 18px 60px;outline:none;
font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;
font-size:17px;line-height:1.6;color:${colors.textPrimary};word-wrap:break-word;}
#ed:empty:before{content:'Jot it down — fabric, measurements, ideas for the design…';color:${colors.textTertiary};}
#ed a{color:${colors.primary};} #ed ul,#ed ol{padding-left:26px;margin:6px 0;} #ed p{margin:0 0 10px;}
</style></head><body><div id="ed" contenteditable="true">${body}</div>
<script>
var ed=document.getElementById('ed');
function post(o){window.parent.postMessage(JSON.stringify(o),'*');}
var timer=null;
function changed(){clearTimeout(timer);timer=setTimeout(function(){
  post({type:'change',html:ed.innerHTML,text:ed.innerText||''});},250);}
function state(){try{post({type:'state',bold:document.queryCommandState('bold'),
  italic:document.queryCommandState('italic'),underline:document.queryCommandState('underline'),
  bullet:document.queryCommandState('insertUnorderedList'),
  numbered:document.queryCommandState('insertOrderedList')});}catch(e){}}
ed.addEventListener('input',function(){changed();state();});
document.addEventListener('selectionchange',state);
window.addEventListener('message',function(e){try{var m=JSON.parse(e.data);
  if(m.setHtml!==undefined){ed.innerHTML=m.setHtml;changed();return;}
  if(m.focus){ed.focus();return;}
  if(!m.cmd)return; ed.focus();
  if(m.cmd==='fontSizePx'){document.execCommand('styleWithCSS',false,true);
    document.execCommand('fontSize',false,'7');
    ed.querySelectorAll('font[size="7"]').forEach(function(f){
      var span=document.createElement('span');span.style.fontSize=m.value+'px';
      span.innerHTML=f.innerHTML;f.parentNode.replaceChild(span,f);});
  } else if(m.cmd==='foreColor'){document.execCommand('styleWithCSS',false,true);
    document.execCommand('foreColor',false,m.value);
  } else {document.execCommand(m.cmd,false,m.value||null);}
  changed();state();}catch(err){}});
</script></body></html>`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const listener = (e: MessageEvent) => {
      try {
        const m = JSON.parse(e.data);
        if (m.type === 'change') callbacks.current.onChange(sanitizeHtml(m.html || ''), m.text || '');
        if (m.type === 'state') callbacks.current.onState?.({
          bold: !!m.bold, italic: !!m.italic, underline: !!m.underline,
          bullet: !!m.bullet, numbered: !!m.numbered,
        });
      } catch {}
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, []);

  const send = (payload: object) => {
    frameRef.current?.contentWindow?.postMessage(JSON.stringify(payload), '*');
  };
  useImperativeHandle(ref, () => ({
    command: (cmd, value) => send({ cmd, value }),
    setHtml: (html) => send({ setHtml: sanitizeHtml(html) }),
    focus: () => send({ focus: true }),
  }));

  return React.createElement('iframe', {
    ref: frameRef,
    srcDoc: page,
    title: 'Note writing area',
    style: { flex: 1, border: 'none', width: '100%', height: '100%', backgroundColor: colors.surface },
  });
});

export default RichEditorWeb;
