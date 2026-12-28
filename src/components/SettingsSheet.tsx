import {BillingPanel} from '../../flux-billing/client';
import {getPreferences,getServerPreferences,subscribe} from '../../flux-ui/ambient';
import {useEffect,useState,useSyncExternalStore} from 'react';
import {Settings} from '../../flux-ui/Settings';
import {useTheme} from '../context/ThemeContext';
import type {Auth} from '../lib/session';
import {keepStorage,storageInfo} from '../lib/store';
import {bytesLabel} from '../lib/format';
/** What Scribe keeps on this device, and whether the browser may clear it. */
function Storage({zh=false}:{zh?:boolean}) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof storageInfo>>>(null)
  useEffect(() => void storageInfo().then(setInfo), [])
  if (!info) return null
  return (
    <div className="glass rounded-2xl px-4 py-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">{zh?'此设备上的存储':'Storage on this device'}</p>
      <div className="mt-1 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold">
          {bytesLabel(info.used)} {zh?'已用':'used'}{info.quota ? <span className="font-normal text-muted"> · {bytesLabel(info.quota)} {zh?'可用':'available'}</span> : null}
        </p>
        {info.persisted ? (
          <span className="shrink-0 text-[11px] font-semibold text-primary">{zh?'已保护':'Protected'}</span>
        ) : (
          <button onClick={async () => { await keepStorage(); setInfo(await storageInfo()) }} className="shrink-0 rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-bold transition hover:border-primary/50 hover:text-primary">
            {zh?'保护存储':'Keep safe'}
          </button>
        )}
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
        {zh?'每录制一小时约占 14 MB。可以在会议列表或菜单中释放空间；只删除录音时，转录和纪要仍会保留。':"About 14 MB per hour recorded. Free space from the meeting list (Select) or a meeting's menu — removing just a recording keeps its transcript and minutes."}
        {!info.persisted && (zh?'“保护存储”会请求浏览器尽量避免自动清理本地数据。':' "Keep safe" asks the browser never to clear Scribe\'s data on its own when space runs low.')}
      </p>
    </div>
  )
}


export function SettingsSheet({auth,onClose,onSignOut}:{auth:Auth;onClose:()=>void;onSignOut:()=>void}){
 const {theme,setTheme}=useTheme(),zh=useSyncExternalStore(subscribe,getPreferences,getServerPreferences).language==='zh';
 const user=auth?.kind==='user';
 // (the account comes first, outside the folded app options: who's signed in, and the way out)
 const account=<section><h3>{zh?'账号':'Account'}</h3><div className="glass flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
  <div className="min-w-0"><p className="truncate text-sm font-semibold">{user?auth.account.name:(zh?'访客演示':'Guest demo')}</p>{user&&<p className="truncate text-[11px] text-muted">{auth.account.email}</p>}</div>
  <button type="button" onClick={onSignOut} className="shrink-0 rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-bold transition hover:border-primary/50 hover:text-primary active:scale-95">{user?(zh?'退出登录':'Sign out'):(zh?'登录':'Sign in')}</button>
 </div></section>;
 return <Settings app="scribe" theme={theme} onTheme={setTheme} onClose={onClose} primary={account} description={zh?'录音和转录保存在此浏览器；只有执行转录时，才会发送音频。':'Recordings and transcripts stay in this browser. Audio is sent for transcription only when requested.'}>
  <BillingPanel language={zh?'zh':'en'}/>{user&&<Storage zh={zh}/>}
 </Settings>;
}
