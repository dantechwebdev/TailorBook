import React, { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import { WebView, type WebViewProps } from 'react-native-webview';

// react-native-webview v14 types omit the imperative ref; declare the one
// method this editor uses.
interface WebViewHandle {
  injectJavaScript: (js: string) => void;
}
const EditorWebView = WebView as React.ComponentType<
  WebViewProps & { ref?: React.Ref<WebViewHandle> }
>;
import { useTheme } from '../../context/ThemeContext';
import { sanitizeHtml } from '../../services/scratch/richText';

export interface EditorState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  bullet: boolean;
  numbered: boolean;
}

export interface RichEditorHandle {
  command: (cmd: string, value?: string) => void;
  setHtml: (html: string) => void;
  focus: () => void;
}

interface Props {
  initialHtml: string;
  onChange: (html: string, plain: string) => void;
  onState?: (state: EditorState) => void;
}

// Word-like writing surface. A tiny contentEditable page inside a WebView —
// no editor library, works offline, formatting is real (bold text looks bold
// while typing). The app owns saving, reminders and sharing.
const RichEditor = forwardRef<RichEditorHandle, Props>(({ initialHtml, onChange, onState }, ref) => {
  const webRef = useRef<WebViewHandle>(null);
  const { colors, isDark } = useTheme();

  const page = useMemo(() => {
    const body = sanitizeHtml(initialHtml);
    return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  html,body{margin:0;padding:0;background:${colors.surface};}
  #ed{min-height:52vh;padding:18px 18px 60px;outline:none;
      font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;
      font-size:17px;line-height:1.6;color:${colors.textPrimary};
      -webkit-user-select:text;user-select:text;word-wrap:break-word;}
  #ed:empty:before{content:'Jot it down — fabric, measurements, ideas for the design…';
      color:${colors.textTertiary};}
  #ed a{color:${colors.primary};}
  #ed ul,#ed ol{padding-left:26px;margin:6px 0;}
  #ed p{margin:0 0 10px;}
</style></head><body>
<div id="ed" contenteditable="true" autocapitalize="sentences" role="textbox" aria-multiline="true" aria-label="Note editor">${body}</div>
<script>
  var ed=document.getElementById('ed');
  function post(o){var s=JSON.stringify(o);
    if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(s);}
    else if(window.parent){window.parent.postMessage(s,'*');}}
  var timer=null;
  function changed(){clearTimeout(timer);timer=setTimeout(function(){
    post({type:'change',html:ed.innerHTML,text:ed.innerText||''});},250);}
  function state(){try{post({type:'state',
    bold:document.queryCommandState('bold'),
    italic:document.queryCommandState('italic'),
    underline:document.queryCommandState('underline'),
    bullet:document.queryCommandState('insertUnorderedList'),
    numbered:document.queryCommandState('insertOrderedList')});}catch(e){}}
  ed.addEventListener('input',function(){changed();state();});
  document.addEventListener('selectionchange',state);
  window.__cmd=function(cmd,value){
    ed.focus();
    if(cmd==='fontSizePx'){
      document.execCommand('styleWithCSS',false,true);
      document.execCommand('fontSize',false,'7');
      var fonts=ed.querySelectorAll('font[size="7"]');
      fonts.forEach(function(f){var span=document.createElement('span');
        span.style.fontSize=value+'px';span.innerHTML=f.innerHTML;
        f.parentNode.replaceChild(span,f);});
    } else if(cmd==='createLink'){
      document.execCommand('createLink',false,value);
    } else if(cmd==='foreColor'){
      document.execCommand('styleWithCSS',false,true);
      document.execCommand('foreColor',false,value);
    } else {
      document.execCommand(cmd,false,value||null);
    }
    changed();state();
  };
  window.__setHtml=function(html){ed.innerHTML=html;changed();};
  window.__focus=function(){ed.focus();
    var r=document.createRange();r.selectNodeContents(ed);r.collapse(false);
    var sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);};
  window.addEventListener('message',function(e){
    try{var m=JSON.parse(e.data);
      if(m.cmd)window.__cmd(m.cmd,m.value);
      if(m.setHtml!==undefined)window.__setHtml(m.setHtml);
      if(m.focus)window.__focus();
    }catch(err){}
  });
</script></body></html>`;
    // Initial page only — theme/content changes go through the bridge so the
    // cursor never jumps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = (payload: object) => {
    const js = `window.__cmd && (function(){var m=${JSON.stringify(payload)};
      if(m.cmd)window.__cmd(m.cmd,m.value);
      if(m.setHtml!==undefined)window.__setHtml(m.setHtml);
      if(m.focus)window.__focus();})(); true;`;
    webRef.current?.injectJavaScript(js);
    if (Platform.OS === 'web') {
      const frame = document.querySelector('iframe');
      frame?.contentWindow?.postMessage(JSON.stringify(payload), '*');
    }
  };

  useImperativeHandle(ref, () => ({
    command: (cmd, value) => send({ cmd, value }),
    setHtml: (html) => send({ setHtml: sanitizeHtml(html) }),
    focus: () => send({ focus: true }),
  }));

  const handleMessage = (raw: string) => {
    try {
      const m = JSON.parse(raw);
      if (m.type === 'change') onChange(sanitizeHtml(m.html || ''), m.text || '');
      if (m.type === 'state' && onState) {
        onState({
          bold: !!m.bold, italic: !!m.italic, underline: !!m.underline,
          bullet: !!m.bullet, numbered: !!m.numbered,
        });
      }
    } catch {}
  };

  return (
    <EditorWebView
      ref={webRef}
      source={{ html: page }}
      onMessage={(e) => handleMessage(e.nativeEvent.data)}
      keyboardDisplayRequiresUserAction={false}
      hideKeyboardAccessoryView
      scrollEnabled
      style={{ flex: 1, backgroundColor: colors.surface }}
      accessibilityLabel="Note writing area"
    />
  );
});

export default RichEditor;
