import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AdminRequest } from './adminRequest';
import { adminLabel, adminPageCount } from './adminPresentation';
import { AdminBadge, AdminButton, AdminEmptyState, AdminErrorState, AdminLoading, AdminToolbar } from './AdminPrimitives';
import { AdminPagination } from './shared/AdminPagination';
import { FilterBar } from './shared/FilterBar';
import { FilterSearchInput } from './shared/FilterSearchInput';
import { ContentDrawer, parseJsonDraft, useContentWrite } from './AdminContentFlow';
import { CsvExportEntry } from './CsvExportButton';
import { LatestRequest, dateText } from './adminUserModel';
import { useAdminUrlState } from './adminUrlState';

type Mode = 'announcements' | 'config';
type AnnouncementStatus = 'draft' | 'scheduled' | 'published' | 'withdrawn';
interface Paginated<T> { items: T[]; total: number; limit: number; offset: number; }
interface Announcement { id: string; title: string; body: string; status: AnnouncementStatus; pinned?: boolean; isPinned?: boolean; audience: string; publishAt?: number | null; expireAt?: number | null; createdAt: number; updatedAt: number; }
interface FeatureFlag { key: string; enabled: boolean; description: string; config: unknown; updatedBy?: string | null; updatedAt?: number; }
interface SystemSetting { key: string; value: unknown; description: string; updatedBy?: string | null; updatedAt?: number; }
const PAGE_SIZE = 20;
const KEY_PATTERN = /^[a-z][a-z0-9_.-]{0,79}$/;
const toInputTime = (value?: number | null) => { if (!value) return ''; const date = new Date(value - new Date(value).getTimezoneOffset() * 60_000); return date.toISOString().slice(0,16); };
const parseInputTime = (value: string) => value ? new Date(value).getTime() : null;
const statusLabel = (status: string) => ({draft:'草稿',scheduled:'定时',published:'已发布',withdrawn:'已撤回'}[status] ?? status);
interface AnnouncementForm { id?: string; title: string; content: string; status: AnnouncementStatus; publishAt: string; expireAt: string; audience: string; pinned: boolean; }
const emptyAnnouncement = (): AnnouncementForm => ({title:'',content:'',status:'draft',publishAt:'',expireAt:'',audience:'all',pinned:false});
function AnnouncementEditor({ form, setForm, close, save, busy }: { form: AnnouncementForm; setForm: (value: any) => void; close: ()=>void; save: ()=>void; busy: boolean }) {
  const [preview,setPreview]=useState(false);
  const start=parseInputTime(form.publishAt),end=parseInputTime(form.expireAt);
  const timeError=start!==null&&!Number.isFinite(start)||end!==null&&!Number.isFinite(end)?'日期无效。':start!==null&&end!==null&&end<=start?'结束时间必须晚于发布时间。':'';
  return <ContentDrawer title={form.id?'编辑公告内容':'新建公告草稿'} description="编辑与发布操作分开。保存保留现有发布状态；发布/撤回通过独立复核按钮。" busy={busy} onClose={close}>
    <div className="admin-final-fields"><label>标题<input data-announcement-title value={form.title} maxLength={160} disabled={busy} onChange={e=>setForm((f:AnnouncementForm)=>({...f,title:e.target.value}))}/></label><label>内容<textarea data-announcement-body value={form.content} maxLength={10000} disabled={busy} onChange={e=>setForm((f:AnnouncementForm)=>({...f,content:e.target.value}))}/></label>
      <div className="admin-form-grid"><label>草稿安排{form.status==='draft'||form.status==='scheduled'?<select value={form.status} disabled={busy} onChange={e=>setForm((f:AnnouncementForm)=>({...f,status:e.target.value as AnnouncementStatus}))}><option value="draft">草稿（不发布）</option><option value="scheduled">按既有规则定时发布</option></select>:<AdminBadge>{statusLabel(form.status)} · 本次保留</AdminBadge>}</label><label>受众<select value={form.audience} disabled={busy} onChange={e=>setForm((f:AnnouncementForm)=>({...f,audience:e.target.value}))}><option value="all">所有用户</option><option value="vip">VIP</option><option value="pro">商家Pro</option></select></label><label>发布时间<input type="datetime-local" value={form.publishAt} disabled={busy} onChange={e=>setForm((f:AnnouncementForm)=>({...f,publishAt:e.target.value}))}/></label><label>结束时间<input type="datetime-local" value={form.expireAt} disabled={busy} onChange={e=>setForm((f:AnnouncementForm)=>({...f,expireAt:e.target.value}))}/></label></div>
      <label className="admin-final-check"><input type="checkbox" checked={form.pinned} disabled={busy} onChange={e=>setForm((f:AnnouncementForm)=>({...f,pinned:e.target.checked}))}/>置顶公告</label>
      {timeError&&<p className="admin-field-error" role="alert">{timeError}</p>}
      <div className="admin-filter-actions"><AdminButton onClick={()=>setPreview(!preview)}>编辑 / 预览</AdminButton><AdminButton data-announcement-review variant="primary" disabled={busy||!form.title.trim()||!form.content.trim()||Boolean(timeError)} onClick={save}>复核内容变更</AdminButton></div>
      {preview&&<article className="admin-final-preview"><h3>{form.title}</h3><p>{form.content}</p><small>{adminLabel(form.audience)} · {statusLabel(form.status)}</small></article>}
    </div>
  </ContentDrawer>;
}
const ANNOUNCEMENT_SIZE_OPTIONS = [10, 20, 50, 100] as const;
interface AnnouncementMetrics { reach: number | null; clicks: number | null; ctr: number | null }
interface AnnouncementWithMetrics extends Announcement { metrics?: AnnouncementMetrics }
/** 点击率展示：触达 0 / 无埋点 → 「—」（禁止 0% 假点击率）；历史公告显示「无埋点数据」。 */
export function announcementCtrText(metrics: AnnouncementMetrics | null | undefined): string {
  if (!metrics || metrics.ctr === null || metrics.ctr === undefined) return '—';
  return `${(metrics.ctr * 100).toFixed(1)}%`;
}
export function announcementReachText(metrics: AnnouncementMetrics | null | undefined): string {
  if (!metrics || metrics.reach === null || metrics.reach === undefined) return '无埋点数据';
  return String(metrics.reach);
}
function AnnouncementsPanel({request}:{request:AdminRequest}) {
  // 批次 C ⑩：公告状态/页码进 URL（an_st/an_pg）；深链 an_st 承接待办/搜索跳转。
  const [anState, setAnState] = useAdminUrlState('an', { st: 'all', pg: 1 });
  const status = anState.st;
  const page = Math.max(1, Math.floor(anState.pg));
  const [snapshot,setSnapshot]=useState<(Paginated<Announcement> & { page: number })|null>(null),[listLimit,setListLimit]=useState(PAGE_SIZE);
  const [loading,setLoading]=useState(false),[error,setError]=useState(''),[form,setForm]=useState<AnnouncementForm|null>(null),[before,setBefore]=useState<Announcement|null>(null);
  const epoch=useRef(new LatestRequest()),write=useContentWrite(request);
  const load=useCallback(async()=>{const ticket=write.beginRead('/api/admin/announcements');const version=epoch.current.next();setLoading(true);setError('');
    try {const params=new URLSearchParams({page:String(page),limit:String(listLimit)});if(status!=='all')params.set('status',status);const [result,metrics]=await Promise.all([request<Paginated<Announcement>>('/api/admin/announcements?'+params),request<{items:Array<{id:string;reach:number|null;clicks:number|null;ctr:number|null}>}>('/api/admin/announcements/metrics?limit=100&offset=0')]);if(!epoch.current.current(version))return;if(!result.ok||!result.data||!Array.isArray(result.data.items)||!Number.isFinite(result.data.total)){setError((result.status===403?'读取公告被服务端拒绝（403）：':'公告读取失败：')+(result.error??'请重试'));return;}if(page>adminPageCount(result.data.total,listLimit)){setAnState({pg:adminPageCount(result.data.total,listLimit)});return;}const byId=new Map((metrics.ok&&metrics.data&&Array.isArray(metrics.data.items)?metrics.data.items:[]).map(item=>[item.id,item]));
const items=result.data.items.map(item=>({...item,metrics:byId.get(item.id)}));
setSnapshot({...result.data,items,page});write.readSucceeded(ticket);}
    catch {if(epoch.current.current(version))setError('读取失败，原列表保留。');}finally {if(epoch.current.current(version))setLoading(false);}
  },[request,page,listLimit,status,write.beginRead,write.readSucceeded]);
  useEffect(()=>{void load();return()=>epoch.current.invalidate();},[load]);
  const save=()=>{if(!form)return;const publishAt=parseInputTime(form.publishAt),expireAt=parseInputTime(form.expireAt);const payload={...(form.id?{id:form.id}:{}),title:form.title.trim(),body:form.content.trim(),content:form.content.trim(),status:form.status,publishAt,expireAt,audience:form.audience,pinned:form.pinned};
    write.review({path:'/api/admin/announcements',method:form.id?'PUT':'POST',body:payload,before,title:form.id?'保存公告内容':'创建公告草稿',object:form.title+' · '+(form.id??'新草稿'),impact:'只提交上述内容/时间/受众；保存保留既有状态。定时安排沿服务端规则，发布/撤回另行复核。',done:async()=>{setForm(null);await load();}});
  };
  const publish=(item:Announcement,enabled:boolean)=>write.review({path:'/api/admin/announcements/publish',method:'POST',body:{id:item.id,publish:enabled},before:{status:item.status},after:{id:item.id,publish:enabled},title:enabled?'发布公告':'撤回公告',object:item.title+' · '+item.id,impact:'修改这个公告的发布状态与站内可见性，受众和时间规则以服务端为准。',done:load});
  return <section><AdminToolbar actions={<><AdminButton busy={loading} disabled={write.busy} onClick={()=>void load()}>刷新公告</AdminButton><AdminButton data-announcement-new disabled={write.busy} variant="primary" onClick={()=>{setBefore(null);setForm(emptyAnnouncement());}}><Plus aria-hidden="true"/>新建草稿</AdminButton></>}><h2>站内公告</h2><p>内容编辑、预览与发布/撤回分别复核，不以保存冒充发布。</p></AdminToolbar>
    <div className="admin-module-tabs" role="group" aria-label="公告状态">{['all','draft','scheduled','published','withdrawn'].map(value=><AdminButton key={value} disabled={write.busy} aria-pressed={status===value} variant={status===value?'primary':'secondary'} onClick={()=>{setAnState({st:value,pg:1});}}>{value==='all'?'全部':statusLabel(value)}</AdminButton>)}</div>
    <CsvExportEntry description="导出当前状态的公告 CSV（最多 10000 行，文件名含 UTC 日期）"
      entries={[{ type: 'announcements', label: '导出公告 CSV', filters: status !== 'all' ? { status } : {} }]} />
    {loading&&snapshot&&<p role="status" className="admin-result-caption">正在更新公告，暂时保留上次成功结果…</p>}{error&&snapshot&&<p className="admin-result-caption">当前为上次成功读取的第 {snapshot.page} 页，筛选条件尚未确认。</p>}{error&&<AdminErrorState message={error} retry={()=>void load()} busy={loading}/>} {write.success&&<p className="admin-success-message" role="status">{write.success}</p>}
    <div className="admin-stage-panel" aria-busy={loading}>{!snapshot?loading?<AdminLoading/>:<AdminEmptyState title="尚无成功读取结果"/>:snapshot.items.length?<><div className="admin-table-scroll"><table className="admin-stage-table" aria-label="公告列表"><thead><tr><th>标题 / 摘要</th><th>发布状态</th><th>时间 / 受众</th><th>触达 / 点击率</th><th>明确操作</th></tr></thead><tbody>{snapshot.items.map(item=><tr key={item.id}><td><strong>{item.title}</strong><small className="admin-final-excerpt">{item.body}</small></td><td><AdminBadge>{statusLabel(item.status)}</AdminBadge></td><td>{dateText(item.publishAt)}<small>截止 {dateText(item.expireAt)} · {adminLabel(item.audience)}</small></td><td data-announcement-metrics={item.id}><span>{announcementReachText((item as AnnouncementWithMetrics).metrics)}</span><small>点击率 {announcementCtrText((item as AnnouncementWithMetrics).metrics)}</small></td><td><div className="admin-final-actions"><AdminButton data-announcement-edit={item.id} disabled={loading||write.busy||Boolean(error)} onClick={()=>{setBefore(item);setForm({id:item.id,title:item.title,content:item.body,status:item.status,publishAt:toInputTime(item.publishAt),expireAt:toInputTime(item.expireAt),audience:item.audience??'all',pinned:item.pinned??item.isPinned??false});}}>编辑内容</AdminButton><AdminButton data-announcement-publish={item.id} disabled={loading||write.busy||Boolean(error)} onClick={()=>publish(item,item.status!=='published')}>{item.status==='published'?'撤回':'发布'}</AdminButton><AdminButton iconOnly variant="danger-quiet" aria-label="删除公告" disabled={loading||write.busy||Boolean(error)} onClick={()=>write.review({path:'/api/admin/announcements?id='+encodeURIComponent(item.id),method:'DELETE',before:item,title:'删除公告',object:item.title+' · '+item.id,impact:'删除指定公告记录，无法通过此界面恢复；不会删除其它公告。',done:load})}><Trash2 aria-hidden="true"/></AdminButton></div></td></tr>)}</tbody></table></div><AdminPagination label="公告列表分页" total={snapshot.total} limit={listLimit} offset={(snapshot.page-1)*listLimit} busy={loading||write.busy||Boolean(error)}
          onPageChange={nextOffset=>setAnState({pg:Math.floor(nextOffset/listLimit)+1})}
          pageSizeOptions={ANNOUNCEMENT_SIZE_OPTIONS} onLimitChange={nextLimit=>{setListLimit(nextLimit);setAnState({pg:1});}}/></>:<AdminEmptyState title={error ? '读取未成功，请重试' : '还没有公告'} description={error ? undefined : '先写草稿，确认内容与受众后再单独发布。'} action={error ? undefined : <AdminButton variant="primary" disabled={write.busy} onClick={() => { setBefore(null); setForm(emptyAnnouncement()); }}><Plus aria-hidden="true" />新建草稿</AdminButton>} />}</div>
    {form&&<AnnouncementEditor form={form} setForm={setForm} close={()=>setForm(null)} save={save} busy={write.busy}/>}
    {write.confirmation}
  </section>;
}
function ConfigEditor({kind,initial,close,save,busy,readOnly=false}:{kind:'flag'|'setting';initial?:FeatureFlag|SystemSetting;close:()=>void;save:(body:Record<string,unknown>)=>void;busy:boolean;readOnly?:boolean}) {
  const isFlag=kind==='flag',flag=initial&&'enabled'in initial?initial:null,setting=initial&&'value'in initial?initial:null;
  const [key,setKey]=useState(initial?.key??''),[description,setDescription]=useState(initial?.description??''),[enabled,setEnabled]=useState(flag?.enabled??false);
  const [raw,setRaw]=useState(()=>JSON.stringify(flag?flag.config:setting?setting.value:{},null,2)??'{}');
  const parsed=parseJsonDraft(raw),keyError=!KEY_PATTERN.test(key)?'配置标识仅支持小写字母开头及原有数字/点/连字符/下划线格式。':'';
  return <ContentDrawer title={(initial?'编辑':'新建')+(isFlag?'功能开关':'系统参数')} description="JSON错误内联；复核前后字段、作用范围，再冻结提交。不会新增服务端功能。" busy={busy} onClose={close}>
    <div className="admin-final-fields"><label>配置标识<input value={key} maxLength={80} disabled={Boolean(initial)||busy||readOnly} onChange={e=>setKey(e.target.value)}/></label>{keyError&&<p className="admin-field-error">{keyError}</p>}<label>说明<input value={description} maxLength={500} disabled={busy||readOnly} onChange={e=>setDescription(e.target.value)}/></label>
    {isFlag&&<label className="admin-final-check"><input type="checkbox" checked={enabled} disabled={busy||readOnly} onChange={e=>setEnabled(e.target.checked)}/>启用此功能开关</label>}
    <label>JSON值<textarea data-config-json value={raw} disabled={busy||readOnly} spellCheck={false} onChange={e=>setRaw(e.target.value)}/></label>
    {parsed.error&&<p className="admin-field-error" role="alert" data-json-error>{parsed.error}</p>}
    <AdminButton data-config-review variant="primary" disabled={busy||readOnly||Boolean(keyError)||Boolean(parsed.error)} onClick={()=>save(isFlag?{key,enabled,description,config:parsed.value}:{key,description,value:parsed.value})}>复核保存差异</AdminButton></div>
  </ContentDrawer>;
}
type ConfigKind = 'flag' | 'setting';
type ConfigReadState = 'unread' | 'loading' | 'ready' | 'stale';
const configPath = (kind: ConfigKind) => kind === 'flag' ? '/api/admin/feature-flags' : '/api/admin/system-settings';
function ConfigPanel({request}:{request:AdminRequest}) {
  const [tab,setTab]=useState<ConfigKind>('flag'),[flags,setFlags]=useState<FeatureFlag[]|null>(null),[settings,setSettings]=useState<SystemSetting[]|null>(null);
  const [search,setSearch]=useState(''),[loading,setLoading]=useState(false),[errors,setErrors]=useState(''),[editor,setEditor]=useState<{kind:ConfigKind;initial?:FeatureFlag|SystemSetting}|null>(null);
  const [readState,setReadState]=useState<Record<ConfigKind,ConfigReadState>>({flag:'unread',setting:'unread'});
  const epoch=useRef(new LatestRequest());
  const write=useContentWrite(request,{canWrite:scope=>!loading && (scope===configPath('flag')?readState.flag==='ready':scope===configPath('setting')&&readState.setting==='ready')});
  const load=useCallback(async()=>{
    const id=epoch.current.next();
    const flagTicket=write.beginRead(configPath('flag')),settingTicket=write.beginRead(configPath('setting'));
    setLoading(true);setErrors('');setReadState({flag:'loading',setting:'loading'});
    try {
      const [f,s]=await Promise.all([request<{items:FeatureFlag[]}>(configPath('flag')+'?page=1&limit=100'),request<{items:SystemSetting[]}>(configPath('setting')+'?page=1&limit=100')]);
      if(!epoch.current.current(id))return;
      const messages:string[]=[],next:Record<ConfigKind,ConfigReadState>={flag:'stale',setting:'stale'};
      if(f.ok&&Array.isArray(f.data?.items)){setFlags(f.data.items);next.flag='ready';write.readSucceeded(flagTicket);}
      else messages.push('读取开关'+(f.status===403?'被拒绝（403）':'失败')+'：'+(f.error??'返回的列表无效，请重试'));
      if(s.ok&&Array.isArray(s.data?.items)){setSettings(s.data.items);next.setting='ready';write.readSucceeded(settingTicket);}
      else messages.push('读取参数'+(s.status===403?'被拒绝（403）':'失败')+'：'+(s.error??'返回的列表无效，请重试'));
      setReadState(next);setErrors(messages.join(' '));
    }catch{if(epoch.current.current(id)){setReadState({flag:'stale',setting:'stale'});setErrors('配置读取失败，原数据仅供参考；成功刷新前不可写入。');}}
    finally{if(epoch.current.current(id))setLoading(false);}
  },[request,write.beginRead,write.readSucceeded]);
  useEffect(()=>{void load();return()=>epoch.current.invalidate();},[load]);
  const current=tab==='flag'?flags:settings;
  const writable=(kind:ConfigKind)=>!loading&&!write.busy&&readState[kind]==='ready';
  const visible=useMemo(()=>(current??[]).filter(item=>(item.key+' '+item.description).toLowerCase().includes(search.toLowerCase())),[current,search]);
  return <section><AdminToolbar actions={<><AdminButton busy={loading} disabled={write.busy} onClick={()=>void load()}>刷新配置</AdminButton><AdminButton data-config-new disabled={!writable(tab)} onClick={()=>{if(writable(tab))setEditor({kind:tab});}}>新建配置</AdminButton></>}><h2>平台开关与参数</h2><p>只改现有配置。搜索在已读取的结果里进行，每类最多 100 条。</p></AdminToolbar>
    <div className="admin-module-tabs"><AdminButton variant={tab==='flag'?'primary':'secondary'} aria-pressed={tab==='flag'} onClick={()=>setTab('flag')}>功能开关</AdminButton><AdminButton variant={tab==='setting'?'primary':'secondary'} aria-pressed={tab==='setting'} onClick={()=>setTab('setting')}>系统参数</AdminButton></div>
    <FilterBar label="配置搜索" className="admin-stage-panel" filters={<label>当前列表搜索<FilterSearchInput value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索配置标识或说明"/></label>} />
    {errors&&<AdminErrorState message={errors} retry={()=>void load()} busy={loading||write.busy}/>} {write.success&&<p className="admin-success-message" role="status">{write.success}</p>}
    {readState[tab]!=='ready'&&<p role="status" className="admin-result-caption">{loading?'正在刷新；已有配置暂时只读。':'当前配置快照未确认，成功刷新前不可编辑或新增。'}</p>}
    <div className="admin-stage-panel" aria-busy={loading}>{current===null?loading?<AdminLoading/>:<AdminEmptyState title="尚无成功读取结果"/>:visible.length?<div className="admin-table-scroll"><table className="admin-stage-table" aria-label="配置列表"><thead><tr><th>配置标识</th><th>说明 / 更新</th><th>当前读取值</th><th>操作</th></tr></thead><tbody>{visible.map(item=><tr key={item.key}><td className="admin-mono">{item.key}</td><td>{item.description||'未提供'}<small>{dateText(item.updatedAt)}</small></td><td>{'enabled'in item?<AdminBadge tone={item.enabled?'success':'neutral'}>{item.enabled?'启用':'关闭'}</AdminBadge>:<span className="admin-mono admin-final-excerpt">{JSON.stringify(item.value)}</span>}</td><td><AdminButton data-config-edit={item.key} disabled={!writable(tab)} onClick={()=>{if(writable(tab))setEditor({kind:tab,initial:item});}}>编辑</AdminButton></td></tr>)}</tbody></table></div>:<AdminEmptyState title={readState[tab] === 'ready' ? '没有匹配配置' : '尚无可确认的读取结果'} description={readState[tab] === 'ready' ? '搜索只覆盖已读取的结果；清空搜索词可看全部。' : undefined} />}</div>
    {editor&&<ConfigEditor kind={editor.kind} initial={editor.initial} close={()=>setEditor(null)} busy={write.busy} readOnly={!writable(editor.kind)} save={body=>{if(!writable(editor.kind))return;write.review({path:configPath(editor.kind),method:'PUT',body,before:editor.initial,title:'保存配置',object:String(body.key),impact:'更新这个现有开关/参数及JSON值；具体生效范围以服务端应用该标识的逻辑为准，不增加新功能或权限。',done:async()=>{setEditor(null);await load();}});}}/>}
    {write.confirmation}
  </section>;
}
export function AdminAnnouncementsConfig({mode,request}:{mode:Mode;request:AdminRequest}) {
  return <div className="admin-final-modules">{mode==='announcements'?<AnnouncementsPanel request={request}/>:<ConfigPanel request={request}/>}</div>;
}
