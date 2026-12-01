import './mcj-chat-media.js';
import './mcj-chat-realtime.js';
import './customer-service-v2.css';
import { captureChatScroll, restoreChatScroll, keyboardInsetPx, readVisualViewportBox, applyVisualViewportCss, isChatKeyboardOpen, virtStartIndex } from './scroll-keep.js';

(function(){
  var root=document.getElementById('serviceApp');
  if(!root)return;
  // Login page has its own script; never run SPA paint/remount here.
  if(/\/customer-service\/login/i.test(location.pathname)||window.__MCJCsLoginOnly){
    return;
  }
  var SESSION_KEY='mcjServiceSession';
  var ROUTES={'/customer-service/':'dashboard','/customer-service':'dashboard','/customer-service/login':'login','/customer-service/dashboard':'dashboard','/customer-service/conversations':'conversations','/customer-service/chats':'conversations','/customer-service/orders':'orders','/customer-service/grab-hall':'grabHall','/customer-service/gift-orders':'giftOrders','/customer-service/recharges':'recharges','/customer-service/create-order':'createOrder','/customer-service/compensation':'compensation','/customer-service/reports':'reports','/customer-service/profile':'profile'};
  var NAV=[['dashboard','工作�?,'/customer-service/dashboard'],['conversations','统一会话�?,'/customer-service/conversations'],['orders','订单处理','/customer-service/orders'],['grabHall','抢单大厅','/customer-service/grab-hall'],['giftOrders','礼物审核','/customer-service/gift-orders'],['recharges','充值审�?,'/customer-service/recharges'],['compensation','申请补偿','/customer-service/compensation'],['reports','工资中心','/customer-service/reports'],['createOrder','客服代下�?,'/customer-service/create-order'],['profile','我的资料','/customer-service/profile'],['logout','退出登�?,'logout']];
  var CS_ICO_EMOJI='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="9" cy="10.2" r="1" fill="currentColor"/><circle cx="15" cy="10.2" r="1" fill="currentColor"/><path d="M8.6 14.2c.8 1.2 1.9 1.8 3.4 1.8s2.6-.6 3.4-1.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  var CS_ICO_IMAGE='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="9" cy="10" r="1.3" fill="currentColor"/><path d="M5.2 16.4 9.2 12.8 12.1 15.3 15.1 11.8 18.8 16.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  var CS_ICO_BOLT='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.2 2.8 5.6 13.2h5.2L9.8 21.2 18.6 9.6h-5.2l-.2-6.8z" fill="currentColor"/></svg>';
  var CS_ICO_SEND='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 11.6 19.2 4.8 13.2 19.6 11.2 13.4 4.2 11.6z" fill="currentColor"/></svg>';
  var HIDDEN_MVP_ROUTES={};
  var Auth=window.MCJAuthShell;
  var softRefreshSeq=0;
  var toastTimer=null;
  var COMPOSER_SEL='[data-cs-composer], form[data-send-message] textarea[name="content"], form[data-send-message] input[name="content"]';
  var state={route:'dashboard',session:null,data:null,services:[],servicesError:'',servicesSource:'',createOrderErrors:{bosses:'',companions:'',services:''},loading:false,error:'',notice:'',activeConversation:'',orderFilter:'',convFilter:'waiting',suppressAutoSelect:false,loginError:'',loginBusy:false,loginDraft:{account:'',password:'',remember:false},composerDraft:'',composerDrafts:{},composerFocused:false,sendingChat:false,showConversationList:true,acceptLock:null,readCursors:{},acceptingId:'',clockBusy:false,assignBusy:false,realtimeReady:false,hoursTimer:null,lastPollAt:'',listScrollTop:0,pageScrollTop:0,tableScrollTop:0,tableScrollLeft:0,poolRealtimeBound:false,deskOrderRealtimeBound:false,virtStart:0,attPage:0,csNoticeOpen:false,csNoticeItems:[],csNoticeLoading:false};
  var CONV_ROW_H=92;
  var CONV_OVERSCAN=6;
  var ATT_PAGE_SIZE=10;
  function myServiceId(){
    return String(
      (state.session&&state.session.user&&(state.session.user.id||state.session.user.user_id||state.session.user.uid))||
      (state.data&&state.data.staff&&(state.data.staff.id||state.data.staff.user_id||state.data.staff.uid))||
      ''
    ).trim();
  }
  function healSessionStaff(data){
    var staff=(data&&data.staff)||{};
    var sid=String(staff.id||staff.user_id||'').trim();
    if(!sid||!state.session)return;
    if(!state.session.user)state.session.user={};
    if(!state.session.user.id){
      state.session.user=Object.assign({},state.session.user,{id:sid,name:staff.name||state.session.user.name||''});
      try{
        var raw=JSON.parse(localStorage.getItem(SESSION_KEY)||sessionStorage.getItem(SESSION_KEY)||'null')||state.session;
        raw.user=Object.assign({},raw.user||{},state.session.user);
        localStorage.setItem(SESSION_KEY,JSON.stringify(raw));
        sessionStorage.setItem(SESSION_KEY,JSON.stringify(raw));
      }catch(e){}
    }
  }
  var ENDED_LIST_VISIBLE_MS=72*60*60*1000;
  function isClosedConv(c){
    if(!c)return false;
    var raw=String(c.rawStatus||'').toLowerCase();
    return raw==='closed'||raw==='ended'||c.status==='已结�?;
  }
  function resolveEndedAt(c){
    if(!c)return '';
    return String(c.endedAt||c.closedAt||c.ended_at||c.closed_at||'').trim();
  }
  function isEndedStillVisible(c, nowMs){
    if(!isClosedConv(c))return true;
    var at=resolveEndedAt(c);
    if(!at)return true;
    var t=Date.parse(at);
    if(!Number.isFinite(t))return true;
    return (nowMs!=null?nowMs:Date.now())-t<ENDED_LIST_VISIBLE_MS;
  }
  function pruneHiddenEnded(list){
    var now=Date.now();
    return (list||[]).filter(function(c){return isEndedStillVisible(c,now);});
  }
  function scheduleEndedListPrune(){
    if(window.__MCJCsEndedPruneTimer){
      clearTimeout(window.__MCJCsEndedPruneTimer);
      window.__MCJCsEndedPruneTimer=null;
    }
    var soonest=null;
    var now=Date.now();
    ((state.data&&state.data.conversations)||[]).forEach(function(c){
      if(!isClosedConv(c))return;
      var at=resolveEndedAt(c);
      if(!at)return;
      var t=Date.parse(at);
      if(!Number.isFinite(t))return;
      var hideAt=t+ENDED_LIST_VISIBLE_MS;
      if(hideAt<=now){soonest=0;return;}
      var remain=hideAt-now;
      if(soonest==null||remain<soonest)soonest=remain;
    });
    if(soonest==null)return;
    window.__MCJCsEndedPruneTimer=setTimeout(function(){
      window.__MCJCsEndedPruneTimer=null;
      if(!state.data||!state.data.conversations)return;
      var before=state.data.conversations.length;
      state.data.conversations=pruneHiddenEnded(state.data.conversations);
      if(state.data.conversations.length!==before){
        recomputeSummaryFromConversations();
        if(typeof paint==='function')paint();
      }
      scheduleEndedListPrune();
    }, Math.max(250, Math.min(soonest+50, 60*60*1000)));
  }
  function isLockedByOther(c){
    if(!c||isClosedConv(c))return false;
    if(String(c.rawStatus||'').toLowerCase()==='pending_transfer'||c.status==='待转�?)return false;
    if(c.lockedByOther)return true;
    var myId=myServiceId();
    return !!(c.currentServiceId&&myId&&c.currentServiceId!==myId&&c.currentServiceId!=='local-self');
  }
  function isMineConv(c){
    if(!c||isClosedConv(c))return false;
    if(String(c.rawStatus||'').toLowerCase()==='pending_transfer'||c.status==='待转�?)return false;
    var myId=myServiceId();
    if(!myId)return false;
    return !!(c.currentServiceId&&(c.currentServiceId===myId||c.currentServiceId==='local-self'));
  }
  function lockPanelHtml(conv){
    if(!conv)return '';
    var name=esc(conv.assignedCsName||conv.currentServiceName||'其他客服');
    var at=esc(conv.assignedAt||conv.acceptedAt||'');
    return '<div class="cs-lock-banner" data-cs-lock-panel style="margin:8px 12px;padding:10px 12px;border-radius:10px;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.35);color:#fde68a">'+
      '<strong>只读模式</strong>'+
      '<p style="margin:6px 0 0">该订单正在由�?+name+'】处理中，当前仅可查看�?/p>'+
      (at?'<p style="margin:4px 0 0;opacity:.85;font-size:12px">接待开始：'+at+'</p>':'')+
      '</div>';
  }
  function convBucket(c){
    if(isClosedConv(c))return 'ended';
    if(String(c.rawStatus||'').toLowerCase()==='pending_transfer'||c.status==='待转�?)return 'waiting';
    if(c&&c.currentServiceId)return 'active';
    return 'waiting';
  }
  function filteredConversations(){
    var f=state.convFilter||'waiting';
    var all=pruneHiddenEnded((state.data&&state.data.conversations)||[]);
    if(f==='active'){
      return all.filter(function(c){
        if(isClosedConv(c))return false;
        if(!c.currentServiceId)return false;
        var myId=myServiceId();
        // If session id not healed yet, still show assigned rows (avoid total invisibility).
        if(!myId)return true;
        return isMineConv(c)||isLockedByOther(c);
      });
    }
    if(f==='waiting'){
      return all.filter(function(c){
        if(isClosedConv(c))return false;
        if(!c.currentServiceId)return true;
        // Companion support with peer unread must stay visible somewhere �?if somehow
        // still assigned but user is on 待接�? surface mine with unread briefly.
        var isCompanion=c.conversationType==='companion_support'||(!c.bossId&&c.companionId);
        if(isCompanion&&isMineConv(c)&&Number(c.unread||c.unreadCount||0)>0)return true;
        return false;
      });
    }
    return all.filter(function(c){return convBucket(c)===f});
  }
  function filterCounts(){
    var counts={waiting:0,active:0,ended:0};
    pruneHiddenEnded((state.data&&state.data.conversations)||[]).forEach(function(c){
      if(isClosedConv(c)){counts.ended++;return;}
      if(!c.currentServiceId){counts.waiting++;return;}
      var myId=myServiceId();
      if(!myId||isMineConv(c)||isLockedByOther(c))counts.active++;
    });
    return counts;
  }
  function conversationRows(){
    return (state.data&&state.data.conversations)||[];
  }
  function countLabel(n){
    if(!conversationRows().length&&(state.dataUnavailable||state.error||state.pollError))return '�?;
    if(state.loading&&!conversationRows().length)return '�?;
    return String(n);
  }
  function listEmptyHtml(){
    if(!conversationRows().length&&(state.dataUnavailable||state.error||state.pollError)){
      return '<div class="cs-empty cs-load-error">会话加载失败�?+esc(state.error||state.pollError||'请重�?)+'<button class="cs-btn" type="button" data-retry-conv>重试</button></div>';
    }
    if(state.loading&&!conversationRows().length)return '<div class="cs-empty">正在加载会话�?/div>';
    return '<div class="cs-empty">该分类暂无会�?/div>';
  }
  function threadChromeHtml(activeId,msgCount){
    if(!activeId)return '';
    var meta=(state.threadMeta||{})[activeId]||{};
    var loading=!!(state._msgFlight&&state._msgFlight.id===activeId);
    var html='';
    if(meta.hasMore)html+='<div class="cs-thread-more"><button class="cs-btn" type="button" data-load-older="'+esc(activeId)+'">查看更早消息</button></div>';
    if(!msgCount&&meta.error)html+='<div class="cs-empty cs-load-error">消息加载失败�?+esc(meta.error)+'<button class="cs-btn" type="button" data-retry-thread="'+esc(activeId)+'">重试</button></div>';
    else if(!msgCount&&loading)html+='<div class="cs-empty">正在加载最新消息�?/div>';
    return html;
  }
  function convActivityTime(c){
    // Prefer last message time so mark_read/claim bumps don't pin empty chats above active ones.
    var last=String((c&&c.lastTime)||'');
    var upd=String((c&&c.updatedAt)||'');
    if(last&&upd)return last>=upd?last:upd;
    return last||upd||'';
  }
  function mergeConversationLists(localList, remoteList, incremental){
    var byId={};
    (localList||[]).forEach(function(c){if(c&&c.id)byId[c.id]=c;});
    (remoteList||[]).forEach(function(c){
      if(!c||!c.id)return;
      // Full/top poll must not inflate the pool with noise-unfiltered rows.
      // New sessions arrive via Realtime INSERT (incremental) or bootstrap reload.
      // Always accept companion_support / active peer traffic so companion→CS is never dropped.
      if(!byId[c.id]&&!incremental){
        var isCompanion=c.conversationType==='companion_support'||(!c.bossId&&c.companionId);
        var hasPeerActivity=!!(c.lastMessage||Number(c.unread||c.unreadCount||0)>0);
        var isWaiting=!c.currentServiceId&&!isClosedConv(c);
        if(!(isCompanion||hasPeerActivity||isWaiting))return;
      }
      var prev=byId[c.id]||{};
      var next=Object.assign({},prev,c);
      if(!c.lastMessage&&prev.lastMessage)next.lastMessage=prev.lastMessage;
      if(!c.lastTime&&prev.lastTime)next.lastTime=prev.lastTime;
      // Never let a stale poll wipe a just-claimed / just-ended local state.
      // Only keep optimistic local-self claims; honor remote release / pending_transfer.
      if(prev.currentServiceId&&!c.currentServiceId){
        var remoteTransfer=String(c.rawStatus||'').toLowerCase()==='pending_transfer'||c.status==='待转�?||c.status==='待接�?;
        if(prev.currentServiceId==='local-self'&&!remoteTransfer){
          next.currentServiceId=prev.currentServiceId;
          next.currentServiceName=prev.currentServiceName||next.currentServiceName;
          next.status=prev.status||next.status;
          next.rawStatus=prev.rawStatus||next.rawStatus;
        }
      }
      if(prev.currentServiceId==='local-self'&&c.currentServiceId){
        next.currentServiceId=c.currentServiceId;
      }
      if(prev.currentServiceId==='local-self'&&!c.currentServiceId){
        next.currentServiceId='local-self';
        next.status=prev.status||'正在接待';
        next.rawStatus=prev.rawStatus||'active';
      }
      if(isClosedConv(prev)&&!isClosedConv(next)){
        // Keep optimistic local-ended only when remote looks stale �?not when reopened.
        var localEnd=String(prev.endedAt||prev.closedAt||prev.updatedAt||'');
        var remoteUpd=String(next.updatedAt||next.lastTime||'');
        if(!remoteUpd||(localEnd&&remoteUpd<=localEnd)){
          next.status=prev.status;
          next.rawStatus=prev.rawStatus;
          next.closedAt=prev.closedAt||next.closedAt;
          next.endedAt=prev.endedAt||next.endedAt;
        }
      }
      if(!next.endedAt&&prev.endedAt)next.endedAt=prev.endedAt;
      if(!next.closedAt&&prev.closedAt)next.closedAt=prev.closedAt;
      if(state.readCursors&&state.readCursors[c.id]){
        var at=state.readCursors[c.id];
        if(!next.lastReadAt||String(next.lastReadAt)<String(at))next.lastReadAt=at;
        if(next.lastTime&&String(next.lastTime)<=String(at)){
          next.unread=0;
          next.unreadCount=0;
        }else if((c.unread==null||c.unread==='')&&prev.unread!=null&&Number(prev.unread)===0){
          next.unread=0;
          next.unreadCount=0;
        }
      }else if((c.unread==null||c.unread==='')&&prev.unread!=null){
        next.unread=prev.unread;
        next.unreadCount=prev.unreadCount!=null?prev.unreadCount:prev.unread;
      }
      byId[c.id]=next;
    });
    var merged=pruneHiddenEnded(Object.keys(byId).map(function(k){return byId[k];}));
    merged.sort(function(a,b){
      return convActivityTime(b).localeCompare(convActivityTime(a));
    });
    return merged;
  }
  function totalUnreadCount(){
    return ((state.data&&state.data.conversations)||[]).reduce(function(sum,c){
      if(isClosedConv(c))return sum;
      return sum+(Number(c.unread||c.unreadCount||0)||0);
    },0);
  }
  function recomputeSummaryFromConversations(){
    if(!state.data)return;
    if(!state.data.summary)state.data.summary={};
    if(Array.isArray(state.data.conversations)){
      state.data.conversations=pruneHiddenEnded(state.data.conversations);
    }
    var counts=filterCounts();
    var myId=myServiceId();
    var mine=((state.data.conversations)||[]).filter(function(c){
      return !isClosedConv(c)&&c.currentServiceId&&myId&&c.currentServiceId===myId;
    }).length;
    state.data.summary.waitingConversations=counts.waiting;
    state.data.summary.currentReceptions=mine;
    state.data.summary.unreadMessages=totalUnreadCount();
    scheduleEndedListPrune();
  }
  function syncPoolCounters(){
    recomputeSummaryFromConversations();
    var counts=filterCounts();
    var unread=Number((state.data&&state.data.summary&&state.data.summary.unreadMessages)||0)||0;
    root.querySelectorAll('[data-conv-filter]').forEach(function(btn){
      var f=btn.getAttribute('data-conv-filter');
      var em=btn.querySelector('em');
      if(em&&counts[f]!=null)em.textContent=String(counts[f]);
    });
    root.querySelectorAll('[data-nav-unread]').forEach(function(el){
      if(unread>0){
        el.hidden=false;
        el.textContent=unread>99?'99+':String(unread);
      }else{
        el.hidden=true;
        el.textContent='';
      }
    });
    var mUnread=root.querySelector('[data-metric-unread]');
    if(mUnread)mUnread.textContent=String(unread);
    var mCurrent=root.querySelector('[data-metric-current]');
    if(mCurrent)mCurrent.textContent=String((state.data.summary&&state.data.summary.currentReceptions)||0);
    var mWaiting=root.querySelector('[data-metric-waiting]');
    if(mWaiting)mWaiting.textContent=String((state.data.summary&&state.data.summary.waitingConversations)||0);
    paintWorkQueue();
  }
  function patchDashboardMetrics(){
    syncPoolCounters();
    var s=(state.data&&state.data.summary)||{};
    var map={
      unread:s.unreadMessages,
      current:s.currentReceptions,
      waiting:s.waitingConversations,
      pendingOrders:s.pendingOrders,
      paymentReview:s.paymentReview,
      needsReassign:s.needsReassign
    };
    Object.keys(map).forEach(function(key){
      var el=root.querySelector('[data-metric-'+key+']');
      if(el&&map[key]!=null)el.textContent=String(map[key]);
    });
    var work=(state.data&&state.data.workData)||{};
    var att=work.todayAttendance||{};
    var hoursEl=root.querySelector('[data-live-hours]');
    if(hoursEl)hoursEl.textContent=String(liveTotalHours(att));
  }
  function applyClockResult(res){
    if(!state.data)state.data={};
    if(!state.data.workData)state.data.workData={};
    if(res&&res.attendance){
      state.data.workData.todayAttendance=res.attendance;
      upsertLocalAttendanceRow(res.attendance);
    }
    startHoursTimer();
  }
  function shanghaiNowText(){
    try{
      return new Intl.DateTimeFormat('zh-CN',{
        timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
        hour:'2-digit',minute:'2-digit',hour12:false
      }).format(new Date()).replace(/\//g,'-');
    }catch(e){
      var d=klDate(Date.now());
      return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+' '+klHm(d);
    }
  }
  function shanghaiTodayKey(){
    try{
      return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    }catch(e){
      return new Date().toISOString().slice(0,10);
    }
  }
  function monthAttendanceRows(){
    var rows=((state.data&&state.data.workData&&state.data.workData.attendance&&state.data.workData.attendance.rows)||[]).slice();
    var ym=shanghaiTodayKey().slice(0,7);
    return rows.filter(function(r){
      var d=String(r.reportDate||r.date||'');
      return !d||d.indexOf(ym)===0;
    }).sort(function(a,b){
      return String(b.reportDate||b.date||'').localeCompare(String(a.reportDate||a.date||''));
    });
  }
  function fmtAttDateTime(text,iso){
    var raw=String(text||'').trim();
    if(raw&&/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(raw))return raw.slice(0,16);
    if(iso){
      try{
        var p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(iso));
        var get=function(t){var f=p.find(function(x){return x.type===t});return f?f.value:'';};
        return get('year')+'-'+get('month')+'-'+get('day')+' '+get('hour')+':'+get('minute');
      }catch(e){}
    }
    return raw||'';
  }
  function attRowView(r){
    var date=String(r.reportDate||r.date||'-');
    var backfill=!!r.backfill||/管理员补�?.test(String(r.attendanceStatus||''));
    var inText=r.hideClockIn?'未记�?:(fmtAttDateTime(r.clockInText,r.clockInAt)||'-');
    var outRaw=fmtAttDateTime(r.clockOutText,r.clockOutAt);
    var onDuty=!backfill&&!!(r.clockInAt||r.clockInText)&&!(r.clockOutAt||r.clockOutText);
    var outText=r.hideClockOut?'未记�?:(onDuty?'上班�?:(outRaw||'-'));
    var hours=r.hideClockOut?'未知':(onDuty?'�?:(r.workHours!=null&&r.workHours!==''?String(r.workHours)+' 小时':'-'));
    var status=r.attendanceStatus||(onDuty?'上班�?:(r.clockOutAt?'已下�?:'未打�?));
    return {date:date,inText:inText,outText:outText,hours:hours,status:status,onDuty:onDuty};
  }
  function attendanceHistoryHtml(){
    var all=monthAttendanceRows();
    var page=Math.max(0,Number(state.attPage)||0);
    var totalPages=Math.max(1,Math.ceil(all.length/ATT_PAGE_SIZE)||1);
    if(page>totalPages-1){page=totalPages-1;state.attPage=page;}
    var slice=all.slice(page*ATT_PAGE_SIZE,(page+1)*ATT_PAGE_SIZE);
    var tableRows=slice.length?slice.map(function(r){
      var v=attRowView(r);
      return '<tr data-att-row="'+esc(v.date)+'">'+
        '<td class="cs-att-date">'+esc(v.date)+'</td>'+
        '<td class="cs-att-in">'+esc(v.inText)+'</td>'+
        '<td class="cs-att-out">'+(v.onDuty?'<span class="cs-att-onduty">上班�?/span>':esc(v.outText))+'</td>'+
        '<td class="cs-att-hours">'+esc(v.hours)+'</td>'+
        '<td class="cs-att-status">'+esc(v.status)+'</td>'+
        '</tr>';
    }).join(''):'<tr><td colspan="5" class="cs-att-empty">本月暂无打卡记录</td></tr>';
    var cards=slice.length?slice.map(function(r){
      var v=attRowView(r);
      return '<article class="cs-att-card" data-att-row="'+esc(v.date)+'">'+
        '<div class="cs-att-card-head"><strong>'+esc(v.date)+'</strong><span>'+esc(v.status)+'</span></div>'+
        '<div class="cs-att-card-row"><span>上班时间</span><strong>'+esc(v.inText)+'</strong></div>'+
        '<div class="cs-att-card-row"><span>下班时间</span><strong>'+(v.onDuty?'上班�?:esc(v.outText))+'</strong></div>'+
        '<div class="cs-att-card-row"><span>当日工时</span><strong>'+esc(v.hours)+'</strong></div>'+
        '</article>';
    }).join(''):'<div class="cs-empty">本月暂无打卡记录</div>';
    var pager=all.length>ATT_PAGE_SIZE
      ?('<div class="cs-att-pager">'+
        '<button class="cs-btn" type="button" data-att-page="prev"'+(page<=0?' disabled':'')+'>上一�?/button>'+
        '<span>�?'+(page+1)+' / '+totalPages+' �?· �?'+all.length+' �?/span>'+
        '<button class="cs-btn" type="button" data-att-page="next"'+(page>=totalPages-1?' disabled':'')+'>下一�?/button>'+
        '</div>')
      :(all.length?'<div class="cs-att-pager"><span>�?'+all.length+' 条（本月�?/span></div>':'');
    var inner=all.length
      ?('<div class="cs-att-head"><h3>本月打卡记录</h3><span>�?'+all.length+' �?/span></div>'+
        '<div class="cs-att-wrap">'+
        '<table class="cs-table cs-att-table"><thead><tr><th>日期</th><th>上班时间</th><th>下班时间</th><th>当日工时</th><th>状�?/th></tr></thead>'+
        '<tbody data-att-history-body>'+tableRows+'</tbody></table>'+
        '</div>'+
        '<div class="cs-att-cards" data-att-cards>'+cards+'</div>'+
        pager)
      :'<p class="cs-fold-empty">本月暂无打卡记录</p>';
    var hint=all.length?(state.attOpen?'收起':'查看 >'):'本月暂无打卡记录';
    var opened=!!state.attOpen;
    return '<div class="cs-att-slot cs-att-section">'+
      '<button type="button" class="cs-card cs-metric cs-fold-toggle" data-cs-fold="att" aria-expanded="'+(opened?'true':'false')+'"><span>本月打卡记录</span><em'+(all.length?'':' data-fold-static="1"')+'>'+hint+'</em></button>'+
      '<div class="cs-fold-body" data-cs-fold-body="att"'+(opened?'':' hidden')+'>'+inner+'</div>'+
      '</div>';
  }
  function upsertLocalAttendanceRow(att){
    if(!att)return;
    if(!state.data)state.data={};
    if(!state.data.workData)state.data.workData={};
    if(!state.data.workData.attendance)state.data.workData.attendance={rows:[]};
    var rows=state.data.workData.attendance.rows||[];
    var date=String(att.reportDate||att.date||shanghaiTodayKey());
    var next=Object.assign({},att,{reportDate:date,date:date});
    var idx=rows.findIndex(function(r){return String(r.reportDate||r.date)===date});
    if(idx>=0)rows[idx]=Object.assign({},rows[idx],next);
    else rows.unshift(next);
    state.data.workData.attendance.rows=rows;
    // Rebuild history block if present (keeps pagination + mobile cards in sync).
    var section=root.querySelector('.cs-att-section');
    if(section){
      var wrap=document.createElement('div');
      wrap.innerHTML=attendanceHistoryHtml();
      var fresh=wrap.firstChild;
      if(fresh)section.replaceWith(fresh);
    }
  }
  function clockCanIn(att){
    att=att||{};
    if(att.canClockIn!=null)return !!att.canClockIn;
    // Fallback: after clock-out (or never clocked) allow another in for overtime shifts
    return !att.clockInAt || !!att.clockOutAt;
  }
  function clockCanOut(att){
    att=att||{};
    if(att.canClockOut!=null)return !!att.canClockOut;
    return !!(att.clockInAt&&!att.clockOutAt);
  }
  function liveTotalHours(att){
    att=att||{};
    var sessions=att.sessions||[];
    if(sessions.length){
      var finished=0;
      var openIn='';
      sessions.forEach(function(s){
        if(s.clockOutAt){
          finished+=Number(s.workHours)||((Number(s.durationMinutes)||0)/60);
        }else if(s.clockInAt){
          openIn=s.clockInAt;
        }
      });
      if(openIn){
        var live=(Date.now()-Date.parse(openIn))/3600000;
        return Math.round((finished+Math.max(0,live))*100)/100;
      }
      return Math.round(finished*100)/100;
    }
    if(att.clockInAt&&!att.clockOutAt){
      var base=Number(att.finishedWorkHours);
      if(!Number.isFinite(base))base=0;
      var diff=(Date.now()-Date.parse(att.clockInAt))/3600000;
      return Math.round((base+Math.max(0,diff))*100)/100;
    }
    return att.workHours!=null&&att.workHours!==''?att.workHours:0;
  }
  /** none = 未上�? on = 上班�? done = 今日已下�?(can still start an overtime shift). */
  function clockStateOf(att){
    att=att||{};
    if(clockCanOut(att))return 'on';
    if(Number(att.closedCount||0)>0||att.clockOutAt)return 'done';
    return 'none';
  }
  function clockShortTime(text,iso){
    var full=fmtAttDateTime(text,iso)||'';
    var m=full.match(/(\d{1,2}:\d{2})(?::\d{2})?\s*$/);
    return m?m[1]:full;
  }
  function clockStatusText(att){
    var st=clockStateOf(att);
    if(st==='on')return (att.sessionType==='overtime'||att.sessionType==='night'||att.attendanceStatus==='加班�?)?'加班�?:'上班�?;
    if(st==='done')return '今日已下�?;
    return '未上�?;
  }
  function clockDoneText(att){
    var label=att.attendanceLabel?(' · '+att.attendanceLabel):'';
    return '�?今日已下�?'+(clockShortTime(att.clockInText,att.clockInAt)||'-')+'�?+(clockShortTime(att.clockOutText,att.clockOutAt)||'-')+label;
  }
  function patchClockPanel(att,busy){
    att=att||((state.data&&state.data.workData&&state.data.workData.todayAttendance)||{});
    var st=clockStateOf(att);
    var liveHours=liveTotalHours(att);
    var statusEl=root.querySelector('[data-clock-status]');
    var inEl=root.querySelector('[data-clock-in-at]');
    var outEl=root.querySelector('[data-clock-out-at]');
    var hoursEl=root.querySelector('[data-live-hours]');
    var overtimeEl=root.querySelector('[data-overtime-hours]');
    var labelEl=root.querySelector('[data-clock-label]');
    var doneEl=root.querySelector('[data-clock-done]');
    var btnIn=root.querySelector('[data-clock-in]');
    var btnOut=root.querySelector('[data-clock-out]');
    if(statusEl)statusEl.textContent=clockStatusText(att);
    if(inEl)inEl.textContent=fmtAttDateTime(att.clockInText,att.clockInAt)||'-';
    if(outEl)outEl.textContent=st==='on'?'上班�?:(fmtAttDateTime(att.clockOutText,att.clockOutAt)||'-');
    if(hoursEl)hoursEl.textContent=(liveHours!=null&&liveHours!==''?(liveHours+' 小时'):'-');
    if(overtimeEl)overtimeEl.textContent=(att.overtimeHours!=null?att.overtimeHours:0)+' 小时';
    if(labelEl)labelEl.textContent=att.attendanceLabel||'-';
    if(doneEl){doneEl.hidden=st!=='done';doneEl.textContent=st==='done'?clockDoneText(att):'';}
    if(btnIn){
      btnIn.hidden=st==='on';
      btnIn.disabled=!!busy;
      btnIn.className='cs-btn cs-clock-btn'+(st==='none'?' primary':'');
      btnIn.textContent=busy&&st!=='on'?'处理中�?:(st==='done'?'加班上班':'上班打卡');
    }
    if(btnOut){
      btnOut.hidden=st!=='on';
      btnOut.disabled=!!busy;
      btnOut.textContent=busy&&st==='on'?'处理中�?:'下班打卡';
    }
  }
  function optimisticClockIn(prev){
    prev=prev||{};
    var started=new Date().toISOString();
    var priorClosed=Number(prev.closedCount||0)||(prev.clockOutAt?1:0);
    var finished=Number(prev.workHours)||0;
    if(prev.clockInAt&&!prev.clockOutAt)finished=Number(prev.finishedWorkHours)||0;
    return Object.assign({},prev,{
      reportDate:shanghaiTodayKey(),
      clockInAt:started,
      clockOutAt:'',
      clockInText:shanghaiNowText(),
      clockOutText:'上班�?,
      attendanceStatus:priorClosed>0?'加班�?:'上班�?,
      dutyStatus:'on_duty',
      finishedWorkHours:finished,
      workHours:finished,
      canClockIn:false,
      canClockOut:true,
      clockedIn:true,
      clockedOut:false,
      closedCount:priorClosed,
      sessionType:priorClosed>0?'overtime':'normal',
      isLate:false,
      isAbsent:false
    });
  }
  function optimisticClockOut(prev){
    prev=prev||{};
    var ended=new Date().toISOString();
    var hours=liveTotalHours(Object.assign({},prev,{clockOutAt:''}));
    if(prev.clockInAt){
      var diff=(Date.parse(ended)-Date.parse(prev.clockInAt))/3600000;
      var finished=Number(prev.finishedWorkHours)||0;
      hours=Math.round((finished+Math.max(0,diff))*100)/100;
    }
    return Object.assign({},prev,{
      clockOutAt:ended,
      clockOutText:shanghaiNowText(),
      attendanceStatus:'班次已结束，可再次上�?,
      dutyStatus:'off_duty',
      workHours:hours,
      finishedWorkHours:hours,
      canClockIn:true,
      canClockOut:false,
      clockedIn:false,
      clockedOut:true,
      closedCount:(Number(prev.closedCount)||0)+1
    });
  }
  function apiClock(action){
    var req=api(action,{});
    var timeout=new Promise(function(_,reject){
      setTimeout(function(){
        reject(Object.assign(new Error('网络较慢，正在核对打卡结果�?),{timeout:true,status:408}));
      },12000);
    });
    return Promise.race([req,timeout]);
  }
  function verifyClockAfterTimeout(action,prev){
    return api('bootstrap',{},'GET').then(function(res){
      var att=res&&res.data&&res.data.workData&&res.data.workData.todayAttendance;
      if(!att)return null;
      // Multi-shift: success = now on duty after clock_in, or can clock in again after clock_out
      if(action==='clock_in'&&clockCanOut(att))return att;
      if(action==='clock_out'&&clockCanIn(att)&&!clockCanOut(att))return att;
      return null;
    }).catch(function(){return null;});
  }
  function runClock(action){
    if(state.clockBusy)return;
    var prev=(state.data&&state.data.workData&&state.data.workData.todayAttendance)||{};
    if(action==='clock_in'&&!clockCanIn(prev)){toast('当前已在上班�?);patchClockPanel(prev,false);return;}
    if(action==='clock_out'&&!clockCanOut(prev)){
      toast(clockCanIn(prev)?'请先上班打卡':'请先上班打卡');
      patchClockPanel(prev,false);
      return;
    }
    state.clockBusy=true;
    var optimistic=action==='clock_in'?optimisticClockIn(prev):optimisticClockOut(prev);
    if(!state.data)state.data={};
    if(!state.data.workData)state.data.workData={};
    state.data.workData.todayAttendance=optimistic;
    upsertLocalAttendanceRow(optimistic);
    patchClockPanel(optimistic,true);
    var t0=performance&&performance.now?performance.now():Date.now();
    apiClock(action).then(function(res){
      var ms=Math.round((performance&&performance.now?performance.now():Date.now())-t0);
      if(!res||(!res.attendance&&!res.persisted))throw new Error((res&&res.message)||'打卡未写入数据库');
      applyClockResult(res);
      state.clockBusy=false;
      patchClockPanel(res.attendance||optimistic,false);
      startHoursTimer();
      toast((res.message||'打卡成功')+(res.elapsedMs!=null?(' · '+res.elapsedMs+'ms'):(' · '+ms+'ms')));
      try{console.info('[mcj-clock]',action,'clientMs='+ms,'serverElapsedMs='+(res.elapsedMs||res.totalMs||'-'));}catch(e){}
    }).catch(function(err){
      var finishFail=function(){
        state.clockBusy=false;
        state.data.workData.todayAttendance=prev;
        patchClockPanel(prev,false);
        toast(err.message||'打卡失败');
      };
      if(err&&err.timeout){
        toast('网络较慢，正在核对打卡结果�?);
        verifyClockAfterTimeout(action,prev).then(function(att){
          if(att){
            if(!state.data.workData)state.data.workData={};
            state.data.workData.todayAttendance=att;
            upsertLocalAttendanceRow(att);
            state.clockBusy=false;
            patchClockPanel(att,false);
            startHoursTimer();
            toast(action==='clock_in'?'上班打卡已确�?:'下班打卡已确�?);
            return;
          }
          finishFail();
        });
        return;
      }
      finishFail();
    });
  }
  function startHoursTimer(){
    if(state.hoursTimer){clearInterval(state.hoursTimer);state.hoursTimer=null;}
    var att=(state.data&&state.data.workData&&state.data.workData.todayAttendance)||{};
    if(!clockCanOut(att))return;
    state.hoursTimer=setInterval(function(){
      if(state.route!=='dashboard')return;
      var el=root.querySelector('[data-live-hours]');
      var a=(state.data&&state.data.workData&&state.data.workData.todayAttendance)||{};
      if(!el||!clockCanOut(a))return;
      el.textContent=liveTotalHours(a)+' 小时';
    },30000);
  }
  function virtualListHtml(list,active,data,scrollTop,viewportH){
    var total=list.length;
    if(total<=40){
      return (total?list.map(function(c){return conversationCardHtml(c,active,data)}).join(''):listEmptyHtml());
    }
    var start=virtStartIndex(scrollTop, CONV_ROW_H, CONV_OVERSCAN);
    var visible=Math.ceil((viewportH||600)/CONV_ROW_H)+CONV_OVERSCAN*2;
    var end=Math.min(total,start+visible);
    state.virtStart=start;
    var topPad=start*CONV_ROW_H;
    var bottomPad=Math.max(0,(total-end)*CONV_ROW_H);
    var slice=list.slice(start,end);
    return '<div class="cs-virt-spacer" style="height:'+topPad+'px"></div>'+
      slice.map(function(c){return conversationCardHtml(c,active,data)}).join('')+
      '<div class="cs-virt-spacer" style="height:'+bottomPad+'px"></div>';
  }
  function bindListScroll(listEl){
    var scroller=listEl&&(listEl.querySelector('[data-cs-virt-body]')||listEl);
    if(!scroller||scroller.dataset.virtBound==='1')return;
    scroller.dataset.virtBound='1';
    scroller.addEventListener('scroll',function(){
      if(state._virtPainting)return;
      var y=scroller.scrollTop||0;
      state.listScrollTop=y;
      if(state.route!=='conversations')return;
      var full=filteredConversations();
      if(full.length<=40)return;
      var body=listEl.querySelector('[data-cs-virt-body]');
      if(!body)return;
      var start=virtStartIndex(y, CONV_ROW_H, CONV_OVERSCAN);
      if(start===state.virtStart)return;
      state._virtPainting=true;
      var active=((state.data&&state.data.conversations)||[]).find(function(c){return c.id===state.activeConversation})||null;
      body.innerHTML=virtualListHtml(full,active,state.data||{},y,scroller.clientHeight);
      scroller.scrollTop=y;
      state.listScrollTop=y;
      requestAnimationFrame(function(){
        if(scroller.isConnected!==false)scroller.scrollTop=y;
        state.listScrollTop=scroller.scrollTop||y;
        state._virtPainting=false;
      });
    },{passive:true});
  }
  function bindDeskOrderRealtime(force){
    var RT=window.MCJChatRealtime;
    if(!RT||typeof RT.subscribeDeskOrders!=='function')return;
    var token=(state.session&&state.session.token)||'';
    if(!token)return;
    if(state.deskOrderRealtimeBound&&!force)return;
    state.deskOrderRealtimeBound=true;
    RT.subscribeDeskOrders(token,{
      onChange:function(row){
        if(!row||!row.id||!state.data)return;
        var list=state.data.orders||[];
        var idx=list.findIndex(function(o){return o.id===row.id});
        var patch={
          id:row.id,
          status:row.status||'',
          updatedAt:row.updated_at||new Date().toISOString(),
          companionId:row.companion_id||'',
          customerServiceId:row.customer_service_id||'',
          paidAt:row.paid_at||'',
          orderNo:row.order_no||undefined
        };
        if(idx>=0) list[idx]=Object.assign({},list[idx],patch);
        else list.unshift(Object.assign({id:row.id,createdAt:row.created_at||patch.updatedAt},patch));
        state.data.orders=list;
        if(state.route==='orders'||state.route==='dashboard'||state.route==='grabHall'){
          if(root.querySelector('.cs-table,.cs-order-list,[data-order-id]'))paint();
        }
      },
      onReady:function(){state.deskOrderRealtimeBound=true;state.realtimeReady=true;},
      onError:function(){state.deskOrderRealtimeBound=false;}
    }).catch(function(){state.deskOrderRealtimeBound=false;});
  }
  function bindPoolRealtime(force){
    var RT=window.MCJChatRealtime;
    if(!RT||typeof RT.subscribeConversations!=='function')return;
    var token=(state.session&&state.session.token)||'';
    if(!token)return;
    if(state.poolRealtimeBound&&!force)return;
    // Allow rebind after visibility / channel drop.
    state.poolRealtimeBound=true;
    RT.subscribeConversations(token,{
      onChange:function(row){
        if(!row||!row.id||!state.data)return;
        var list=state.data.conversations||[];
        var idx=list.findIndex(function(c){return c.id===row.id});
        var patch={
          id:row.id,
          currentServiceId:row.customer_service_id||'',
          rawStatus:row.status||'',
          status:(row.status==='closed'||row.status==='ended')?'已结�?:(row.status==='pending_transfer'?'待转�?:(row.customer_service_id?'接待�?:'待接�?)),
          updatedAt:row.updated_at||new Date().toISOString(),
          closedAt:row.closed_at||'',
          endedAt:row.ended_at||row.closed_at||'',
          orderId:row.order_id||'',
          consultType:row.consult_type||undefined
        };
        if(isClosedConv(patch)&&!isEndedStillVisible(patch)){
          if(idx>=0){
            list.splice(idx,1);
            state.data.conversations=list;
            syncPoolCounters();
            if(state.route==='conversations'&&root.querySelector('.cs-chat-layout'))patchConversationMessages();
            else if(state.route==='conversations')paint();
          }
          return;
        }
        if(row.last_read_at)patch.lastReadAt=row.last_read_at;
        if(idx>=0){
          var prev=list[idx];
          // Another CS claimed / ended �?trust realtime row; keep local unread zero if we already read.
          if(state.readCursors&&state.readCursors[row.id]&&!isClosedConv(patch)){
            if(prev.lastTime&&String(prev.lastTime)<=String(state.readCursors[row.id])){
              patch.unread=0;
              patch.unreadCount=0;
            }
          }
          list[idx]=Object.assign({},prev,patch);
        }else{
          list.unshift(Object.assign({bossName:'老板',lastMessage:'',unread:0,unreadCount:0},patch));
        }
        state.data.conversations=list;
        syncPoolCounters();
        if(state.route==='conversations'&&root.querySelector('.cs-chat-layout'))patchConversationMessages();
        else if(state.route==='dashboard')syncPoolCounters();
      },
      onMessage:function(row){
        if(!row||!row.conversation_id||!state.data)return;
        var cid=row.conversation_id;
        var list=state.data.conversations||[];
        var idx=list.findIndex(function(c){return c.id===cid});
        var fromPeer=row.sender_role==='boss'||row.sender_role==='companion';
        if(idx>=0){
          var unread=Number(list[idx].unread||0)||0;
          if(state.activeConversation!==cid&&fromPeer)unread+=1;
          else if(state.activeConversation===cid)unread=0;
          list[idx]=Object.assign({},list[idx],{
            lastMessage:(function(){
              var Media=window.MCJChatMedia;
              if(Media&&Media.isImageMessage({message_type:row.message_type,content:row.content,image_url:row.image_url}))return '[图片]';
              return row.content||list[idx].lastMessage;
            })(),
            lastTime:row.created_at||list[idx].lastTime,
            updatedAt:row.created_at||list[idx].updatedAt,
            unread:unread,
            unreadCount:unread
          });
          // Move bumped conversation toward top.
          var item=list.splice(idx,1)[0];
          list.unshift(item);
          state.data.conversations=list;
          if(fromPeer&&state.route==='conversations'&&!state.activeConversation){
            state.convFilter=convBucket(item);
          }
        }else if(fromPeer||row.sender_role==='customer_service'||row.sender_role==='system'){
          // Companion/boss message for a conversation not yet in local pool �?upsert stub.
          var isCompanion=row.sender_role==='companion';
          var stub={
            id:cid,
            bossName:isCompanion?'陪玩':'老板',
            companionId:isCompanion?(row.sender_id||''):'',
            conversationType:isCompanion?'companion_support':'general_support',
            lastMessage:row.content||'',
            lastTime:row.created_at||new Date().toISOString(),
            updatedAt:row.created_at||new Date().toISOString(),
            unread:state.activeConversation===cid?0:(fromPeer?1:0),
            unreadCount:state.activeConversation===cid?0:(fromPeer?1:0),
            currentServiceId:'',
            currentServiceName:'待接�?,
            status:'待接�?,
            rawStatus:'waiting_service',
            lockedByOther:false
          };
          list.unshift(stub);
          state.data.conversations=list;
          if(fromPeer)toast('新咨询待接待�?+(stub.bossName||'老板'));
          if(fromPeer&&state.route==='conversations'&&!state.activeConversation)state.convFilter='waiting';
          // Hydrate name/assignment from server without wiping composer.
          softRefresh();
        }
        if(state.activeConversation===cid){
          var mappedPool=mapDbMessage(row);
          hydrateIncomingImage(mappedPool).then(function(msg){
            if(!mergeIncomingMessage(msg)){
              // Already present �?still try to patch bubble if signed URL arrived late.
              patchMessageBubble(msg);
              return;
            }
            if(state.route==='conversations'&&root.querySelector('.cs-chat-layout'))patchConversationMessages();
            else if(state.route==='conversations')paint();
          });
        }
        syncPoolCounters();
        if(state.route==='conversations'&&root.querySelector('.cs-chat-layout'))patchConversationMessages();
      },
      onReady:function(){state.poolRealtimeBound=true;state.realtimeReady=true;},
      onError:function(){state.poolRealtimeBound=false;}
    }).catch(function(){state.poolRealtimeBound=false;});
  }
  function activeConversation(){
    var list=(state.data&&state.data.conversations)||[];
    if(!state.activeConversation)return null;
    return list.find(function(c){return c.id===state.activeConversation})||null;
  }
  function composerCanReply(conv){
    if(!conv)return false;
    if(isClosedConv(conv))return false;
    if(isLockedByOther(conv))return false;
    if(state.acceptLock&&state.acceptLock.id===conv.id&&state.acceptLock.until>Date.now())return true;
    var mid=myServiceId();
    if(!mid)return false;
    return !!(conv.currentServiceId&&(conv.currentServiceId===mid||conv.currentServiceId==='local-self'));
  }
  function myServiceName(){
    return String(
      (state.session&&state.session.user&&(state.session.user.name||state.session.user.display_name))||
      (state.data&&state.data.staff&&(state.data.staff.name||state.data.staff.display_name))||
      '客服'
    ).trim()||'客服';
  }
  function isAdminSession(){
    var role=String(
      (state.session&&state.session.user&&state.session.user.role)||
      (state.data&&state.data.staff&&state.data.staff.role)||
      ''
    ).toLowerCase();
    return role==='admin'||role==='super_admin'||role==='finance_admin';
  }
  function canMutateActiveOrder(){
    var active=activeConversation();
    if(!active)return true;
    if(isClosedConv(active))return false;
    if(isLockedByOther(active))return false;
    return composerCanReply(active)||!active.currentServiceId;
  }
  function applyAcceptedLocally(cid, remoteConv){
    if(!cid||!state.data)return;
    remoteConv=remoteConv||{};
    var myId=myServiceId()||String(remoteConv.customer_service_id||remoteConv.currentServiceId||'').trim();
    if(!myId&&state.data.staff)myId=String(state.data.staff.id||state.data.staff.user_id||'').trim();
    var nick=myServiceName();
    if(myId&&state.session){
      if(!state.session.user)state.session.user={};
      if(!state.session.user.id)state.session.user.id=myId;
    }
    state.acceptLock={id:cid,until:Date.now()+60000};
    state.convFilter='active';
    state.activeConversation=cid;
    state.suppressAutoSelect=false;
    if(!state.readCursors)state.readCursors={};
    state.readCursors[cid]=new Date().toISOString();
    var list=state.data.conversations||[];
    var idx=list.findIndex(function(c){return c.id===cid});
    var patch={
      currentServiceId:myId||(idx>=0?list[idx].currentServiceId:''),
      currentServiceName:nick,
      status:'正在接待',
      rawStatus:String(remoteConv.status||(idx>=0&&list[idx].rawStatus)||'active'),
      unread:0,
      unreadCount:0,
      lastReadAt:state.readCursors[cid],
      lastMessage:'客服 '+nick+' 已接待您�?,
      acceptedAt:remoteConv.accepted_at||remoteConv.acceptedAt||new Date().toISOString(),
      updatedAt:new Date().toISOString()
    };
    if(!patch.currentServiceId){
      // Still force out of waiting so counters move even if profile id is momentarily missing.
      patch.currentServiceId='local-self';
    }
    if(idx>=0)list[idx]=Object.assign({},list[idx],patch);
    else list.unshift(Object.assign({id:cid,bossName:'老板'},patch));
    state.data.conversations=list;
    clearUnreadLocally(cid);
    var msgs=state.data.messages||[];
    var already=msgs.some(function(m){
      return m.conversationId===cid&&m.messageType==='system'&&String(m.content||'').indexOf('已接待您')>=0;
    });
    if(!already){
      msgs.push({
        id:'local-accept-'+Date.now(),
        conversationId:cid,
        senderId:myId||'',
        senderRole:'customer_service',
        senderName:nick,
        messageType:'system',
        content:'客服 '+nick+' 已接待您�?,
        createdAt:new Date().toISOString()
      });
      state.data.messages=msgs;
    }
    if(root.querySelector('.cs-chat-layout'))patchConversationMessages();
    else if(state.route==='conversations')paint();
    syncPoolCounters();
    syncComposerEnabled();
  }
  function acceptConversation(cid){
    var id=String(cid||'').trim();
    if(!id)return Promise.reject(new Error('缺少会话 ID'));
    if(state.acceptingId===id)return Promise.resolve();
    state.acceptingId=id;
    // Optimistic move so counters update immediately even if network is slow.
    applyAcceptedLocally(id,{});
    return api('take_conversation',{id:id,conversation_id:id}).then(function(res){
      applyAcceptedLocally(id,res.conversation||{});
      toast(res.message||'已接�?);
      syncComposerEnabled();
      var input=root.querySelector(COMPOSER_SEL);
      if(input){
        input.disabled=false;
        input.readOnly=false;
        input.removeAttribute('readonly');
        input.placeholder='输入消息';
        state.composerFocused=true;
        try{input.focus({preventScroll:true});}catch(err){try{input.focus();}catch(e2){}}
      }
      var hint=root.querySelector('[data-cs-composer-hint]');
      if(hint){hint.hidden=true;hint.textContent='';}
      syncPoolCounters();
    }).catch(function(err){
      // Roll back optimistic claim on failure.
      var list=(state.data&&state.data.conversations)||[];
      var idx=list.findIndex(function(c){return c.id===id});
      if(idx>=0&&list[idx].currentServiceId==='local-self'){
        list[idx]=Object.assign({},list[idx],{currentServiceId:'',currentServiceName:'待接�?,status:'待接�?,rawStatus:'waiting_service'});
        state.convFilter='waiting';
        syncPoolCounters();
        if(root.querySelector('.cs-chat-layout'))patchConversationMessages();
      }
      throw err;
    }).finally(function(){
      if(state.acceptingId===id)state.acceptingId='';
    });
  }
  function receptionBannerHtml(conv){
    if(!conv||isClosedConv(conv))return '';
    var mid=myServiceId();
    if(!conv.currentServiceId||!mid||conv.currentServiceId===mid)return '';
    var name=conv.currentServiceName||'其他客服';
    return '<div class="cs-reception-banner" data-cs-reception-banner role="status">该会话已�?'+esc(name)+' 接待</div>';
  }
  function syncReceptionBanner(conv){
    var html=receptionBannerHtml(conv);
    var existing=root.querySelector('[data-cs-reception-banner]');
    if(html){
      if(existing)existing.outerHTML=html;
      else{
        var msgs=root.querySelector('.cs-chat-messages');
        if(msgs)msgs.insertAdjacentHTML('beforebegin',html);
      }
    }else if(existing)existing.remove();
  }
  function syncKeyboardInset(){
    try{
      var box=readVisualViewportBox(window);
      var ae=document.activeElement;
      var composerActive=!!(ae&&ae.matches&&ae.matches(COMPOSER_SEL));
      var focused=!!(state.composerFocused||composerActive);
      var onChatRoute=state.route==='conversations';
      var hasComposer=!!(root.querySelector&&root.querySelector('.cs-page[data-route="conversations"] .cs-chat-composer'));
      var lock=onChatRoute&&hasComposer;
      // Root fix: iOS often reports inset=0 (innerHeight shrinks with VV). Focus = kb mode.
      var kbOpen=isChatKeyboardOpen({lock:lock,focused:focused,inset:box.inset});
      var tabbar=0;
      if(lock&&!kbOpen){
        try{
          var nav=root.querySelector('.cs-mobile-nav');
          if(nav){
            var disp=window.getComputedStyle(nav).display;
            if(disp&&disp!=='none')tabbar=Math.round(nav.getBoundingClientRect().height||0);
          }
        }catch(e2){}
        if(!tabbar){
          var raw=String(getComputedStyle(document.documentElement).getPropertyValue('--cs-mobile-tabbar')||'').trim();
          var n=parseFloat(raw);
          if(n&&n>0)tabbar=Math.round(n);
        }
      }
      applyVisualViewportCss('cs',box,{
        lock:lock,
        kbOpen:kbOpen,
        lockClass:'cs-chat-lock',
        kbClass:'cs-kb-open',
        shellSelector:'.cs-shell',
        tabbarPx:tabbar
      });
      // Keep legacy alias used by older CSS.
      document.documentElement.style.setProperty('--cs-vv-offset',(box.top||0)+'px');
      var msgs=root.querySelector('.cs-chat-messages');
      if(kbOpen&&msgs){
        // Keyboard open: pin to latest so iOS layout shift doesn't hide the tail.
        try{msgs.scrollTop=msgs.scrollHeight;}catch(e3){}
      }
    }catch(e){}
  }
  function bindKeyboardInset(){
    if(window.__MCJCsKeyboardBound)return;
    window.__MCJCsKeyboardBound=true;
    if(window.visualViewport){
      window.visualViewport.addEventListener('resize',syncKeyboardInset,{passive:true});
      window.visualViewport.addEventListener('scroll',syncKeyboardInset,{passive:true});
    }
    window.addEventListener('resize',syncKeyboardInset,{passive:true});
    window.addEventListener('orientationchange',function(){setTimeout(syncKeyboardInset,120);});
    document.addEventListener('focusin',function(e){
      if(e&&e.target&&e.target.matches&&e.target.matches(COMPOSER_SEL)){
        state.composerFocused=true;
        // Pin shell first, then kill iOS page pan. Order matters �?scrollTo before
        // pin left the chat above the visual viewport (blank screen).
        syncKeyboardInset();
        try{window.scrollTo(0,0);}catch(err){}
        if(typeof requestAnimationFrame==='function'){
          requestAnimationFrame(function(){
            try{window.scrollTo(0,0);}catch(err2){}
            syncKeyboardInset();
          });
        }
      }
    },true);
    document.addEventListener('focusout',function(){
      // Slightly longer than one keyboard-dismiss frame so inset residual can clear.
      setTimeout(function(){
        var ae=document.activeElement;
        if(!(ae&&ae.matches&&ae.matches(COMPOSER_SEL))){
          state.composerFocused=false;
          syncKeyboardInset();
        }
      },180);
    },true);
    syncKeyboardInset();
  }
  function autoResizeComposer(el){
    if(!el||el.tagName!=='TEXTAREA')return;
    el.style.height='auto';
    var cs=window.getComputedStyle(el);
    var line=parseFloat(cs.lineHeight);
    if(!line||line<8)line=22;
    var pad=(parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0);
    var min=Math.round(line+pad);
    var max=Math.round(line*4+pad);
    var next=Math.min(max,Math.max(min,el.scrollHeight));
    el.style.height=next+'px';
    el.style.overflowY=el.scrollHeight>max+1?'auto':'hidden';
  }
  function composerBlockReason(conv){
    if(!conv)return '请先选择会话';
    if(isClosedConv(conv))return '会话已结束，无法继续发�?;
    if(isLockedByOther(conv))return '该订单正在由�?+(conv.assignedCsName||conv.currentServiceName||'其他客服')+'】处理中，当前仅可查看�?;
    var mid=myServiceId();
    if(conv.currentServiceId&&mid&&conv.currentServiceId!==mid&&conv.currentServiceId!=='local-self')return '该订单当前由其他客服负责，你没有操作权限�?;
    if(state.acceptLock&&state.acceptLock.id===conv.id&&state.acceptLock.until>Date.now())return '';
    if(!conv.currentServiceId)return '请先点击「开始接待」后再回�?;
    return '';
  }
  function clearUnreadLocally(cid){
    if(!cid||!state.data)return;
    var list=state.data.conversations||[];
    var idx=list.findIndex(function(c){return c.id===cid});
    var readAt=new Date().toISOString();
    if(!state.readCursors)state.readCursors={};
    state.readCursors[cid]=readAt;
    if(idx>=0){
      list[idx]=Object.assign({},list[idx],{unread:0,unreadCount:0,lastReadAt:readAt});
    }
    (state.data.messages||[]).forEach(function(m){
      if(m.conversationId===cid&&(m.senderRole==='boss'||m.senderRole==='companion')&&!m.readAt)m.readAt=readAt;
    });
    var badge=root.querySelector('[data-conversation="'+cid+'"] .cs-conv-unread');
    if(badge)badge.remove();
    syncPoolCounters();
  }
  function applyReadCursors(remote){
    if(!remote||!state.readCursors)return remote;
    var cursors=state.readCursors;
    (remote.conversations||[]).forEach(function(c){
      var at=cursors[c.id];
      if(!at)return;
      var roles=c.conversationType==='companion_support'?{companion:1}:{boss:1};
      (remote.messages||[]).forEach(function(m){
        if(m.conversationId===c.id&&roles[m.senderRole]&&String(m.createdAt||'')<=String(at)){
          m.readAt=m.readAt||at;
        }
      });
      var newer=(remote.messages||[]).filter(function(m){
        return m.conversationId===c.id&&roles[m.senderRole]&&!m.readAt&&String(m.createdAt||'')>String(at);
      }).length;
      c.unread=newer;
      c.unreadCount=newer;
      c.lastReadAt=c.lastReadAt||at;
    });
    return remote;
  }
  function markConversationRead(cid){
    var id=String(cid||'').trim();
    if(!id)return Promise.resolve();
    var conv=((state.data&&state.data.conversations)||[]).find(function(c){return c.id===id});
    // View-only CS must not clear the assigned CS unread state.
    if(conv&&isLockedByOther(conv))return Promise.resolve();
    clearUnreadLocally(id);
    // Do not softRefresh after read �?stale poll used to restore unread and freeze tab counts.
    syncPoolCounters();
    return api('mark_read',{id:id,conversation_id:id}).then(function(res){
      if(res&&res.skipped)return;
      clearUnreadLocally(id);
      if(res&&(res.last_read_at||(res.conversation&&res.conversation.last_read_at))){
        var at=res.last_read_at||res.conversation.last_read_at;
        if(!state.readCursors)state.readCursors={};
        state.readCursors[id]=at;
        var list=state.data&&state.data.conversations||[];
        var idx=list.findIndex(function(c){return c.id===id});
        if(idx>=0)list[idx]=Object.assign({},list[idx],{lastReadAt:at,unread:0,unreadCount:0});
      }
      syncPoolCounters();
    }).catch(function(err){
      toast((err&&err.message)||'标记已读失败，请刷新重试');
    });
  }
  function mergeIncomingMessage(msg){
    if(!msg||!msg.id||!state.data)return false;
    if(!state.data.messages)state.data.messages=[];
    if(state.data.messages.some(function(m){return m.id===msg.id}))return false;
    // Drop matching optimistic pending/failed of same content (same conversation).
    var cid=String(msg.conversationId||'');
    var content=String(msg.content||'');
    var role=String(msg.senderRole||'').toLowerCase();
    state.data.messages=state.data.messages.filter(function(m){
      if(!(m._pending||m._failed))return true;
      if(String(m.conversationId||'')!==cid)return true;
      if(String(m.content||'')!==content)return true;
      var mr=String(m.senderRole||m.sender_role||'').toLowerCase();
      return !(mr===role||(role==='customer_service'&&(mr==='customer_service'||mr==='service')));
    });
    state.data.messages.push(msg);
    var list=state.data.conversations||[];
    var idx=list.findIndex(function(c){return c.id===msg.conversationId});
    if(idx>=0){
      var bump=msg.senderRole==='boss'||msg.senderRole==='companion';
      var active=state.activeConversation===msg.conversationId;
      var nextUnread=active?0:(Number(list[idx].unread||0)||0)+(bump?1:0);
      list[idx]=Object.assign({},list[idx],{
        lastMessage:(function(){
          var Media=window.MCJChatMedia;
          if(Media&&Media.isImageMessage(msg))return '[图片]';
          return msg.content||list[idx].lastMessage;
        })(),
        lastTime:msg.createdAt||list[idx].lastTime,
        unread:nextUnread,
        unreadCount:nextUnread
      });
      if(active)clearUnreadLocally(msg.conversationId);
      else syncPoolCounters();
    }
    return true;
  }
  function mapDbMessage(row){
    if(!row)return null;
    var Media=window.MCJChatMedia;
    var mapped={
      id:row.id,
      conversationId:row.conversation_id||row.conversationId||'',
      senderId:row.sender_id||row.senderId||'',
      senderRole:row.sender_role||row.senderRole||'',
      senderName:row.senderName||row.sender_name||'',
      content:row.content||'',
      messageType:row.message_type||row.messageType||'text',
      imageUrl:row.imageUrl||row.image_url||'',
      storageRef:row.storageRef||row.storage_ref||'',
      orderId:row.order_id||row.orderId||'',
      createdAt:row.created_at||row.createdAt||'',
      readAt:row.read_at||row.readAt||'',
      sendStatus:row.sendStatus||'sent'
    };
    if(Media&&Media.isImageMessage(mapped)){
      mapped.messageType='image';
      mapped.message_type='image';
      if(!mapped.storageRef&&Media.storageRefOf)mapped.storageRef=Media.storageRefOf(mapped);
      var https=Media.imageUrlOf(mapped);
      if(https){
        mapped.imageUrl=https;
        mapped.content=https;
      }
    }
    return mapped;
  }
  function hydrateIncomingImage(msg){
    if(!msg)return Promise.resolve(msg);
    var Media=window.MCJChatMedia;
    if(!Media||!Media.isImageMessage(msg))return Promise.resolve(msg);
    if(Media.imageUrlOf(msg))return Promise.resolve(msg);
    var token=(state.session&&(state.session.token||state.session.accessToken))||'';
    var cid=msg.conversationId||state.activeConversation||'';
    if(!Media.resolveDisplayImageUrl)return Promise.resolve(msg);
    return Media.resolveDisplayImageUrl(msg,cid,token).then(function(signed){
      if(signed){
        msg.imageUrl=signed;
        msg.image_url=signed;
        msg.content=signed;
        if(!msg.storageRef&&Media.storageRefOf)msg.storageRef=Media.storageRefOf(msg)||msg.storageRef;
      }
      return msg;
    }).catch(function(){return msg;});
  }
  function patchMessageBubble(msg){
    if(!msg||!msg.id)return;
    var box=root.querySelector('.cs-chat-messages');
    if(!box)return;
    var node=box.querySelector('[data-msg-id="'+String(msg.id).replace(/"/g,'')+'"]');
    if(!node)return;
    try{node.outerHTML=messageHtml(msg);}catch(e){}
  }
  function loadActiveConversationMessages(cid, opts){
    opts=opts||{};
    var id=String(cid||state.activeConversation||'').trim();
    if(!id||!state.session||!state.session.token)return Promise.resolve();
    var conv=((state.data&&state.data.conversations)||[]).find(function(c){return c.id===id});
    if(isLockedByOther(conv)){
      if(state.data&&state.data.messages){
        state.data.messages=(state.data.messages||[]).filter(function(m){return m.conversationId!==id});
      }
      if(state.route==='conversations'){
        if(root.querySelector('.cs-chat-layout'))patchConversationMessages();
        else paint();
      }
      return Promise.resolve();
    }
    var meta=(state.threadMeta||{})[id]||{};
    if(!opts.force&&!opts.before&&meta.loaded&&!meta.error)return Promise.resolve();
    if(state._msgFlight&&state._msgFlight.id===id&&state._msgFlight.before===(opts.before||'')&&!opts.force)return state._msgFlight.p;
    var body={id:id,conversation_id:id,limit:40};
    if(opts.before)body.before=opts.before;
    var p=api('list_messages',body).then(function(res){
      var remote=(res.messages||[]);
      if(!state.data)return;
      if(opts.before){
        var byId={};
        (state.data.messages||[]).forEach(function(m){if(m&&m.id)byId[m.id]=m;});
        remote.forEach(function(m){if(m&&m.id&&!byId[m.id])byId[m.id]=m;});
        state.data.messages=Object.keys(byId).map(function(k){return byId[k];});
        state.data.messages.sort(function(a,b){return String(a.createdAt||a.created_at||'').localeCompare(String(b.createdAt||b.created_at||''));});
      }else{
        var others=(state.data.messages||[]).filter(function(m){return m.conversationId!==id||m._pending||m._failed;});
        var pending=others.filter(function(m){return m.conversationId===id;});
        others=others.filter(function(m){return m.conversationId!==id;});
        pending=pending.filter(function(local){
          return !remote.some(function(m){
            return String(m.content||'')===String(local.content||'')&&String(m.senderRole||m.sender_role||'')===String(local.senderRole||local.sender_role||'');
          });
        });
        state.data.messages=others.concat(remote).concat(pending);
      }
      if(!state.threadMeta)state.threadMeta={};
      var oldest=remote.length?String(remote[0].createdAt||remote[0].created_at||''):(meta.oldest||'');
      state.threadMeta[id]={loaded:true,hasMore:!!res.hasMore,oldest:oldest,error:''};
      if(state.route==='conversations'){
        if(root.querySelector('.cs-chat-layout'))patchConversationMessages();
        else paint();
      }
    }).catch(function(err){
      if(err&&err.status===403&&state.data){
        var list=state.data.conversations||[];
        var idx=list.findIndex(function(c){return c.id===id});
        if(idx>=0){
          list[idx]=Object.assign({},list[idx],{
            lockedByOther:true,
            currentServiceName:err.currentServiceName||list[idx].currentServiceName||'其他客服',
            currentServiceId:err.currentServiceId||list[idx].currentServiceId||''
          });
          state.data.conversations=list;
        }
        state.data.messages=(state.data.messages||[]).filter(function(m){return m.conversationId!==id});
        if(state.route==='conversations'){
          if(root.querySelector('.cs-chat-layout'))patchConversationMessages();
          else paint();
        }
      }else{
        if(!state.threadMeta)state.threadMeta={};
        state.threadMeta[id]=Object.assign({},meta,{error:(err&&err.message)||'消息加载失败'});
        if(state.route==='conversations'){
          if(root.querySelector('.cs-chat-layout'))patchConversationMessages();
          else paint();
        }
      }
    }).finally(function(){
      if(state._msgFlight&&state._msgFlight.p===p)state._msgFlight=null;
    });
    state._msgFlight={id:id,before:opts.before||'',p:p};
    return p;
  }
  function bindRealtime(cid){
    var id=String(cid||'').trim();
    var RT=window.MCJChatRealtime;
    if(!RT||!id)return;
    var token=(state.session&&state.session.token)||'';
    // Do not kill pool subscription �?only replace this conversation channel.
    if(typeof RT.unsubscribe==='function')RT.unsubscribe(id);
    RT.subscribeMessages(id,token,function(row){
      var mapped=mapDbMessage(row);
      hydrateIncomingImage(mapped).then(function(msg){
        if(!mergeIncomingMessage(msg)){
          patchMessageBubble(msg);
          return;
        }
        if(state.activeConversation===id){
          clearUnreadLocally(id);
          markConversationRead(id);
        }
        if(state.route==='conversations'&&root.querySelector('.cs-chat-layout'))patchConversationMessages();
        else if(state.route==='conversations')paint();
      });
    }).then(function(){
      state.realtimeReady=true;
    }).catch(function(){
      state.realtimeReady=false;
    });
    bindPoolRealtime();
  }
  function applyEndedLocally(cid){
    if(!cid||!state.data)return;
    var list=state.data.conversations||[];
    var idx=list.findIndex(function(c){return c.id===cid});
    if(idx>=0){
      list[idx]=Object.assign({},list[idx],{
        status:'已结�?,
        rawStatus:'closed',
        unread:0,
        unreadCount:0,
        lastMessage:'客服已结束本次接待�?,
        closedAt:new Date().toISOString(),
        endedAt:new Date().toISOString(),
        closedBy:myServiceId()
      });
    }
    var msgs=state.data.messages||[];
    var already=msgs.some(function(m){
      return m.conversationId===cid&&m.messageType==='system'&&String(m.content||'').indexOf('已结束本次接�?)>=0;
    });
    if(!already){
      msgs.push({
        id:'local-end-'+Date.now(),
        conversationId:cid,
        senderId:myServiceId()||'',
        senderRole:'customer_service',
        senderName:myServiceName(),
        messageType:'system',
        content:'客服已结束本次接待�?,
        createdAt:new Date().toISOString()
      });
      state.data.messages=msgs;
    }
    state.convFilter='ended';
    syncPoolCounters();
    if(state.activeConversation&&root.querySelector('.cs-chat-layout'))patchConversationMessages();
  }
  function saveComposerDraftFor(id){
    if(!id)return;
    captureComposer();
    if(!state.composerDrafts)state.composerDrafts={};
    state.composerDrafts[id]=String(state.composerDraft||'');
  }
  function loadComposerDraftFor(id){
    if(!id){state.composerDraft='';return;}
    if(!state.composerDrafts)state.composerDrafts={};
    state.composerDraft=typeof state.composerDrafts[id]==='string'?state.composerDrafts[id]:'';
  }
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function money(v) {
    if (window.MCJCurrency) return window.MCJCurrency.formatPlain(v);
    var n = Number(v || 0);
    return (Number.isFinite(n) ? n : 0).toFixed(2).replace(/\.00$/, "") + " 猫粮";
  }
  function moneyRate(v, unit) {
    if (window.MCJCurrency) return window.MCJCurrency.formatRate(v, unit || "每单");
    return money(v).replace(/\s*猫粮$/, "") + " 猫粮 / " + (unit || "每单");
  }
  function routeFromPath(pathname){
    var p=String(pathname||location.pathname||'').replace(/\\/g,'/').replace(/\/$/,'')||'/customer-service';
    if(/\/customer-service\/login/i.test(p))return 'login';
    if(p==='/customer-service')p='/customer-service/';
    return ROUTES[p]||'dashboard';
  }
  function route(){
    // Prefer SPA in-memory route so soft refresh / typing never snaps back to 工作�?
    if(state.route&&state.route!=='login')return state.route;
    return routeFromPath(location.pathname);
  }
  function go(path){
    if(isLoginView())captureLoginDraft();
    var raw=String(path||'');
    var hash='';
    var search='';
    var base=raw;
    var hi=base.indexOf('#');
    if(hi>=0){hash=base.slice(hi);base=base.slice(0,hi);}
    var qi=base.indexOf('?');
    if(qi>=0){search=base.slice(qi);base=base.slice(0,qi);}
    var clean=base.replace(/\\/g,'/').replace(/\/$/,'')||'/customer-service';
    // Full navigation only for login page.
    if(/\/customer-service\/login$/i.test(clean)){
      location.assign('/customer-service/login/'+search+hash);
      return;
    }
    // SPA route switch �?keep URL + in-memory route in sync, never hard-jump away from chats while typing.
    // Query (paymentNo) is matched off the path, then put back so a notice opens that recharge row.
    var next=ROUTES[clean]||'dashboard';
    var url=clean+search+hash;
    if(next==='dashboard')url='/customer-service/dashboard/'+search+hash;
    else if(next==='conversations')url='/customer-service/conversations'+search+hash;
    else if(next==='orders')url='/customer-service/orders'+search+hash;
    else if(next==='giftOrders')url='/customer-service/gift-orders'+search+hash;
    else if(next==='recharges')url='/customer-service/recharges'+search+hash;
    else if(next==='profile')url='/customer-service/profile'+search+hash;
    history.pushState(null,'',url);
    state.route=next;
    // Defer remount so the same click cannot "ghost click" 工作�?after buttons regenerate.
    setTimeout(function(){ paint(); }, 0);
  }
  function readSession(){
    if(window.MCJServiceAuth&&typeof window.MCJServiceAuth.hasSession==='function'){
      // Force heal soft/mirror leftovers into mcjServiceSession before reading.
      try{window.MCJServiceAuth.hasSession();}catch(e){}
    }
    try{
      var raw=JSON.parse(localStorage.getItem(SESSION_KEY)||sessionStorage.getItem(SESSION_KEY)||'null');
      if(raw&&(raw.token||raw.accessToken||raw.refreshToken)){
        return {
          token:raw.token||raw.accessToken||'',
          refreshToken:raw.refreshToken||'',
          expiresAt:raw.expiresAt||'',
          user:raw.user||{},
          remember:raw.remember!==false
        };
      }
    }catch(e){}
    return null;
  }
  function saveSession(session,remember){
    if(window.MCJServiceAuth&&typeof window.MCJServiceAuth.saveSession==='function'){
      state.session=window.MCJServiceAuth.saveSession(session,remember!==false);
      return;
    }
    // Always keep a localStorage copy so refresh keeps login.
    localStorage.setItem(SESSION_KEY,JSON.stringify(session));
    sessionStorage.setItem(SESSION_KEY,JSON.stringify(session));
    state.session=session;
  }
  function clearSession(){
    if(window.MCJServiceAuth&&typeof window.MCJServiceAuth.clearSession==='function'){
      window.MCJServiceAuth.clearSession('logout');
    }else{
      localStorage.removeItem(SESSION_KEY);sessionStorage.removeItem(SESSION_KEY);
    }
    state.session=null;state.data=null;state.activeConversation='';
  }
  function token(){
    if(window.MCJServiceAuth&&typeof window.MCJServiceAuth.getAccessToken==='function'){
      return window.MCJServiceAuth.getAccessToken()||'';
    }
    var s=state.session||readSession()||{};
    return s.token||s.accessToken||'';
  }
  function isLoginView(){
    return state.route==='login'||!state.session;
  }
  function captureComposer(){
    var input=root.querySelector(COMPOSER_SEL);
    if(!input)return;
    state.composerDraft=String(input.value||'');
    if(state.activeConversation){
      if(!state.composerDrafts)state.composerDrafts={};
      state.composerDrafts[state.activeConversation]=state.composerDraft;
    }
    state.composerFocused=document.activeElement===input||!!state.composerFocused;
  }
  function restoreComposer(){
    var input=root.querySelector(COMPOSER_SEL);
    if(!input)return;
    if(typeof state.composerDraft==='string')input.value=state.composerDraft;
    autoResizeComposer(input);
    syncComposerEnabled();
    if((state.composerFocused||composerCanReply(activeConversation()))&&!input.disabled){
      try{
        input.focus({preventScroll:true});
        var len=input.value.length;
        input.setSelectionRange(len,len);
      }catch(e){
        try{input.focus();}catch(err){}
      }
    }
  }
  function syncComposerEnabled(){
    // Mobile must never show desktop Enter/Shift+Enter copy; also collapse duplicate composers.
    root.querySelectorAll('.mcj-enter-hint').forEach(function(node){node.remove();});
    var wraps=root.querySelectorAll('[data-cs-composer-wrap]');
    if(wraps.length>1){
      Array.prototype.slice.call(wraps,1).forEach(function(node){node.remove();});
    }
    root.querySelectorAll(COMPOSER_SEL).forEach(function(el){
      var ph=String(el.placeholder||'');
      if(/Enter|Shift\+Enter|换行/.test(ph)) el.placeholder='输入消息';
    });
    var input=root.querySelector(COMPOSER_SEL);
    var sendBtn=root.querySelector('[data-cs-send]');
    var hint=root.querySelector('[data-cs-composer-hint]');
    var conv=activeConversation();
    var can=composerCanReply(conv);
    var reason=composerBlockReason(conv);
    var draft=String((input&&input.value)!=null?(input.value):(state.composerDraft||''));
    var empty=!draft.trim();
    if(input){
      input.disabled=!can;
      input.readOnly=!can;
      if(can)input.removeAttribute('readonly');
      else input.setAttribute('readonly','readonly');
      input.placeholder=can?'输入消息':(reason||'无法回复');
    }
    if(sendBtn){
      sendBtn.disabled=!can||!!state.sendingChat||empty;
      sendBtn.setAttribute('type','button');
    }
    if(hint){
      hint.hidden=can;
      hint.textContent=can?'':reason;
    }
  }
  function captureLoginDraft(){
    var form=root.querySelector('form[data-login]');
    if(!form)return;
    state.loginDraft={
      account:form.elements.account?String(form.elements.account.value||''):'',
      password:form.elements.password?String(form.elements.password.value||''):'',
      remember:!!(form.elements.remember&&form.elements.remember.checked)
    };
  }
  function restoreLoginDraft(){
    var form=root.querySelector('form[data-login]');
    var draft=state.loginDraft||{};
    if(!form)return;
    // Only restore when we actually have a draft. Never wipe live typed values with blanks.
    if(!draft.account&&!draft.password&&!draft.remember)return;
    if(form.elements.account&&draft.account)form.elements.account.value=draft.account;
    if(form.elements.password&&draft.password)form.elements.password.value=draft.password;
    if(form.elements.remember)form.elements.remember.checked=!!draft.remember;
  }
  function updateLoginChrome(){
    var err=root.querySelector('[data-auth-error]');
    if(err)err.textContent=state.loginError||'';
    var btn=root.querySelector('form[data-login] [type="submit"]');
    if(btn){
      btn.disabled=!!state.loginBusy;
      btn.textContent=state.loginBusy?'登录中�?:'登录';
    }
  }
  function toast(msg){
    state.notice=msg||'';
    if(isLoginView()){
      var err=document.querySelector('[data-auth-error]');
      if(err){
        err.textContent=msg||'';
        setTimeout(function(){if(err.textContent===msg){err.textContent='';state.notice='';}},2200);
        return;
      }
      // Login form must never be remounted just to show a toast.
      return;
    }
    // Never remount the shell for toasts �?that destroyed the chat composer mid-typing.
    showToastOverlay(msg||'');
  }
  function showToastOverlay(msg){
    var el=document.getElementById('csToastOverlay');
    if(!el){
      el=document.createElement('div');
      el.id='csToastOverlay';
      el.className='cs-toast show';
      el.setAttribute('role','status');
      document.body.appendChild(el);
    }
    el.className='cs-toast show';
    el.textContent=msg||'';
    if(toastTimer)clearTimeout(toastTimer);
    toastTimer=setTimeout(function(){
      state.notice='';
      if(el&&el.parentNode)el.parentNode.removeChild(el);
      toastTimer=null;
    },2200);
  }
  function apiTimeoutMs(action){
    var a=String(action||'');
    // Prod bootstrap commonly lands ~6�?s; 12s abort caused false "Fetch is aborted" + �?�?
    if(a==='bootstrap'||a==='session_pool')return 45000;
    if(a==='poll_updates')return 20000;
    return 25000;
  }
  function isAbortOrTimeoutErr(err){
    if(!err)return false;
    if(err.name==='AbortError'||err.code==='timeout'||err.timeout)return true;
    var msg=String(err.message||err.name||'');
    return /abort|timeout|超时|Fetch is aborted|The user aborted|signal is aborted/i.test(msg);
  }
  function normalizeApiErr(err){
    if(!isAbortOrTimeoutErr(err))return err;
    var out=Object.assign(new Error('请求超时，请重试'),{
      status:408,
      code:'timeout',
      timeout:true,
      cause:err
    });
    return out;
  }
  function hasUsableDashboardData(data){
    if(!data||data._unavailable)return false;
    return !!(
      (data.orders&&data.orders.length)||
      (data.conversations&&data.conversations.length)||
      (data.bosses&&data.bosses.length)||
      (data.companions&&data.companions.length)
    );
  }
  function api(action,body,method){
    var reloginMsg=(window.MCJServiceAuth&&window.MCJServiceAuth.expiredMessage)||'登录状态已失效，请重新登录';
    function isAuthErr(err){
      if(isAbortOrTimeoutErr(err))return false;
      if(window.MCJServiceAuth&&typeof window.MCJServiceAuth.isAuthUnauthorized==='function'){
        return window.MCJServiceAuth.isAuthUnauthorized(err&&err.status,(err&&err.message)||'',err);
      }
      var st=Number(err&&err.status);
      var msg=String((err&&err.message)||'');
      var code=String((err&&(err.error_code||err.code))||'');
      return st===401||/bad_jwt|invalid jwt|invalid token|malformed jwt|jwt|登录已过期|登录状态已失效|请先登录/i.test(code+' '+msg)||(st===403&&/jwt|token/i.test(code+' '+msg));
    }
    function forceRelogin(){
      clearSession();
      try{alert(reloginMsg);}catch(e){}
      location.replace('/customer-service/login/');
    }
    function doFetch(){
      var opts={method:method||'POST',headers:{'Content-Type':'application/json',Accept:'application/json'}};
      if(token())opts.headers['x-mcj-service-token']=token();
      var ctrl=typeof AbortController!=='undefined'?new AbortController():null;
      var abortTimer=null;
      if(ctrl){
        opts.signal=ctrl.signal;
        abortTimer=setTimeout(function(){try{ctrl.abort()}catch(e){}},apiTimeoutMs(action));
      }
      var req=opts.method==='GET'
        ?fetch('/api/customer-service?action='+encodeURIComponent(action||'bootstrap'),opts).then(parse)
        :(opts.body=JSON.stringify(Object.assign({action:action},body||{})),fetch('/api/customer-service',opts).then(parse));
      return Promise.resolve(req).catch(function(err){
        throw normalizeApiErr(err);
      }).finally(function(){
        if(abortTimer)clearTimeout(abortTimer);
      });
    }
    var ready=window.MCJServiceAuth&&window.MCJServiceAuth.ensureSession
      ?window.MCJServiceAuth.ensureSession().catch(function(){return null;})
      :Promise.resolve();
    // Cap session heal so refresh never hangs forever on "刷新中�?.
    var readyBudget=new Promise(function(resolve){
      setTimeout(function(){resolve(null);},8000);
    });
    return Promise.race([ready,readyBudget]).then(doFetch).catch(function(err){
      err=normalizeApiErr(err);
      if(isAuthErr(err)&&window.MCJServiceAuth&&window.MCJServiceAuth.refreshSession){
        return window.MCJServiceAuth.refreshSession().then(function(){
          state.session=readSession();
          return doFetch().catch(function(err2){
            err2=normalizeApiErr(err2);
            if(isAuthErr(err2)){
              forceRelogin();
              throw Object.assign(new Error(reloginMsg),{status:401,code:'bad_jwt'});
            }
            throw err2;
          });
        }).catch(function(err3){
          if(err3&&err3.code==='bad_jwt')throw err3;
          if(isAbortOrTimeoutErr(err3)||isAbortOrTimeoutErr(err))throw normalizeApiErr(err3||err);
          forceRelogin();
          throw Object.assign(new Error(reloginMsg),{status:401,code:'bad_jwt'});
        });
      }
      throw err;
    });
  }
  function parse(res){return res.text().then(function(text){if(res.status>=500){var busy=new Error('服务暂时繁忙，请稍后重试');busy.status=res.status;throw busy;}var body={};try{body=text?JSON.parse(text):{}}catch(e){var fmt=new Error('接口返回格式错误');fmt.status=res.status;throw fmt;}if(!res.ok||body.ok===false){var err=new Error(body.message||body.msg||('请求失败：HTTP '+res.status));err.status=res.status;err.code=body.code||body.error_code;err.error_code=body.error_code||body.code;err.locked=body.locked;err.currentServiceName=body.currentServiceName;err.currentServiceId=body.currentServiceId;throw err;}return body})}
  function emptyDashboardData(){
    var staff=(state.session&&state.session.user)||{};
    return {staff:staff,summary:{},conversations:[],messages:[],orders:[],bosses:[],companions:[],payrolls:[],orderStatuses:{},_unavailable:true};
  }
  function dataUnavailable(){
    return !!(state.dataUnavailable||(state.data&&state.data._unavailable));
  }
  function dash(v){
    if(dataUnavailable())return '--';
    if(v==null||v==='')return '--';
    return v;
  }
  function moneyOrDash(v){
    if(dataUnavailable())return '--';
    if(v==null||v==='')return '--';
    return money(v);
  }
  function loadServices(){
    return fetch('/api/platform/services?scope=cs',{headers:{Accept:'application/json'}}).then(function(res){
      return res.text().then(function(text){
        var body={};
        try{body=text?JSON.parse(text):{}}catch(e){body={services:[],ok:false,message:'服务列表返回格式错误'}}
        state.services=Array.isArray(body.services)?body.services:[];
        state.servicesSource=body.source||'';
        if(!res.ok||body.ok===false){
          state.servicesError=body.message||('服务列表请求失败：HTTP '+res.status);
        }else if(body.source==='missing_table'){
          state.servicesError=body.message||'services 表未初始化。请�?Supabase SQL Editor 执行 supabase/services.sql�?;
        }else if(!state.services.length){
          state.servicesError=body.message||'暂无服务配置';
        }else{
          state.servicesError='';
        }
        if(!state.createOrderErrors)state.createOrderErrors={bosses:'',companions:'',services:''};
        state.createOrderErrors.services=state.servicesError||'';
      });
    }).catch(function(err){
      state.services=[];
      state.servicesSource='';
      state.servicesError=(err&&err.message)||'服务列表请求失败';
      if(!state.createOrderErrors)state.createOrderErrors={bosses:'',companions:'',services:''};
      state.createOrderErrors.services=state.servicesError;
    });
  }
  // Prefer SPA in-memory route so soft refresh / typing never snaps back to 工作�?
  // Also fix bootstrap summary unread/current from live conversation list.
  function load(){
    if(!state.session||!state.session.token){state.loading=false;paint();return Promise.resolve()}
    state.loading=true;state.error='';state.pollError='';
    state.createOrderErrors={bosses:'',companions:'',services:state.servicesError||''};
    if(!state.data)state.data=emptyDashboardData();
    paint();
    var bootFailed=false;
    var bootMsg='';
    function onBootFail(err){
      bootFailed=true;
      bootMsg=err&&err.message?err.message:'客服端数据读取失�?;
      state.error=bootMsg;
      // Never false-zero the desk on timeout/abort/network blips if we already have data.
      if(hasUsableDashboardData(state.data)||conversationRows().length){
        state.dataUnavailable=false;
        return {data:state.data,ok:false,keep:true};
      }
      state.dataUnavailable=true;
      return {data:emptyDashboardData(),ok:false};
    }
    var boot=(state.route==='conversations'
      ? api('session_pool').then(function(res){
          var pool=(res&&res.data)||{};
          var merged=Object.assign(emptyDashboardData(), state.data||{}, pool);
          delete merged._unavailable;
          state.data=merged;
          state.dataUnavailable=false;
          state.error='';
          healSessionStaff(state.data);
          try{paint();}catch(e){}
          return api('bootstrap',{},'GET');
        })
      : api('bootstrap',{},'GET')
    ).then(function(res){
      state.dataUnavailable=false;
      return res;
    }).catch(onBootFail);
    return Promise.all([boot,loadServices()]).then(function(results){
      var res=results[0]||{};
      var next=res.data||emptyDashboardData();
      if(bootFailed){
        if(res.keep){
          next=state.data||next;
          state.dataUnavailable=false;
        }else{
          next=Object.assign({},next,{_unavailable:true});
          state.dataUnavailable=true;
        }
      }else{
        if(next&&next._unavailable)delete next._unavailable;
        state.dataUnavailable=false;
      }
      if(!next.staff||!next.staff.name){
        next.staff=Object.assign({},(state.session&&state.session.user)||{},next.staff||{});
      }
      if(!next.summary)next.summary={};
      if(next.conversations&&next.conversations.length){
        next.conversations=next.conversations.slice().sort(function(a,b){
          return convActivityTime(b).localeCompare(convActivityTime(a));
        });
      }
      if(next.orders&&next.orders.length){
        next.orders=next.orders.slice().sort(function(a,b){
          var tb=String(b.updatedAt||b.paymentReviewedAt||b.paidAt||b.createdAt||'');
          var ta=String(a.updatedAt||a.paymentReviewedAt||a.paidAt||a.createdAt||'');
          if(tb!==ta) return tb.localeCompare(ta);
          return String(b.createdAt||'').localeCompare(String(a.createdAt||''));
        });
      }
      state.data=next;
      healSessionStaff(next);
      applyReadCursors(state.data);
      recomputeSummaryFromConversations();
      // Keep pinned conversation even if list lags (same sticky rule as softRefresh).
      // Do not clear activeConversation just because the poll payload omitted it.
      if(state.suppressAutoSelect){
        state.activeConversation='';
      }
      if(!state.createOrderErrors)state.createOrderErrors={bosses:'',companions:'',services:''};
      if(bootFailed){
        state.createOrderErrors.bosses='老板列表加载失败�?+bootMsg;
        state.createOrderErrors.companions='陪玩列表加载失败�?+bootMsg;
      }else{
        state.createOrderErrors.bosses='';
        state.createOrderErrors.companions='';
      }
      state.createOrderErrors.services=state.servicesError||'';
    }).catch(function(err){
      state.error=err&&err.message?err.message:'客服端数据读取失�?;
      state.dataUnavailable=true;
      if(!state.data)state.data=emptyDashboardData();
      else state.data=Object.assign({},state.data,{_unavailable:true});
      if(!state.createOrderErrors)state.createOrderErrors={bosses:'',companions:'',services:''};
      state.createOrderErrors.bosses='老板列表加载失败�?+state.error;
      state.createOrderErrors.companions='陪玩列表加载失败�?+state.error;
      state.createOrderErrors.services=state.servicesError||state.error;
    }).finally(function(){state.loading=false;try{paint()}catch(e){paintSafeFallback()}})
  }
  function softRefresh(){
    if(!state.session||!state.session.token)return Promise.resolve();
    var keepRoute=state.route;
    var keepConv=state.activeConversation;
    if(keepRoute==='conversations')captureComposer();
    var seq=++softRefreshSeq;
    // Conversations page: lightweight poll (not full bootstrap) for <5s freshness.
    var poller=api('poll_updates',{conversation_id:keepRoute==='conversations'?(keepConv||''):'',since:state.lastPollAt||''}).catch(function(err){
      state.pollError=(err&&err.message)||'会话刷新失败';
      var st=Number(err&&err.status)||0;
      var msg=String((err&&err.name)||'')+' '+String((err&&err.message)||'');
      if(st>=500||st===0||/超时|繁忙|AbortError|Failed to fetch|格式错误|NetworkError/i.test(msg)){
        window.__MCJCsPollBackoffUntil=Date.now()+30000;
      }
      return null;
    });
    return poller.then(function(res){
      if(seq!==softRefreshSeq)return;
      if(!res){
        if(state.route==='conversations'&&root.querySelector('.cs-chat-layout'))patchConversationMessages();
        return;
      }
      state.pollError='';
      var nowRoute=state.route||keepRoute;
      var remote;
      var isPollPayload=res&&res.data&&(res.data.conversations||res.data.messages||res.data.incremental!=null||res.data.polledAt);
      var isFullBootstrap=res&&res.data&&res.data.workData;
      if((keepRoute==='conversations'||keepRoute==='dashboard'||keepRoute==='orders')&&isPollPayload&&!isFullBootstrap){
        state.lastPollAt=res.data.polledAt||new Date().toISOString();
        var mergedConvs=mergeConversationLists(
          (state.data&&state.data.conversations)||[],
          res.data.conversations||[],
          !!res.data.incremental
        );
        // Preserve workData/staff/summary �?poll_updates never returns them (was wiping punches every 8s).
        remote=Object.assign({},state.data||emptyDashboardData(),{
          conversations:mergedConvs
        });
        // Only merge matching orders from poll; never shrink the full orders list.
        if(res.data.orders&&res.data.orders.length){
          var orderById={};
          (remote.orders||[]).forEach(function(o){if(o&&o.id)orderById[o.id]=o;});
          res.data.orders.forEach(function(o){
            if(!o||!o.id)return;
            var prev=orderById[o.id]||{};
            var next=Object.assign({},prev,o);
            // Keep a usable proof URL when poll re-signs (or briefly fails) for the same receipt.
            var sameReceipt=String(prev.paymentReceiptId||'')&&String(prev.paymentReceiptId||'')===String(o.paymentReceiptId||'');
            if(sameReceipt){
              if(!next.paymentProofUrl&&prev.paymentProofUrl)next.paymentProofUrl=prev.paymentProofUrl;
              else if(prev.paymentProofUrl&&o.paymentProofUrl&&prev.paymentProofUrl!==o.paymentProofUrl){
                // Prefer existing URL to avoid remount churn; lightbox can refresh on demand.
                next.paymentProofUrl=prev.paymentProofUrl;
              }
            }
            orderById[o.id]=next;
          });
          remote.orders=Object.keys(orderById).map(function(k){return orderById[k];}).sort(function(a,b){
            var tb=String(b.updatedAt||b.paymentReviewedAt||b.paidAt||b.createdAt||'');
            var ta=String(a.updatedAt||a.paymentReviewedAt||a.paidAt||a.createdAt||'');
            if(tb!==ta) return tb.localeCompare(ta);
            return String(b.createdAt||'').localeCompare(String(a.createdAt||''));
          });
        }
        var byId={};
        var pendingLocals=[];
        ((state.data&&state.data.messages)||[]).forEach(function(m){
          if(!m)return;
          if(m._pending||m._failed){pendingLocals.push(m);return;}
          if(m.id)byId[m.id]=m;
        });
        (res.data.messages||[]).forEach(function(m){if(m&&m.id)byId[m.id]=Object.assign({},byId[m.id]||{},m);});
        remote.messages=Object.keys(byId).map(function(k){return byId[k];});
        pendingLocals.forEach(function(local){
          var matched=remote.messages.some(function(m){
            return String(m.conversationId||'')===String(local.conversationId||'')&&
              String(m.content||'')===String(local.content||'')&&
              String(m.senderRole||m.sender_role||'').toLowerCase()===String(local.senderRole||local.sender_role||'').toLowerCase();
          });
          if(!matched)remote.messages.push(local);
        });
        remote.messages.sort(function(a,b){
          return String(a.createdAt||'').localeCompare(String(b.createdAt||''));
        });
      }else{
        remote=res.data||state.data||emptyDashboardData();
        if(remote&&!remote.workData&&state.data&&state.data.workData){
          remote=Object.assign({},remote,{
            workData:state.data.workData,
            staff:remote.staff||state.data.staff,
            summary:Object.assign({},state.data.summary||{},remote.summary||{})
          });
        }
        if(remote&&remote.orders&&remote.orders.length){
          remote.orders=remote.orders.slice().sort(function(a,b){
            var tb=String(b.updatedAt||b.paymentReviewedAt||b.paidAt||b.createdAt||'');
            var ta=String(a.updatedAt||a.paymentReviewedAt||a.paidAt||a.createdAt||'');
            if(tb!==ta) return tb.localeCompare(ta);
            return String(b.createdAt||'').localeCompare(String(a.createdAt||''));
          });
        }
      }
      healSessionStaff(remote);
      // Protect just-accepted conversation from a stale poll overwriting the claim.
      if(state.acceptLock&&state.acceptLock.until>Date.now()&&state.data&&state.data.conversations){
        var lockId=state.acceptLock.id;
        var localConv=(state.data.conversations||[]).find(function(c){return c.id===lockId});
        var remoteList=remote.conversations||[];
        var rIdx=remoteList.findIndex(function(c){return c.id===lockId});
        if(localConv&&localConv.currentServiceId&&rIdx>=0){
          if(!remoteList[rIdx].currentServiceId){
            remoteList[rIdx]=Object.assign({},remoteList[rIdx],{
              currentServiceId:localConv.currentServiceId,
              currentServiceName:localConv.currentServiceName,
              status:localConv.status||'正在接待',
              rawStatus:localConv.rawStatus||'active',
              unread:0,
              unreadCount:0
            });
          }else{
            // Keep zeroed unread while lock is warm if remote briefly lags on mark_read.
            remoteList[rIdx]=Object.assign({},remoteList[rIdx],{
              unread:Math.min(Number(remoteList[rIdx].unread||0)||0,Number(localConv.unread||0)||0),
              unreadCount:Math.min(Number(remoteList[rIdx].unreadCount||0)||0,Number(localConv.unreadCount||0)||0)
            });
          }
        }
        if(localConv&&localConv.currentServiceId&&rIdx<0){
          remoteList.unshift(localConv);
          remote.conversations=remoteList;
        }
      }
      applyReadCursors(remote);
      noteIncomingWaiting((state.data&&state.data.conversations)||[], remote.conversations||[]);
      if(state._openConsultId){
        var opened=(remote.conversations||[]).find(function(c){return c&&c.id===state._openConsultId;});
        if(opened){
          state.activeConversation=opened.id;
          state.convFilter=opened.currentServiceId&&isMineConv(opened)?'active':'waiting';
          state.showConversationList=false;
        }
        state._openConsultId='';
      }
      // Keep active conversation history sticky across page polls / route switches.
      if(keepConv&&state.data&&state.data.messages){
        var keepMsgs=(state.data.messages||[]).filter(function(m){return m.conversationId===keepConv});
        var remoteOthers=(remote.messages||[]).filter(function(m){return m.conversationId!==keepConv});
        var byId2={};
        var pending2=[];
        keepMsgs.concat(remoteOthers).concat(remote.messages||[]).forEach(function(m){
          if(!m)return;
          if(m._pending||m._failed){pending2.push(m);return;}
          if(m.id)byId2[m.id]=Object.assign({},byId2[m.id]||{},m);
        });
        remote.messages=Object.keys(byId2).map(function(k){return byId2[k];});
        pending2.forEach(function(local){
          var matched=remote.messages.some(function(m){
            return String(m.conversationId||'')===String(local.conversationId||'')&&
              String(m.content||'')===String(local.content||'');
          });
          if(!matched&&!remote.messages.some(function(m){return m.id===local.id;}))remote.messages.push(local);
        });
        remote.messages.sort(function(a,b){
          return String(a.createdAt||'').localeCompare(String(b.createdAt||''));
        });
      }
      state.data=remote;
      // Keep focus sticky: never jump to conversations[0] on poll/refresh.
      // Prefer the live selection (user may have switched mid-flight) over captured keepConv.
      var liveConv=String(state.activeConversation||keepConv||'').trim();
      if(state.suppressAutoSelect){
        state.activeConversation='';
      }else if(liveConv){
        state.activeConversation=liveConv;
      }else{
        state.activeConversation='';
      }
      if(nowRoute)state.route=nowRoute;
      else if(keepRoute)state.route=keepRoute;
      recomputeSummaryFromConversations();
      // Conversations: always patch in place �?never remount composer on poll / realtime / send refresh.
      if(state.route==='conversations'){
        if(patchConversationMessages()){
          syncPoolCounters();
          return;
        }
      }
      // Dashboard: poll must NOT remount the shell (was causing login/workbench flicker).
      if(state.route==='dashboard'&&isPollPayload&&!isFullBootstrap){
        syncPoolCounters();
        patchDashboardMetrics();
        return;
      }
      // Orders: remount only when payment/status fingerprint changes (ignore rotating signed URLs).
      if(isPollPayload&&!isFullBootstrap&&state.route!=='conversations'&&state.route!=='dashboard'&&state.route!=='orders'){
        syncPoolCounters();
        return;
      }
      if(state.route==='orders'&&isPollPayload&&!isFullBootstrap){
        var sig=(remote.orders||[]).map(function(o){
          return [o.id,o.status,o.paymentReview?1:0,o.paymentReceiptId||'',o.statusText||'',o.grabCount||0,o.companionId||''].join(':');
        }).join('|');
        if(sig===state._ordersPollSig){
          // Still keep latest proof URLs in memory without remounting the page (scroll-safe).
          state.data=remote;
          syncPoolCounters();
          return;
        }
        state._ordersPollSig=sig;
      }
      paint();
      syncPoolCounters();
    }).catch(function(){});
  }
  /** Manual「刷新�? force full bootstrap + active messages, show Loading (never a silent no-op). */
  function hardRefresh(){
    if(!state.session||!state.session.token)return Promise.resolve();
    var keepRoute=state.route;
    var keepConv=state.activeConversation;
    if(keepRoute==='conversations')captureComposer();
    state.refreshing=true;
    softRefreshSeq+=1;
    var seq=++softRefreshSeq;
    setRefreshButtonsBusy(true);
    toast('刷新中�?);
    var safety=setTimeout(function(){
      if(seq!==softRefreshSeq)return;
      state.refreshing=false;
      setRefreshButtonsBusy(false);
    },50000);
    return api('bootstrap',{},'GET').then(function(res){
      if(seq!==softRefreshSeq)return;
      var remote=res.data||state.data||emptyDashboardData();
      if(remote&&remote._unavailable)delete remote._unavailable;
      healSessionStaff(remote);
      applyReadCursors(remote);
      state.data=remote;
      state.dataUnavailable=false;
      state.error='';
      state.lastPollAt=new Date().toISOString();
      if(state.suppressAutoSelect){
        state.activeConversation='';
      }else if(keepConv||state.activeConversation){
        state.activeConversation=String(state.activeConversation||keepConv||'');
      }
      if(keepRoute)state.route=keepRoute;
      recomputeSummaryFromConversations();
      paint();
      syncPoolCounters();
      var activeId=state.activeConversation||'';
      if(activeId&&state.route==='conversations'){
        return loadActiveConversationMessages(activeId,{force:true}).then(function(){
          bindRealtime(activeId);
          if(root.querySelector('.cs-chat-layout'))patchConversationMessages();
        });
      }
      bindPoolRealtime(true);
      bindDeskOrderRealtime(true);
      toast('已刷�?);
    }).catch(function(err){
      // Keep prior orders/conversations �?never paint �?�?on timeout/abort.
      if(hasUsableDashboardData(state.data))state.dataUnavailable=false;
      toast((err&&err.message)||'刷新失败，请重试');
      try{paint();}catch(e){}
    }).finally(function(){
      clearTimeout(safety);
      state.refreshing=false;
      setRefreshButtonsBusy(false);
    });
  }
  function setRefreshButtonsBusy(busy){
    root.querySelectorAll('[data-refresh]').forEach(function(btn){
      if(!btn)return;
      if(busy){
        btn.dataset.idleText=btn.dataset.idleText||btn.textContent||'刷新';
        btn.disabled=true;
        btn.textContent='刷新中�?;
      }else{
        btn.disabled=false;
        btn.textContent=btn.dataset.idleText||'刷新';
      }
    });
  }
  function patchConversationMessages(){
    var layout=root.querySelector('.cs-chat-layout');
    var box=root.querySelector('.cs-chat-messages');
    var listEl=root.querySelector('.cs-chat-list');
    if(!layout||!box)return false;
    var data=state.data||{};
    var list=filteredConversations();
    var all=data.conversations||[];
    var active=all.find(function(c){return c.id===state.activeConversation})||null;
    if(!active){
      return false;
    }
    var msgs=(data.messages||[]).filter(function(m){return active&&m.conversationId===active.id});
    var lockedActive=isLockedByOther(active);
    var snap=null;
    try{snap=captureChatScroll(box);}catch(e){}
    var stick=!!state.chatStickBottom||!!(snap&&snap.near);
    box.innerHTML=threadChromeHtml(active.id,msgs.length)+(lockedActive?lockPanelHtml(active):'')+(msgs.length?msgs.map(messageHtml).join(''):(lockedActive||threadChromeHtml(active.id,msgs.length)?'':'<div class="cs-empty">暂无消息</div>'));
    try{restoreChatScroll(box,snap,stick);}catch(e){}
    if(stick)state.chatStickBottom=false;
    if(listEl){
      var scroller=listEl.querySelector('[data-cs-virt-body]')||listEl;
      var savedScroll=typeof state.listScrollTop==='number'?state.listScrollTop:(scroller.scrollTop||0);
      try{if(scroller.scrollTop)savedScroll=scroller.scrollTop;}catch(e){}
      var counts=filterCounts();
      // Update filter tabs + list body only �?never remount search/head (kills overlap + click steals).
      var tabs=listEl.querySelector('.cs-conv-tabs');
      if(tabs){
        tabs.innerHTML=
          '<button type="button" class="cs-conv-tab'+(state.convFilter==='waiting'?' active':'')+'" data-conv-filter="waiting">待接�?<em>'+countLabel(counts.waiting)+'</em></button>'+
          '<button type="button" class="cs-conv-tab'+(state.convFilter==='active'?' active':'')+'" data-conv-filter="active">接待�?<em>'+countLabel(counts.active)+'</em></button>'+
          '<button type="button" class="cs-conv-tab'+(state.convFilter==='ended'?' active':'')+'" data-conv-filter="ended">已结�?<em>'+countLabel(counts.ended)+'</em></button>';
      }
      var body=listEl.querySelector('[data-cs-virt-body]');
      if(body){
        state._virtPainting=true;
        body.innerHTML=virtualListHtml(list,active,data,savedScroll,body.clientHeight||600);
        try{body.scrollTop=savedScroll;state.listScrollTop=savedScroll;}catch(e){}
        requestAnimationFrame(function(){state._virtPainting=false;});
        bindListScroll(listEl);
      }else{
        var headHtml='<div class="cs-chat-list-head"><strong>会话列表</strong><div class="cs-actions"><button class="cs-btn" type="button" data-refresh>刷新</button><button class="cs-btn cs-list-close" type="button" data-close-conv-list>关闭</button></div></div>'+
          companionContactBarHtml()+
          '<div class="cs-conv-tabs" role="tablist">'+
          '<button type="button" class="cs-conv-tab'+(state.convFilter==='waiting'?' active':'')+'" data-conv-filter="waiting">待接�?<em>'+countLabel(counts.waiting)+'</em></button>'+
          '<button type="button" class="cs-conv-tab'+(state.convFilter==='active'?' active':'')+'" data-conv-filter="active">接待�?<em>'+countLabel(counts.active)+'</em></button>'+
          '<button type="button" class="cs-conv-tab'+(state.convFilter==='ended'?' active':'')+'" data-conv-filter="ended">已结�?<em>'+countLabel(counts.ended)+'</em></button>'+
          '</div>';
        listEl.innerHTML=headHtml+'<div data-cs-virt-body>'+virtualListHtml(list,active,data,savedScroll,560)+'</div>';
        try{
          var body2=listEl.querySelector('[data-cs-virt-body]');
          if(body2)body2.scrollTop=savedScroll;
          state.listScrollTop=savedScroll;
        }catch(e){}
        bindListScroll(listEl);
      }
      listEl.classList.toggle('is-open',!!state.showConversationList);
    }
    var layoutEl=root.querySelector('.cs-chat-layout');
    if(layoutEl)layoutEl.classList.toggle('list-open',!!state.showConversationList);
    // Update reception controls + composer enablement without touching the textarea DOM node value/focus.
    var headEl=root.querySelector('.cs-chat-head');
    if(headEl&&active){
      var takenByOther=isLockedByOther(active);
      var takenByMe=isMineConv(active);
      var titleBox=headEl.querySelector('.cs-chat-head-main > div')||headEl.querySelector('div');
      if(titleBox&&!titleBox.classList.contains('cs-chat-head-main')){
        var isCompActive=active.conversationType==='companion_support'||(!active.bossId&&active.companionId);
        var bossLabel=isCompActive?'':publicBossCode(active);
        var headName=isCompActive
          ? (String(active.bossName||'').replace(/^陪玩\s*·\s*/,'')||'陪玩')
          : sanitizeBossLabel(active.bossName,bossLabel);
        titleBox.innerHTML='<h2>'+esc(isCompActive?('陪玩 · '+headName):headName)+'</h2><p>'+(bossLabel?'编号 '+esc(bossLabel)+' · ':'')+(active.orderNo?'订单 '+esc(active.orderNo)+' · ':'')+esc(active.currentServiceId?(active.currentServiceName||'接待�?):'待接�?)+'</p>';
      }
      var actionBtn=headEl.querySelector('[data-take],[data-end]');
      var isClosed=isClosedConv(active);
      var takeHtml=isClosed
        ?'<button class="cs-btn" type="button" disabled>会话已结�?/button>'+(active.orderId?'<button class="cs-btn" type="button" data-after-sales="'+esc(active.orderId)+'">创建售后会话</button>':'')
        :takenByOther
        ?'<button class="cs-btn" type="button" disabled>只读 · '+esc(active.assignedCsName||active.currentServiceName||'其他客服')+'</button>'+(isAdminSession()?'<button class="cs-btn primary" type="button" data-admin-takeover="'+esc(active.id)+'">管理员接�?/button>':'')
        :(takenByMe
          ?'<span class="cs-chat-head-actions"><button class="cs-btn cs-icon-btn" type="button" data-transfer-cs="'+esc(active.id)+'" title="转交客服">转交</button><button class="cs-btn cs-icon-btn danger" type="button" data-end="'+esc(active.id)+'" title="结束对话">结束</button></span>'
          :(!active.currentServiceId
            ?'<button class="cs-btn primary" type="button" data-take="'+esc(active.id)+'"'+(state.acceptingId===active.id?' disabled data-taking="1"':'')+'>'+(state.acceptingId===active.id?'接待中�?:'开始接�?)+'</button>'
            :''));
      // Remove any stale take/end buttons (avoid 接待+结束接待 both showing).
      headEl.querySelectorAll('[data-take],[data-end],[data-transfer-cs],[data-admin-takeover],[data-after-sales]').forEach(function(btn){btn.remove();});
      var disabledStatus=headEl.querySelectorAll('.cs-chat-head > .cs-btn:not(.cs-back-list)');
      disabledStatus.forEach(function(btn){
        if(!btn.getAttribute('data-take')&&!btn.getAttribute('data-end')&&!btn.getAttribute('data-transfer-cs')&&!btn.getAttribute('data-admin-takeover')&&!btn.getAttribute('data-after-sales')&&/已结束|已由客服|接待|只读|转交|接管|售后|结束对话/.test(btn.textContent||''))btn.remove();
      });
      headEl.insertAdjacentHTML('beforeend',takeHtml);
      syncReceptionBanner(takenByOther?null:active);
      var composerWrap=root.querySelector('[data-cs-composer-wrap]');
      if(composerWrap&&isClosed)composerWrap.remove();
    } else if(headEl&&!active){
      // Return to list empty state handled by paint; patch only when layout exists with active.
    }
    syncComposerEnabled();
    syncPoolCounters();
    // While typing, never overwrite textarea. Otherwise sync from draft map.
    var input=root.querySelector(COMPOSER_SEL);
    if(input){
      if(document.activeElement===input){
        state.composerDraft=String(input.value||'');
        if(state.activeConversation){
          if(!state.composerDrafts)state.composerDrafts={};
          state.composerDrafts[state.activeConversation]=state.composerDraft;
        }
      }else if(typeof state.composerDraft==='string'){
        input.value=state.composerDraft;
      }
    }
    return true;
  }
  function quietRefresh(){
    if(!state.session||!state.session.token||document.hidden||isLoginView())return Promise.resolve();
    if(window.__MCJCsRefreshBusy)return Promise.resolve();
    window.__MCJCsRefreshBusy=true;
    return softRefresh().catch(function(err){
      var st=Number(err&&err.status)||0;
      if(st>=500||/超时|繁忙|AbortError|Failed to fetch/i.test(String((err&&err.message)||''))){
        window.__MCJCsPollBackoffUntil=Date.now()+30000;
      }
      throw err;
    }).then(function(v){
      window.__MCJCsRefreshBusy=false;
      return v;
    },function(err){
      window.__MCJCsRefreshBusy=false;
      throw err;
    });
  }
  function noteIncomingWaiting(prevList, nextList){
    var seen={};
    (prevList||[]).forEach(function(c){if(c&&c.id)seen[c.id]=1;});
    var fresh=(nextList||[]).filter(function(c){
      return c&&c.id&&!seen[c.id]&&!c.currentServiceId&&!isClosedConv(c);
    });
    if(!fresh.length)return;
    var name=fresh[0].bossName||'老板';
    if(state.route==='conversations'&&state.activeConversation===fresh[0].id)return;
    toast('新老板咨询待接待：'+name);
  }
  function openConsultFromQuery(){
    try{
      var id=String(new URLSearchParams(location.search).get('id')||'').trim();
      if(!id||state.route!=='conversations')return;
      state.activeConversation=id;
      state.showConversationList=false;
      state._openConsultId=id;
    }catch(e){}
  }
  function startPoll(){
    startReviewBadgePoll();
    if(window.__MCJCsPoll)return;
    bindPoolRealtime();
    bindDeskOrderRealtime();
    var lastQuietAt=0;
    window.__MCJCsPoll=setInterval(function(){
      if(isLoginView()||document.hidden)return;
      if(Date.now()<Number(window.__MCJCsPollBackoffUntil||0))return;
      var gap=state.realtimeReady?15000:10000;
      var now=Date.now();
      if(now-lastQuietAt<gap)return;
      lastQuietAt=now;
      quietRefresh();
    }, 5000);
    if(!window.__MCJCsVisBound){
      window.__MCJCsVisBound=true;
      window.addEventListener('online',function(){
        if(Date.now()<Number(window.__MCJCsRtBindAt||0)+3000)return;
        window.__MCJCsRtBindAt=Date.now();
        bindPoolRealtime(true);
        bindDeskOrderRealtime(true);
        quietRefresh();
        refreshReviewBadges();
      });
      document.addEventListener('visibilitychange',function(){
        if(document.hidden)return;
        if(!state.session||!state.session.token)return;
        if(Date.now()<Number(window.__MCJCsRtBindAt||0)+3000)return;
        window.__MCJCsRtBindAt=Date.now();
        bindPoolRealtime(true);
        bindDeskOrderRealtime(true);
        if(state.activeConversation)bindRealtime(state.activeConversation);
        quietRefresh();
        refreshReviewBadges();
      });
    }
    if(!window.__MCJCsAuthRtBound && window.MCJServiceAuth && typeof window.MCJServiceAuth.onAuthStateChange==='function'){
      window.__MCJCsAuthRtBound=true;
      window.MCJServiceAuth.onAuthStateChange(function(evt, session){
        if(!session||!session.token)return;
        state.session=session;
        var RT=window.MCJChatRealtime;
        if(RT&&typeof RT.reconnect==='function'){
          RT.reconnect(session.token).catch(function(){});
        }
        state.poolRealtimeBound=false;
        state.deskOrderRealtimeBound=false;
        bindPoolRealtime(true);
        bindDeskOrderRealtime(true);
        if(state.activeConversation)bindRealtime(state.activeConversation);
      });
    }
  }
  var MOBILE_PRIMARY=['dashboard','conversations','orders','reports'];
  var MOBILE_SHORT={dashboard:'工作�?,conversations:'会话',orders:'订单',grabHall:'抢单',reports:'工资'};
  function navButton(item, unread, label){
    if(!item)return '';
    if(item[0]==='logout')return '<button type="button" data-logout>'+item[1]+'</button>';
    var badge=item[0]==='conversations'?('<b class="cs-nav-unread" data-nav-unread'+(unread?'':' hidden')+'>'+(unread>99?'99+':String(unread||''))+'</b>'):reviewBadgeHtml(item[0]);
    return '<button type="button" class="'+(state.route===item[0]?'active':'')+'" data-route="'+item[2]+'">'+(label||item[1])+badge+'</button>';
  }
  function sideNavHtml(unread){
    return '<nav class="cs-nav">'+NAV.map(function(item){return navButton(item, unread);}).join('')+'</nav>';
  }
  function mobileNavHtml(unread){
    var primary=MOBILE_PRIMARY.map(function(id){
      var item=NAV.filter(function(n){return n[0]===id;})[0];
      return navButton(item, unread, MOBILE_SHORT[id]);
    }).join('');
    var moreActive=MOBILE_PRIMARY.indexOf(state.route)<0;
    var rest=NAV.filter(function(item){return MOBILE_PRIMARY.indexOf(item[0])<0;}).map(function(item){return navButton(item, unread);}).join('');
    return '<nav class="cs-mobile-nav" aria-label="客服导航">'+primary+'<button type="button" data-cs-more class="'+(moreActive?'active':'')+'">更多</button></nav>'+
      '<div class="cs-more-sheet" data-cs-more-sheet hidden><div class="cs-more-panel" role="dialog" aria-label="更多功能"><div class="cs-more-head"><strong>更多</strong><button type="button" class="cs-btn ghost" data-cs-more-close>关闭</button></div><div class="cs-more-list">'+rest+'</div></div></div>';
  }
  function looksLikeUuid(v){
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v||'').trim());
  }
  function personLabel(name,id){
    var n=String(name||'').trim();
    if(n&&!looksLikeUuid(n))return n;
    return id?'已删除账�?:'未知用户';
  }
  function giftLabel(name){
    var n=String(name||'').trim();
    if(n&&!looksLikeUuid(n))return n;
    return '未知礼物';
  }
  function orderNoLabel(o){
    var n=String((o&&(o.orderNo||o.order_no))||'').trim();
    if(n&&!looksLikeUuid(n))return n;
    return '礼物订单';
  }
  function csNoticeBellHtml(){
    var n=Number((window.__MCJ_BADGE_COUNT!=null?window.__MCJ_BADGE_COUNT:0))||0;
    var inner=(window.MCJBell&&typeof MCJBell.inner==='function')?MCJBell.inner(n):('<span data-mcj-badge-count'+(n?'':' hidden')+'>'+(n>99?'99+':(n||''))+'</span>');
    if(window.MCJBell&&typeof MCJBell.ensureCss==='function')MCJBell.ensureCss();
    var expanded = state.csNoticeOpen ? "true" : "false";
    var label = n ? ("通知 " + n) : "通知";
    return '<button type="button" class="mcj-bell" data-cs-notices data-mcj-badge-bell="1" aria-label="'+label+'" aria-expanded="'+expanded+'">'+inner+'</button>';
  }
  function csNoticeHref(item){
    var href=String((item&&(item.url||item.href))||'').trim();
    if(href.charAt(0)==='/'&&href.charAt(1)!=='/'&&href.indexOf('/customer-service/')===0)return href;
    var kind=String((item&&(item.category||item.type||item.kind))||'').toLowerCase();
    if(kind==='gift'||kind==='gift_proof')return '/customer-service/gift-orders';
    if(kind==='recharge'||kind==='recharge_proof')return '/customer-service/recharges';
    if(kind==='consult'||kind==='cs_consult'||kind==='chat')return '/customer-service/conversations';
    return '';
  }
  function paintCsNoticeList(){
    var list=document.querySelector('#csNoticeSheet [data-cs-notice-list]');
    if(!list)return;
    if(state.csNoticeLoading&&!(state.csNoticeItems||[]).length){
      list.innerHTML='<div class="cs-notice-empty">正在读取通知�?/div>';
      return;
    }
    var items=state.csNoticeItems||[];
    if(!items.length){
      list.innerHTML='<div class="cs-notice-empty">暂无通知</div>';
      return;
    }
    list.innerHTML=items.map(function(n){
      var when=fmtOrderDateTime(n.createdAt||n.at||n.readAt||'');
      var unread=!n.isRead&&!n.readAt;
      return '<button type="button" class="cs-notice-item'+(unread?'':' is-read')+'" data-cs-notice-id="'+esc(n.id||'')+'" data-cs-notice-href="'+esc(csNoticeHref(n))+'">'+
        (unread?'<i class="cs-notice-dot" aria-hidden="true"></i>':'')+
        '<strong>'+esc(n.title||'通知')+(unread?' · 未读':'')+'</strong>'+
        '<span>'+esc(n.body||'')+'</span>'+
        '<small>'+esc(when||'')+'</small></button>';
    }).join('');
  }
  function ensureCsNoticeSheet(){
    var sheet=document.getElementById('csNoticeSheet');
    if(sheet)return sheet;
    sheet=document.createElement('div');
    sheet.id='csNoticeSheet';
    sheet.hidden=true;
    sheet.innerHTML='<div class="cs-notice-backdrop" data-cs-notice-close></div>'+
      '<section class="cs-notice-panel" role="dialog" aria-modal="true" aria-label="通知">'+
      '<div class="cs-notice-tools"><strong>通知</strong><div class="cs-notice-tool-btns">'+
      '<button type="button" class="cs-btn ghost" data-cs-notice-read-all>全部已读</button>'+
      '<button type="button" class="cs-btn ghost" data-cs-notice-close>关闭</button></div></div>'+
      '<div class="cs-notice-list" data-cs-notice-list>加载中�?/div></section>';
    document.body.appendChild(sheet);
    return sheet;
  }
  function closeCsNotices(){
    state.csNoticeOpen=false;
    var sheet=document.getElementById('csNoticeSheet');
    if(sheet)sheet.hidden=true;
    Array.prototype.forEach.call(document.querySelectorAll('[data-cs-notices]'),function(btn){
      btn.setAttribute('aria-expanded','false');
    });
  }
  function fetchCsNoticeInbox(){
    var tok=token();
    if(!tok)return Promise.resolve([]);
    return fetch('/api/notifications?action=inbox&category=all',{
      cache:'no-store',
      headers:{Accept:'application/json',Authorization:'Bearer '+tok}
    }).then(function(res){return res.json().then(function(body){return {res:res,body:body};});}).then(function(pack){
      var body=pack.body||{};
      if(!pack.res.ok||body.ok===false)throw new Error(body.message||'通知加载失败');
      var items=Array.isArray(body.items)?body.items:[];
      state.csNoticeItems=items;
      if(window.MCJAppBadge&&typeof window.MCJAppBadge.refreshUnreadCount==='function'){
        window.MCJAppBadge.refreshUnreadCount();
      }else if(body.unread_count!=null||body.unreadCount!=null){
        var raw=body.unread_count!=null?body.unread_count:body.unreadCount;
        window.__MCJ_BADGE_COUNT=Number(raw)||0;
        document.querySelectorAll('[data-mcj-badge-count]').forEach(function(el){
          var n=window.__MCJ_BADGE_COUNT;
          el.textContent=n>99?'99+':(n?String(n):'');
          el.hidden=n<=0;
        });
      }
      paintCsNoticeList();
      return items;
    });
  }
  function openCsNotices(){
    state.csNoticeOpen=true;
    var sheet=ensureCsNoticeSheet();
    sheet.hidden=false;
    Array.prototype.forEach.call(document.querySelectorAll('[data-cs-notices]'),function(btn){
      btn.setAttribute('aria-expanded','true');
    });
    state.csNoticeLoading=true;
    paintCsNoticeList();
    fetchCsNoticeInbox().catch(function(err){
      var list=document.querySelector('#csNoticeSheet [data-cs-notice-list]');
      if(list)list.innerHTML='<div class="cs-notice-empty">'+esc((err&&err.message)||'通知暂时无法加载')+'</div>';
    }).then(function(){state.csNoticeLoading=false;});
  }
  function restoreCsNoticeChrome(){
    if(!state.csNoticeOpen)return;
    ensureCsNoticeSheet().hidden=false;
    paintCsNoticeList();
  }
  function notifyApi(action,payload){
    var tok=token();
    return fetch('/api/notifications',{
      method:'POST',
      cache:'no-store',
      headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+tok},
      body:JSON.stringify(Object.assign({action:action},payload||{}))
    }).then(function(res){return res.json().then(function(body){if(!res.ok||body.ok===false)throw new Error(body.message||'已读状态写入失�?);return body;});});
  }
  function paintSafeFallback(){
    try{
      var staff=(state.data&&state.data.staff)||(state.session&&state.session.user)||{};
      root.innerHTML='<div class="cs-shell"><aside class="cs-side"><div class="cs-brand"><strong>MEOW CUI JIAO</strong><span>Customer Service</span></div>'+sideNavHtml(0)+'</aside><section class="cs-main"><header class="cs-top"><div><h1>客服工作�?/h1><p>数据加载异常时仍保留工作台框架�?/p></div><div class="cs-account">'+csNoticeBellHtml()+'<span>'+esc(staff.name||staff.email||'客服')+'</span></div></header><main class="cs-page">'+dashboardHtml()+'</main></section>'+mobileNavHtml(0)+'</div>';
    }catch(e){
      root.textContent='客服工作台加载失败，请刷新页面�?;
    }
  }
  function init(){
    try{
      var start=function(){
        state.session=readSession();
        state.route=routeFromPath(location.pathname);
        openConsultFromQuery();
        if(!state.session&&state.route!=='login'){
          if(/\/customer-service\/login/i.test(location.pathname)){
            state.route='login';
            paint();
            return;
          }
          // Always leave empty shell for login �?do not trust cross-role shared tokens alone.
          if(window.MCJServiceAuth&&window.MCJServiceAuth.redirectToLogin){
            window.MCJServiceAuth.redirectToLogin(location.pathname+location.search+location.hash);
          }else{
            location.replace('/customer-service/login/');
          }
          return;
        }
        if(state.session&&state.route==='login'){
          location.replace('/customer-service/dashboard/');
          return;
        }
        if(state.session){
          state.data=state.data||emptyDashboardData();
          state.loading=false;
          paint();
          load().then(function(){
            startPoll();
            maybePromptCsWebPush();
          }).catch(function(){state.loading=false;paint()});
        }else{
          paint();
        }
      };
      if(window.MCJServiceAuth&&typeof window.MCJServiceAuth.ensureSession==='function'){
        window.MCJServiceAuth.ensureSession().then(start).catch(start);
      }else{
        start();
      }
    }catch(e){
      paintSafeFallback();
    }
  }
  window.addEventListener('popstate',function(){
    // Never remount the login form on history changes �?that wiped typed values.
    if(!state.session||routeFromPath(location.pathname)==='login'){
      state.route='login';
      updateLoginChrome();
      return;
    }
    state.route=routeFromPath(location.pathname);
    paint();
  });
  function capturePageScroll(){
    try{
      var page=root.querySelector('.cs-page');
      var wrap=root.querySelector('.cs-table-wrap');
      if(page)state.pageScrollTop=page.scrollTop||0;
      if(wrap){
        state.tableScrollTop=wrap.scrollTop||0;
        state.tableScrollLeft=wrap.scrollLeft||0;
      }
    }catch(e){}
  }
  function restorePageScroll(){
    try{
      var page=root.querySelector('.cs-page');
      var wrap=root.querySelector('.cs-table-wrap');
      if(page&&typeof state.pageScrollTop==='number')page.scrollTop=state.pageScrollTop;
      if(wrap){
        if(typeof state.tableScrollTop==='number')wrap.scrollTop=state.tableScrollTop;
        if(typeof state.tableScrollLeft==='number')wrap.scrollLeft=state.tableScrollLeft;
      }
    }catch(e){}
  }
  function paint(){
    try{
      // Do NOT re-read URL into state.route here �?that snapped 统一会话�?back to 工作�?
      if(state.route==='conversations')captureComposer();
      if(state.route==='login'||!state.session){
        ensureLoginMounted();
        return;
      }
      if(!state.data)state.data=emptyDashboardData();
      capturePageScroll();
      renderShell();
      restorePageScroll();
      restoreCsNoticeChrome();
      syncPoolCounters();
      if(state.route==='conversations'){
        restoreComposer();
        var listEl=root.querySelector('.cs-chat-list');
        if(listEl){
          try{listEl.scrollTop=state.listScrollTop||0;}catch(e){}
          bindListScroll(listEl);
        }
        bindPoolRealtime();
      }
      if(state.route==='dashboard')startHoursTimer();
      if(state.route==='profile')mountCsWebPushSettings();
      syncKeyboardInset();
    }catch(e){
      paintSafeFallback();
    }
  }
  function noticeHtml(){return state.notice?'<div class="cs-toast show">'+esc(state.notice)+'</div>':''}
  function ensureLoginMounted(){
    var existing=root.querySelector('form[data-login]');
    if(existing){
      updateLoginChrome();
      return;
    }
    renderLogin();
  }
  function renderLogin(){
    // Never remount over an existing login form �?that wiped typed values.
    if(root.querySelector('form[data-login]')){
      restoreLoginDraft();
      updateLoginChrome();
      return;
    }
    captureLoginDraft();
    var header=Auth&&Auth.brandHeader?Auth.brandHeader('客服端登�?,'使用后台创建的客服账号登�?):'<h1 class="mcj-auth-title">客服端登�?/h1><p class="mcj-auth-desc">使用后台创建的客服账号登�?/p>';
    var pwd=Auth&&Auth.passwordField?Auth.passwordField('password','密码'):'<label class="mcj-auth-field">密码<div class="mcj-auth-password password-field"><input name="password" type="password" autocomplete="current-password" required><button class="mcj-auth-eye" type="button" tabindex="-1" data-toggle-password aria-label="显示或隐藏密�?>显示</button></div></label>';
    root.innerHTML=
      '<main class="mcj-auth-page">'+
      '<section class="mcj-auth-card">'+header+
      '<form class="mcj-auth-form" data-login autocomplete="on">'+
      '<label class="mcj-auth-field">邮箱<input name="account" type="email" inputmode="email" autocomplete="email" required placeholder="请输入客服邮�?></label>'+
      pwd+
      '<label class="mcj-auth-check"><input name="remember" type="checkbox" checked> 记住登录</label>'+
      '<button class="mcj-auth-btn primary" type="submit"'+(state.loginBusy?' disabled':'')+'>'+(state.loginBusy?'登录中�?:'登录')+'</button>'+
      '<p class="mcj-auth-error" data-auth-error>'+esc(state.loginError||'')+'</p>'+
      '<p class="mcj-auth-note">客服账号由管理员创建，停用账号无法登录。本页面不提供注册入口�?/p>'+
      '</form></section></main>';
    restoreLoginDraft();
    updateLoginChrome();
    if(!window.__MCJCsAuthTogglesBound){
      window.__MCJCsAuthTogglesBound=true;
      root.addEventListener('click',function(e){
        var btn=e.target.closest('[data-toggle-password]');
        if(!btn)return;
        e.preventDefault();
        var wrap=btn.closest('.mcj-auth-password,.password-field')||btn.parentElement;
        var input=wrap&&wrap.querySelector('input');
        if(!input)return;
        captureLoginDraft();
        var value=input.value;
        var show=input.type==='password';
        input.type=show?'text':'password';
        input.value=value;
        if(state.loginDraft)state.loginDraft.password=value;
        btn.textContent=show?'隐藏':'显示';
      });
    }
  }
  function workCount(n){n=Number(n||0)||0;return n>99?'99+':String(n)}
  function paintWorkQueue(){
    var waiting=Number((state.data&&state.data.summary&&state.data.summary.waitingConversations)||0)||0;
    var map={waiting:waiting,recharges:Number(reviewBadges.recharges||0)||0,giftOrders:Number(reviewBadges.giftOrders||0)||0};
    root.querySelectorAll('[data-work-count]').forEach(function(el){
      var key=el.getAttribute('data-work-count');
      var n=map[key]||0;
      el.textContent=workCount(n);
      var chip=el.closest('[data-work-chip]');
      if(chip)chip.classList.toggle('is-hot',n>0);
    });
  }
  function workQueueHtml(){
    var waiting=Number((state.data&&state.data.summary&&state.data.summary.waitingConversations)||0)||0;
    var recharge=Number(reviewBadges.recharges||0)||0;
    var gift=Number(reviewBadges.giftOrders||0)||0;
    function chip(route,label,n,key,extra){
      return '<button type="button" class="cs-work-chip'+(n>0?' is-hot':'')+'" data-work-chip="'+key+'" data-route="'+route+'"'+(extra||'')+'><span>'+label+'</span><b data-work-count="'+key+'">'+workCount(n)+'</b></button>';
    }
    return '<div class="cs-work-queue" data-work-queue>'+
      chip('/customer-service/conversations','待接待老板',waiting,'waiting',' data-conv-filter="waiting"')+
      chip('/customer-service/recharges','待审核充�?,recharge,'recharges','')+
      chip('/customer-service/gift-orders','待审核礼�?,gift,'giftOrders','')+
      '</div>';
  }
  function title(){return ({dashboard:'客服工作�?,conversations:'统一会话�?,orders:'订单处理',grabHall:'抢单大厅',giftOrders:'礼物审核',recharges:'充值审�?,createOrder:'客服代下�?,compensation:'申请补偿',reports:'工资中心',profile:'我的资料'})[state.route]||'客服�?}
  function renderShell(){
    var staff=(state.data&&state.data.staff)||(state.session&&state.session.user)||{};
    recomputeSummaryFromConversations();
    var unread=Number((state.data&&state.data.summary&&state.data.summary.unreadMessages)||0)||0;
    root.innerHTML='<div class="cs-shell"><aside class="cs-side"><div class="cs-brand"><strong>MEOW CUI JIAO</strong><span>Customer Service</span></div>'+sideNavHtml(unread)+'</aside><section class="cs-main"><header class="cs-top"><div><h1>'+title()+'</h1><p>'+esc(staff.name||staff.email||'客服')+'</p></div><div class="cs-account">'+csNoticeBellHtml()+'<span>'+esc(staff.name||staff.email||'客服')+'</span></div></header><main class="cs-page" data-route="'+esc(state.route||'dashboard')+'">'+pageHtml()+'</main></section>'+mobileNavHtml(unread)+'</div>'+noticeHtml();
  }
  function maintenanceHtml(name){return '<div class="cs-page-head"><div><h2>'+esc(name||'模块已合�?)+'</h2><p>该模块已合并到工作台其他页面，请返回工作台继续处理会话与订单�?/p></div><button class="cs-btn primary" type="button" data-route="/customer-service/dashboard">返回工作�?/button></div>'}
  function pageHtml(){
    var note='';
    if(state.loading)note+='<div class="cs-empty" style="padding:16px">正在读取真实数据...</div>';
    // create-order: never show page-level "部分数据暂不可用 / Supabase 请求失败"; use per-field tips only.
    if(state.error&&state.route!=='createOrder')note+='<div class="cs-dev-note"><strong>部分数据暂不可用</strong><span> '+esc(state.error)+'</span></div>';
    if(HIDDEN_MVP_ROUTES[state.route])return note+maintenanceHtml(title());
    if(state.route==='conversations')return note+conversationsHtml();
    if(state.route==='grabHall')return note+grabHallHtml();
    if(state.route==='orders')return note+ordersHtml();
    if(state.route==='giftOrders')return note+giftOrdersHtml();
    if(state.route==='recharges')return note+rechargesHtml();
    if(state.route==='compensation')return note+compensationHtml();
    if(state.route==='reports')return note+reportsHtml();
    if(state.route==='createOrder'){var _proxyHtml=(state.loading?note:'')+createOrderHtml();setTimeout(function(){bindProxyOrderForm();},0);return _proxyHtml;}
    if(state.route==='profile')return note+profileHtml();
    return note+dashboardHtml();
  }
  function metric(label,value,key,route){
    var attr=key?' data-metric-'+esc(key):'';
    var val=esc(value==null||value===''?'0':value);
    if(route){
      return '<button class="cs-card cs-metric" type="button" data-route="'+esc(route)+'"><span>'+esc(label)+'</span><strong'+attr+'>'+val+'</strong></button>';
    }
    return '<article class="cs-card cs-metric"><span>'+esc(label)+'</span><strong'+attr+'>'+val+'</strong></article>';
  }
  function dashboardHtml(){
    var s=(state.data&&state.data.summary)||{};
    var work=(state.data&&state.data.workData)||{};
    var att=work.todayAttendance||{};
    var reassign=s.needsReassign||0;
    var canOut=clockCanOut(att);
    var clockSt=clockStateOf(att);
    var liveHours=liveTotalHours(att);
    var closedCount=Number(att.closedCount||0)||0;
    var clockInLabel=state.clockBusy&&clockSt!=='on'?'处理中�?:(clockSt==='done'?'加班上班':'上班打卡');
    var clockOutLabel=state.clockBusy&&clockSt==='on'?'处理中�?:'下班打卡';
    recomputeSummaryFromConversations();
    s=(state.data&&state.data.summary)||s;
    var staffName=esc((((state.data&&state.data.staff)||(state.session&&state.session.user)||{}).name)||'客服');
    return '<div class="cs-page-head cs-dash-head"><div><h2>工作�?/h2><p>'+staffName+'</p></div></div>'+
      '<section class="cs-clock-bar" data-clock-panel>'+
      '<div class="cs-clock-line"><div><span>今日打卡</span><strong data-clock-status>'+esc(clockStatusText(att))+'</strong></div>'+
      '<div class="cs-actions cs-clock-actions">'+
      '<button class="cs-btn cs-clock-btn'+(clockSt==='none'?' primary':'')+'" type="button" data-clock-in'+(clockSt==='on'?' hidden':'')+(state.clockBusy?' disabled':'')+'>'+esc(clockInLabel)+'</button>'+
      '<button class="cs-btn primary cs-clock-btn" type="button" data-clock-out'+(clockSt==='on'?'':' hidden')+(state.clockBusy?' disabled':'')+'>'+esc(clockOutLabel)+'</button>'+
      '</div></div>'+
      '<div class="cs-clock-meta">'+
      '<span>考勤 <strong data-clock-label>'+esc(att.attendanceLabel||'-')+'</strong></span>'+
      '<span>上班 <strong data-clock-in-at>'+esc(fmtAttDateTime(att.clockInText,att.clockInAt)||'-')+'</strong></span>'+
      '<span>下班 <strong data-clock-out-at>'+esc(canOut?'上班�?:(fmtAttDateTime(att.clockOutText,att.clockOutAt)||'-'))+'</strong></span>'+
      '<span>工时 <strong data-live-hours>'+esc(liveHours!=null&&liveHours!==''?(liveHours+' 小时'):'-')+'</strong></span>'+
      '<span>加班 <strong data-overtime-hours>'+esc((att.overtimeHours!=null?att.overtimeHours:0)+' 小时')+'</strong></span>'+
      '<span>班次 <strong>'+esc((att.sessionCount!=null?att.sessionCount:closedCount+(canOut?1:0))+' �?)+'</strong></span>'+
      '</div>'+
      '<div class="cs-clock-done" data-clock-done'+(clockSt==='done'?'':' hidden')+'>'+esc(clockSt==='done'?clockDoneText(att):'')+'</div>'+
      '</section>'+
      (reassign?'<div class="cs-reassign-note"><strong>待重新安�?'+esc(reassign)+' �?/strong><span>请到订单处理中更换陪玩、推送抢单、联系老板或发起退款�?/span></div>':'')+
      '<section class="cs-grid cs-metrics">'+
      metric('当前接待�?,s.currentReceptions||0,'current','/customer-service/conversations')+
      metric('今日已接�?,s.todayReceptions||0,null,'/customer-service/conversations')+
      metric('今日完成订单',s.todayCompleted||0,null,'/customer-service/orders')+
      metric('今日协助付款',s.todayPaid||0,null,'/customer-service/orders')+
      metric('今日退款处�?,s.todayRefunds||0,null,'/customer-service/orders')+
      attendanceHistoryHtml()+
      '</section>'+
      '<section class="cs-grid cs-metrics cs-metrics-more">'+
      metric('未读消息',s.unreadMessages||0,'unread','/customer-service/conversations')+
      metric('本月出勤天数',dash(s.monthAttendanceDays!=null?s.monthAttendanceDays:null))+
      metric('本月迟到次数',dash(s.monthLateCount!=null?s.monthLateCount:null))+
      metric('本月缺勤次数',dash(s.monthAbsenceCount!=null?s.monthAbsenceCount:null))+
      metric('本月预计工资',moneyOrDash(s.estimatedSalary!=null?s.estimatedSalary:null),null,'/customer-service/reports')+
      metric('今日收入',moneyOrDash(s.incomeToday!=null?s.incomeToday:null),null,'/customer-service/reports')+
      metric('本月收入',moneyOrDash(s.incomeMonth!=null?s.incomeMonth:null),null,'/customer-service/reports')+
      metric('累计收入',moneyOrDash(s.incomeTotal!=null?s.incomeTotal:null),null,'/customer-service/reports')+
      metric('可申请工�?,moneyOrDash(s.withdrawableSalary!=null?s.withdrawableSalary:(s.estimatedSalary!=null?s.estimatedSalary:null)),null,'/customer-service/reports')+
      metric('待重新安�?,reassign,'needsReassign','/customer-service/orders')+
      metric('今日处理订单�?,s.todayHandled||0,null,'/customer-service/orders')+
      '</section>';
  }
  function parseProductCard(content){
    try{
      var data=typeof content==='string'?JSON.parse(content):content;
      if(data&&(data.kind==='gameplay_product'||data.productId))return data;
    }catch(e){}
    return null;
  }
  function productCardHtml(data){
    data=data||{};
    var price=data.fixedPrice===false?'咨询客服报价':moneyRate(data.price, data.pricingUnit||'每单');
    return '<div class="cs-product-card"><div class="cs-product-cover">'+(data.coverUrl?'<img src="'+esc(data.coverUrl)+'" alt="">':'MEOW')+'</div><div><strong>'+esc(data.name||'玩法商品')+'</strong><span>'+esc(price)+'</span><small>商品ID�?+esc(data.productId||'-')+' · 老板ID�?+esc(data.bossId||'-')+'</small><div class="cs-actions"><button class="cs-btn" type="button" data-route="/customer-service/create-order" data-gp-fill="'+esc(data.productId||'')+'" data-gp-name="'+esc(data.name||'')+'" data-gp-price="'+esc(data.price||0)+'" data-gp-unit="'+esc(data.pricingUnit||'')+'" data-gp-boss="'+esc(data.bossId||'')+'">创建正式订单</button></div></div></div>';
  }
  function isGameplayConversation(c,msgs){
    var list=(msgs||[]).filter(function(m){return c&&m.conversationId===c.id});
    return list.some(function(m){return m.messageType==='product_card'||/更多玩法/.test(String(m.content||''));});
  }
  /** Platform clock = Asia/Kuala_Lumpur (UTC+8, no DST). Returns a Date whose getUTC* fields are KL wall-clock.
   *  Zoned strings (Z / ±hh:mm) are converted; zone-less strings are already KL wall-clock and kept as-is. */
  function klDate(v){
    if(v==null||v==='')return null;
    if(typeof v==='number'||v instanceof Date){var t=new Date(v);return isNaN(t.getTime())?null:new Date(t.getTime()+288e5);}
    var s=String(v).trim();
    var n=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/);
    if(n)return new Date(Date.UTC(+n[1],+n[2]-1,+n[3],+(n[4]||0),+(n[5]||0),+(n[6]||0)));
    var d=new Date(s.replace(/^(\d{4}-\d{2}-\d{2}) /,'$1T').replace(/([+-]\d{2})(\d{2})$/,'$1:$2').replace(/([+-]\d{2})$/,'$1:00'));
    return isNaN(d.getTime())?null:new Date(d.getTime()+288e5);
  }
  function klDayKey(d){return d?d.getUTCFullYear()+'-'+(d.getUTCMonth()+1)+'-'+d.getUTCDate():'';}
  function klRelDay(d){
    var now=klDate(Date.now());
    if(klDayKey(d)===klDayKey(now))return 'today';
    if(klDayKey(d)===klDayKey(new Date(now.getTime()-864e5)))return 'yesterday';
    return '';
  }
  function klHm(d){return String(d.getUTCHours()).padStart(2,'0')+':'+String(d.getUTCMinutes()).padStart(2,'0');}
  function fmtChatTime(v){
    if(!v)return '';
    var d=klDate(v);
    if(!d)return String(v);
    var time=klHm(d);
    var rel=klRelDay(d);
    if(rel==='today')return '今天 '+time;
    if(rel==='yesterday')return '昨天 '+time;
    return (d.getUTCMonth()+1)+'/'+d.getUTCDate()+' '+time;
  }
  function companionAcceptLabel(order){
    if(!order)return '-';
    var s=String(order.status||'');
    var note=String(order.note||order.cancelReason||'');
    if(s==='awaiting_payment')return '尚未付款';
    if(s==='claimed')return '等待陪玩确认';
    if(s==='confirmed')return '进行�?;
    if(s==='in_progress'&&order.completionPending)return '已申请完成，等待老板确认';
    if(s==='in_progress')return '进行�?;
    if(s==='pending'&&(/无法接单|拒单/.test(note)||order.needsReassign))return '需要重新安�?;
    if(s==='pending'&&/确认超时/.test(note))return '需要重新安�?;
    if(s==='pending')return '等待陪玩抢单';
    if(s==='waiting_boss_confirm')return '等待老板选择';
    if(s==='completed')return '已完�?;
    return order.statusText||s||'-';
  }
  function paymentStatusLabel(order){
    if(!order)return '-';
    var s=String(order.status||'');
    if(s==='awaiting_payment')return order.paymentReview?'待人工审�?:'待付�?;
    if(s==='cancelled')return '已取�?;
    if(s==='refunded')return '已退�?;
    return '已付�?;
  }
  function companionContactBarHtml(){
    return '<div class="cs-companion-contact">'+
      '<div class="cs-new-chat-row">'+
      '<button class="cs-btn primary" type="button" data-cs-new-chat>+ 新建对话</button>'+
      '</div>'+
      '<input type="search" class="cs-companion-search" placeholder="搜索陪玩编号 / 昵称�? data-cs-companion-search autocomplete="off">'+
      '<div class="cs-companion-results" data-cs-companion-results hidden></div></div>';
  }
  function companionSearchHaystack(p){
    if(!p)return '';
    var code=String(p.companionCode||p.publicId||'').trim();
    if(!code&&p.companionUid!=null&&p.companionUid!==''){
      var n=Number(p.companionUid);
      if(Number.isFinite(n)&&n>0){
        var seq=n>=100001?n-100000:n;
        code='PW'+String(seq).padStart(5,'0');
      }else code=String(p.companionUid);
    }
    return [
      p.name,
      p.nickname,
      code,
      p.companionCode,
      p.publicId,
      p.companionUid,
      p.id,
      p.game
    ].map(function(x){return String(x==null?'':x).toLowerCase()}).join(' ');
  }
  function filterCompanions(q){
    q=String(q||'').trim().toLowerCase();
    var list=(state.data&&state.data.companions)||[];
    if(!q)return list.slice(0,8);
    var compact=q.replace(/\s+/g,'');
    return list.filter(function(p){
      var hay=companionSearchHaystack(p);
      if(hay.indexOf(q)>=0||hay.indexOf(compact)>=0)return true;
      // PW00002 / pw2 / 00002
      if(/^pw?\d+$/i.test(compact)){
        var code=String(p.companionCode||p.publicId||'').toLowerCase();
        if(!code&&p.companionUid!=null&&p.companionUid!==''){
          var n=Number(p.companionUid);
          if(Number.isFinite(n)&&n>0){
            var seq=n>=100001?n-100000:n;
            code='pw'+String(seq).padStart(5,'0');
          }
        }
        var digits=compact.replace(/^pw/i,'');
        if(code&&(code===compact||code.replace(/^pw/i,'')===digits||Number(p.companionUid)===Number(digits)))return true;
      }
      return false;
    }).slice(0,8);
  }
  var companionSearchTimer=null;
  var companionSearchSeq=0;
  var companionSearchComposing=false;
  function renderCompanionResults(input){
    var box=root.querySelector('[data-cs-companion-results]');
    if(!box)return;
    if(!input||!String(input.value||'').trim()){box.hidden=true;box.innerHTML='';return;}
    var q=String(input.value||'').trim();
    var seq=++companionSearchSeq;
    box.hidden=false;
    box.innerHTML='<p class="cs-muted cs-nc-empty-hint">搜索中�?/p>';
    api('search_proxy_people',{role:'companion',q:q,limit:12}).then(function(res){
      if(seq!==companionSearchSeq)return;
      var items=(res&&res.items)||[];
      if(!items.length){
        box.innerHTML='<button type="button" class="cs-nc-person" data-start-companion="'+esc(q)+'">'+
          '<span class="cs-nc-avatar cs-nc-avatar-fallback">?</span>'+
          '<span class="cs-nc-person-main"><strong class="cs-nc-name">未找到�?+esc(q)+'�?/strong>'+
          '<span class="cs-nc-meta">可输入完整编号后再试</span></span></button>';
        return;
      }
      box.innerHTML=items.map(function(p){
        return newChatPersonCardHtml('companion',p,'').replace('data-new-chat-pick=','data-start-companion=');
      }).join('');
    }).catch(function(){
      if(seq!==companionSearchSeq)return;
      // Fallback to bootstrapped list only if API fails.
      var local=filterCompanions(q);
      if(local.length){
        box.innerHTML=local.map(function(p){
          return newChatPersonCardHtml('companion',p,'').replace('data-new-chat-pick=','data-start-companion=');
        }).join('');
        return;
      }
      box.innerHTML='<p class="cs-muted cs-nc-empty-hint">搜索失败，请重试</p>';
    });
  }
  function scheduleCompanionResults(input){
    clearTimeout(companionSearchTimer);
    companionSearchTimer=setTimeout(function(){renderCompanionResults(input);},400);
  }
  function resolveOrderIdForCompanion(companionId){
    var cid=String(companionId||'').trim();
    var orders=(state.data&&state.data.orders)||[];
    var related=orders.filter(function(o){
      return String(o.companionId||o.companion_id||'')===cid;
    });
    if(related.length===1)return related[0].id;
    return '';
  }
  function personPublicCode(role,p){
    if(!p)return '';
    if(role==='companion'){
      var code=String(p.companionCode||p.publicId||'').trim();
      if(code)return code;
      if(p.companionUid!=null&&p.companionUid!==''){
        var n=Number(p.companionUid);
        if(Number.isFinite(n)&&n>0){
          var seq=n>=100001?n-100000:n;
          return 'PW'+String(seq).padStart(5,'0');
        }
      }
      return '';
    }
    var boss=String(p.bossUid||p.boss_uid||p.bossCode||'').trim();
    if(/^MCJ\d+$/i.test(boss))return boss.toUpperCase();
    return boss;
  }
  function personAvatarUrl(p){
    return String((p&&(p.avatarUrl||p.avatar||p.cardImageUrl||p.avatar_url))||'').trim();
  }
  function personOnlineMeta(role,p){
    if(role!=='companion')return {cls:'idle',text:'老板'};
    var raw=String(p.onlineStatus||p.online_status||'').toLowerCase();
    var label=String(p.onlineStatusLabel||'').trim();
    if(p.online===true||raw==='online'||/在线/.test(label))return {cls:'on',text:label||'在线'};
    if(raw==='busy'||raw==='in_service'||/接待|忙碌/.test(label))return {cls:'busy',text:label||'接待�?};
    return {cls:'off',text:label||'离线'};
  }
  function newChatPersonCardHtml(role,p,selectedId){
    var id=String(p.id||p.userId||'');
    var name=String(p.name||p.nickname||p.displayName||(role==='companion'?'陪玩':'老板')).trim();
    var code=personPublicCode(role,p);
    var game=String(p.game||p.mainGame||p.gameName||(role==='boss'?'�?:'')).trim()||'�?;
    var online=personOnlineMeta(role,p);
    var av=personAvatarUrl(p);
    var initial=esc((name||'?').slice(0,1));
    return '<button type="button" class="cs-nc-person'+(selectedId===id?' is-active':'')+'" data-new-chat-pick="'+esc(id)+'">'+
      (av
        ?'<img class="cs-nc-avatar" src="'+esc(av)+'" alt="" loading="lazy" onerror="this.style.display=\'none\';this.nextElementSibling&&(this.nextElementSibling.hidden=false)">'
        :'')+
      '<span class="cs-nc-avatar cs-nc-avatar-fallback"'+(av?' hidden':'')+'>'+initial+'</span>'+
      '<span class="cs-nc-person-main">'+
        '<strong class="cs-nc-name">'+esc(name)+'</strong>'+
        '<span class="cs-nc-meta">'+esc(code||'未绑定编�?)+' · '+esc(game)+'</span>'+
      '</span>'+
      '<span class="cs-nc-online '+online.cls+'">'+esc(online.text)+'</span>'+
      '</button>';
  }
  function newChatOrderCardHtml(o,selectedOrderId){
    var oid=String(o.id||'');
    var no=String(o.orderNo||o.order_no||'').trim();
    if(!no||/^[0-9a-f-]{20,}$/i.test(no))no=shortOrderNo(o.orderNo||o.id)||'订单';
    var st=o.statusText||paymentStatusLabel(o)||o.status||'';
    var game=o.game||'�?;
    var who=o.companionName||o.bossName||'';
    return '<button type="button" class="cs-nc-order'+(selectedOrderId===oid?' is-active':'')+'" data-new-chat-order-pick="'+esc(oid)+'">'+
      '<span class="cs-nc-order-top"><strong>'+esc(no)+'</strong><em>'+esc(st)+'</em></span>'+
      '<span class="cs-nc-order-sub">'+esc(game)+(who?' · '+esc(who):'')+' · '+money(o.totalAmount||o.amount||0)+'</span>'+
      '</button>';
  }
  function openOrderPickModal(opts){
    opts=opts||{};
    var orders=opts.orders||[];
    var title=opts.title||'选择关联订单';
    var allowSkip=!!opts.allowSkip;
    var html='<div class="cs-dialog-head"><h3>'+esc(title)+'</h3><button class="cs-btn" type="button" data-close-modal>关闭</button></div>';
    if(!orders.length){
      html+='<p class="cs-muted">暂无可选订单。可先创建普通咨询，稍后在会话中关联订单�?/p>';
      if(allowSkip)html+='<div class="cs-new-chat-footer"><button class="cs-btn primary" type="button" data-order-pick-skip>不关联订�?/button></div>';
    }else{
      html+='<div class="cs-nc-order-list">'+orders.slice(0,20).map(function(o){return newChatOrderCardHtml(o,'');}).join('')+'</div>';
      if(allowSkip)html+='<div class="cs-new-chat-footer"><button class="cs-btn" type="button" data-order-pick-skip>不关联订�?/button></div>';
    }
    modal(html,'cs-new-chat-dialog');
    var rootModal=document.querySelector('.cs-modal');
    if(!rootModal)return Promise.resolve('');
    return new Promise(function(resolve){
      function done(v){
        rootModal.remove();
        resolve(v||'');
      }
      rootModal.addEventListener('click',function(ev){
        if(ev.target.closest('[data-close-modal]')||ev.target===rootModal){done('');return;}
        var skip=ev.target.closest('[data-order-pick-skip]');
        if(skip){done('__skip__');return;}
        var pick=ev.target.closest('[data-new-chat-order-pick], [data-order-pick]');
        if(pick){done(pick.getAttribute('data-new-chat-order-pick')||pick.getAttribute('data-order-pick')||'');}
      });
    });
  }
  function openNewChatModal(){
    var bosses=((state.data&&state.data.bosses)||[]).slice();
    var companions=((state.data&&state.data.companions)||[]).slice();
    var allOrders=((state.data&&state.data.orders)||[]).slice();
    modal(
      '<div class="cs-dialog-head"><div><h3>新建对话</h3><p class="cs-nc-sub">选择对象后创建独立会�?/p></div>'+
      '<button class="cs-btn cs-nc-close" type="button" data-close-modal aria-label="关闭">�?/button></div>'+
      '<div class="cs-nc-seg" role="tablist" data-new-chat-role-seg>'+
        '<button type="button" class="cs-nc-seg-btn is-active" data-new-chat-role="boss">老板</button>'+
        '<button type="button" class="cs-nc-seg-btn" data-new-chat-role="companion">陪玩</button>'+
      '</div>'+
      '<div class="cs-nc-seg cs-nc-seg-soft" role="tablist" data-new-chat-consult-seg>'+
        '<button type="button" class="cs-nc-seg-btn is-active" data-new-chat-consult="general">普通咨�?/button>'+
        '<button type="button" class="cs-nc-seg-btn" data-new-chat-consult="order">订单咨询</button>'+
      '</div>'+
      '<div class="cs-nc-search-wrap">'+
        '<input type="search" class="cs-nc-search" data-new-chat-search placeholder="搜索昵称 / MCJ / PW 编号" autocomplete="off">'+
      '</div>'+
      '<div class="cs-nc-section-label">选择对象</div>'+
      '<div class="cs-nc-people" data-new-chat-results></div>'+
      '<div class="cs-nc-orders-wrap" data-new-chat-order-wrap hidden>'+
        '<div class="cs-nc-section-label">关联订单</div>'+
        '<div class="cs-nc-order-list" data-new-chat-orders></div>'+
      '</div>'+
      '<div class="cs-new-chat-footer">'+
        '<button class="cs-btn primary cs-nc-submit" type="button" data-new-chat-submit disabled>创建会话</button>'+
      '</div>',
      'cs-new-chat-dialog'
    );
    var rootModal=document.querySelector('.cs-modal');
    if(!rootModal)return;
    var selected={role:'boss',id:'',consult:'general',orderId:''};
    function filteredOrders(){
      if(!selected.id)return allOrders.slice(0,12);
      return allOrders.filter(function(o){
        if(selected.role==='boss')return String(o.bossId||o.boss_id||'')===selected.id;
        return String(o.companionId||o.companion_id||'')===selected.id;
      }).slice(0,12);
    }
    function paintOrders(){
      var wrap=rootModal.querySelector('[data-new-chat-order-wrap]');
      var box=rootModal.querySelector('[data-new-chat-orders]');
      if(!wrap||!box)return;
      wrap.hidden=selected.consult!=='order';
      if(selected.consult!=='order'){selected.orderId='';return;}
      var list=filteredOrders();
      var skipHtml='<button type="button" class="cs-nc-order cs-nc-order-skip'+(selected.orderId?'':' is-active')+'" data-new-chat-order-pick="">'+
        '<span class="cs-nc-order-top"><strong>不关联订�?/strong><em>普通跟�?/em></span>'+
        '<span class="cs-nc-order-sub">先聊需求，稍后再绑订单</span></button>';
      if(!list.length){
        box.innerHTML=skipHtml+'<p class="cs-muted cs-nc-empty-hint">该对象暂无订单，可先不关联�?/p>';
        return;
      }
      box.innerHTML=skipHtml+list.map(function(o){return newChatOrderCardHtml(o,selected.orderId);}).join('');
    }
    var newChatSearchTimer=null;
    var newChatSearchSeq=0;
    var newChatComposing=false;
    function paintResultsLocal(){
      var q=String((rootModal.querySelector('[data-new-chat-search]')||{}).value||'').trim().toLowerCase();
      var role=selected.role;
      var list=role==='companion'?companions:bosses;
      var items=list.filter(function(p){
        if(!q)return true;
        var code=personPublicCode(role,p).toLowerCase();
        var hay=[p.name,p.nickname,p.displayName,code,p.bossUid,p.bossCode,p.companionCode,p.publicId,p.game,p.mainGame].map(function(x){return String(x||'').toLowerCase()}).join(' ');
        return hay.indexOf(q)>=0;
      }).slice(0,10);
      var box=rootModal.querySelector('[data-new-chat-results]');
      if(!box)return;
      if(!items.length){
        box.innerHTML='<p class="cs-muted cs-nc-empty-hint">未找到匹�?+(role==='companion'?'陪玩':'老板')+'。可输入完整编号后直接创建�?/p>';
        return;
      }
      box.innerHTML=items.map(function(p){return newChatPersonCardHtml(role,p,selected.id);}).join('');
    }
    function paintResults(){
      var input=rootModal.querySelector('[data-new-chat-search]');
      var q=String((input&&input.value)||'').trim();
      var role=selected.role;
      var box=rootModal.querySelector('[data-new-chat-results]');
      if(!box)return;
      if(!q){
        paintResultsLocal();
        return;
      }
      var seq=++newChatSearchSeq;
      box.innerHTML='<p class="cs-muted cs-nc-empty-hint">搜索中�?/p>';
      api('search_proxy_people',{role:role,q:q,limit:12}).then(function(res){
        if(seq!==newChatSearchSeq)return;
        var items=(res&&res.items)||[];
        if(!items.length){
          box.innerHTML='<p class="cs-muted cs-nc-empty-hint">未找到匹�?+(role==='companion'?'陪玩':'老板')+'。可输入完整编号后直接创建�?/p>';
          return;
        }
        box.innerHTML=items.map(function(p){return newChatPersonCardHtml(role,p,selected.id);}).join('');
      }).catch(function(){
        if(seq!==newChatSearchSeq)return;
        paintResultsLocal();
      });
    }
    function scheduleNewChatSearch(){
      clearTimeout(newChatSearchTimer);
      newChatSearchTimer=setTimeout(function(){paintResults();},400);
    }
    function syncUi(){
      rootModal.querySelectorAll('[data-new-chat-role]').forEach(function(btn){
        btn.classList.toggle('is-active',btn.getAttribute('data-new-chat-role')===selected.role);
      });
      rootModal.querySelectorAll('[data-new-chat-consult]').forEach(function(btn){
        btn.classList.toggle('is-active',btn.getAttribute('data-new-chat-consult')===selected.consult);
      });
      var btn=rootModal.querySelector('[data-new-chat-submit]');
      var searchVal=String((rootModal.querySelector('[data-new-chat-search]')||{}).value||'').trim();
      if(btn)btn.disabled=!(selected.id||searchVal);
      paintResults();
      paintOrders();
    }
    rootModal.addEventListener('compositionstart',function(ev){
      if(ev.target.matches('[data-new-chat-search]'))newChatComposing=true;
    });
    rootModal.addEventListener('compositionend',function(ev){
      if(ev.target.matches('[data-new-chat-search]')){
        newChatComposing=false;
        scheduleNewChatSearch();
        var btn=rootModal.querySelector('[data-new-chat-submit]');
        var searchVal=String((rootModal.querySelector('[data-new-chat-search]')||{}).value||'').trim();
        if(btn)btn.disabled=!(selected.id||searchVal);
      }
    });
    rootModal.addEventListener('input',function(ev){
      if(ev.target.matches('[data-new-chat-search]')){
        if(ev.isComposing||newChatComposing)return;
        scheduleNewChatSearch();
        var btn=rootModal.querySelector('[data-new-chat-submit]');
        var searchVal=String((rootModal.querySelector('[data-new-chat-search]')||{}).value||'').trim();
        if(btn)btn.disabled=!(selected.id||searchVal);
        paintOrders();
        return;
      }
    });
    rootModal.addEventListener('click',function(ev){
      if(ev.target.closest('[data-close-modal]')||ev.target===rootModal){rootModal.remove();return;}
      var roleBtn=ev.target.closest('[data-new-chat-role]');
      if(roleBtn){
        selected.role=roleBtn.getAttribute('data-new-chat-role')||'boss';
        selected.id='';
        selected.orderId='';
        syncUi();
        return;
      }
      var consultBtn=ev.target.closest('[data-new-chat-consult]');
      if(consultBtn){
        selected.consult=consultBtn.getAttribute('data-new-chat-consult')||'general';
        if(selected.consult!=='order')selected.orderId='';
        syncUi();
        return;
      }
      var pick=ev.target.closest('[data-new-chat-pick]');
      if(pick){
        selected.id=pick.getAttribute('data-new-chat-pick')||'';
        selected.orderId='';
        syncUi();
        return;
      }
      var orderPick=ev.target.closest('[data-new-chat-order-pick]');
      if(orderPick){
        selected.orderId=orderPick.getAttribute('data-new-chat-order-pick')||'';
        paintOrders();
        return;
      }
      var submit=ev.target.closest('[data-new-chat-submit]');
      if(!submit)return;
      var searchVal=String((rootModal.querySelector('[data-new-chat-search]')||{}).value||'').trim();
      var targetId=selected.id||'';
      if(!targetId){
        toast(searchVal?'请从搜索结果中点选老板/陪玩后再创建':'请选择老板/陪玩后再创建');
        return;
      }
      var orderId=selected.consult==='order'?String(selected.orderId||'').trim():'';
      submit.disabled=true;
      submit.textContent='创建中�?;
      api('start_consult',{
        targetRole:selected.role,
        targetId:targetId,
        bossId:selected.role==='boss'?targetId:undefined,
        companionId:selected.role==='companion'?targetId:undefined,
        orderId:orderId||undefined,
        consultType:selected.consult==='order'?(orderId?'current_order':'other'):'other',
        forceNew:true
      }).then(function(res){
        rootModal.remove();
        var conv=res.conversation||{};
        var cid=String(res.conversationId||conv.id||'').trim();
        if(!cid||!state.data){toast('创建失败');return;}
        var list=state.data.conversations||[];
        var idx=list.findIndex(function(c){return c.id===cid});
        var merged=Object.assign({id:cid},conv,{lockedByOther:!!conv.lockedByOther,currentServiceId:conv.currentServiceId||myServiceId()});
        if(idx>=0)list[idx]=Object.assign({},list[idx],merged);
        else list.unshift(merged);
        state.data.conversations=list;
        state.activeConversation=cid;
        state.convFilter=convBucket(merged);
        state.showConversationList=false;
        state.route='conversations';
        toast(res.message||'会话已创�?);
        paint();
        loadActiveConversationMessages(cid).then(function(){bindRealtime(cid);});
      }).catch(function(err){
        submit.disabled=false;
        submit.textContent='创建会话';
        toast((err&&err.message)||'创建失败');
      });
    });
    syncUi();
  }
  function openCompanionChat(companionId){
    var id=String(companionId||'').trim();
    if(!id)return;
    // Prefer jumping to an existing local conversation when query matches nickname/code.
    var localHit=((state.data&&state.data.companions)||[]).find(function(p){
      return String(p.id)===id;
    });
    if(!localHit){
      var matches=filterCompanions(id);
      if(matches.length===1)id=matches[0].id;
    }
    var existing=((state.data&&state.data.conversations)||[]).find(function(c){
      var isCompanion=c.conversationType==='companion_support'||(!c.bossId&&c.companionId);
      if(!isCompanion)return false;
      if(localHit&&c.companionId&&c.companionId===localHit.id&&c.orderId)return true;
      if(c.companionId&&c.companionId===id&&c.orderId)return true;
      return false;
    });
    if(existing&&existing.id){
      state.activeConversation=existing.id;
      state.convFilter=convBucket(existing);
      state.showConversationList=false;
      state.route='conversations';
      state.suppressAutoSelect=false;
      var search=root.querySelector('[data-cs-companion-search]');
      if(search)search.value='';
      renderCompanionResults(null);
      paint();
      loadActiveConversationMessages(existing.id).then(function(){bindRealtime(existing.id);});
      toast('已打开陪玩订单会话');
      return;
    }
    var relatedOrders=((state.data&&state.data.orders)||[]).filter(function(o){
      var cid=localHit&&localHit.id||id;
      return String(o.companionId||o.companion_id||'')===String(cid);
    });
    var singleOrder=resolveOrderIdForCompanion(localHit&&localHit.id||id);
    function startWithOrder(orderId){
      var payload={companionId:id,forceNew:!orderId};
      if(orderId&&orderId!=='__skip__'){
        payload.orderId=orderId;
        payload.order_id=orderId;
      }
      api(orderId&&orderId!=='__skip__'?'start_companion_chat':'start_consult',Object.assign({
        targetRole:'companion',
        targetId:id,
        consultType:orderId&&orderId!=='__skip__'?'order_dock':'general'
      },payload)).then(function(res){
        var conv=res.conversation||{};
        var cid=String(res.conversationId||conv.id||'').trim();
        if(!cid||!state.data){toast('无法打开陪玩会话');return;}
        var list=state.data.conversations||[];
        var idx=list.findIndex(function(c){return c.id===cid});
        var merged=Object.assign({id:cid,bossName:conv.bossName||'陪玩'},conv,{lockedByOther:!!conv.lockedByOther,currentServiceId:conv.currentServiceId||(conv.lockedByOther?'':myServiceId())});
        if(idx>=0)list[idx]=Object.assign({},list[idx],merged);
        else list.unshift(merged);
        state.data.conversations=list;
        state.activeConversation=cid;
        state.convFilter=convBucket(merged);
        state.showConversationList=false;
        state.route='conversations';
        state.suppressAutoSelect=false;
        var search2=root.querySelector('[data-cs-companion-search]');
        if(search2)search2.value='';
        renderCompanionResults(null);
        toast(res.message||'已打开陪玩会话');
        paint();
        loadActiveConversationMessages(cid).then(function(){bindRealtime(cid);});
      }).catch(function(err){toast((err&&err.message)||'打开陪玩会话失败');});
    }
    if(singleOrder){startWithOrder(singleOrder);return;}
    openOrderPickModal({
      title:'联系陪玩 · 选择订单或普通咨�?,
      orders:relatedOrders,
      allowSkip:true
    }).then(function(picked){
      if(!picked)return;
      startWithOrder(picked==='__skip__'?'':picked);
    });
  }
  function sanitizeBossLabel(name, code){
    var n=String(name||'').trim();
    var c=String(code||'').trim();
    if(/@/.test(n)||/^(boss|companion|service|admin|cs)\./i.test(n)||/\.(test|meow)\b/i.test(n)||/^[a-z0-9._+-]+\.[a-z0-9._+-]+\.\d{8,}$/i.test(n)){
      n='';
    }
    if(/^MCJ\d+$/i.test(c))return n||('老板 '+c.toUpperCase());
    return n||'老板';
  }
  function publicBossCode(c){
    var u=String((c&&(c.bossUid||c.boss_uid))||'').trim();
    if(/^MCJ\d+$/i.test(u))return u.toUpperCase();
    return '';
  }
  function shortOrderNo(raw){
    var s=String(raw||'').trim();
    if(!s||s==='�?||s==='无订�?)return '';
    // Prefer trailing token after last dash (e.g. MCJ-...-XB1K �?XB1K)
    var parts=s.split(/[-_]/).filter(Boolean);
    var tail=parts.length?parts[parts.length-1]:s;
    if(tail.length>=4&&tail.length<=10&&!/^[0-9]{10,}$/.test(tail))return tail;
    if(s.length<=10)return s;
    return s.slice(-8);
  }
  function listTimeLabel(v){
    if(!v)return '';
    var d=klDate(v);
    if(!d)return '';
    var rel=klRelDay(d);
    if(rel==='today')return klHm(d);
    if(rel==='yesterday')return '昨天';
    return (d.getUTCMonth()+1)+'/'+d.getUTCDate();
  }
  /** Orders table / detail: readable local datetime, never raw DB ISO with ms/offset. */
  function fmtOrderDateTime(v){
    if(v==null||v==='')return '-';
    var d=klDate(v);
    function pad(n){return String(n).padStart(2,'0');}
    if(d){
      return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate())+' '+pad(d.getUTCHours())+':'+pad(d.getUTCMinutes())+':'+pad(d.getUTCSeconds());
    }
    var s=String(v).trim().replace('T',' ');
    s=s.replace(/\.\d+/,'').replace(/Z$/i,'').replace(/[+-]\d{2}:?\d{2}$/,'');
    return s.trim()||'-';
  }
  function conversationStatusKind(c){
    if(isClosedConv(c))return 'ended';
    if(c&&(c.currentServiceId||isMineConv(c)))return 'active';
    return 'waiting';
  }
  function conversationCardHtml(c,active,data){
    var order=(data.orders||[]).find(function(o){return o.id===c.orderId})||{};
    var isCompanion=c.conversationType==='companion_support'||(!c.bossId&&c.companionId);
    var role=isCompanion?'陪玩':'老板';
    var bossCode=isCompanion?'':publicBossCode(c);
    var nick=isCompanion
      ? String(c.nickname||c.bossName||'').replace(/^陪玩\s*·\s*/,'')||'陪玩'
      : sanitizeBossLabel(c.nickname||c.bossName,bossCode);
    // Strip accidental UUID / email dumps from display name
    if(/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(nick)||/@/.test(nick))nick=role;
    var game=String(order.game||c.game||c.gameName||'').trim();
    if(!game){
      if(isGameplayConversation(c,data.messages))game='更多玩法';
      else if(isCompanion)game='陪玩咨询';
      else game='咨询';
    }
    var orderShort=shortOrderNo(c.orderNo||order.orderNo);
    var meta=orderShort?(game+' · '+orderShort):game;
    var kind=conversationStatusKind(c);
    var locked=isLockedByOther(c);
    var tagText=kind==='ended'?'�?已结�?:(kind==='active'?(locked?'🟠 对接�?:'🟢 接待�?):'🟡 待接�?);
    var preview=String(c.lastMessage||'暂无消息').replace(/\s+/g,' ').trim();
    var unread=Number(c.unread||c.unreadCount||0)||0;
    var unreadText=unread>99?'99+':String(unread);
    var time=listTimeLabel(c.lastTime||c.updatedAt||c.createdAt);
    var ownerLine=kind==='active'
      ?('<div class="cs-conv-row" style="font-size:11px;opacity:.8;margin-top:2px">负责�?+esc(c.assignedCsName||c.currentServiceName||'-')+(c.assignedAt||c.acceptedAt?(' · '+esc(listTimeLabel(c.assignedAt||c.acceptedAt))):'')+'</div>')
      :'';
    return '<button type="button" class="cs-conversation'+(active&&active.id===c.id?' active':'')+' is-'+kind+(locked?' is-locked':'')+'" data-conversation="'+esc(c.id)+'">'+
      '<div class="cs-conv-row cs-conv-row-top">'+
        '<strong class="cs-conv-name">'+esc(role+' · '+nick)+'</strong>'+
        (time?'<time class="cs-conv-time">'+esc(time)+'</time>':'')+
      '</div>'+
      '<div class="cs-conv-row cs-conv-row-mid">'+
        '<span class="cs-conv-meta">'+esc(meta)+'</span>'+
        '<span class="cs-conv-tag '+kind+'">'+esc(tagText)+'</span>'+
      '</div>'+
      ownerLine+
      '<div class="cs-conv-row cs-conv-row-bot">'+
        '<span class="cs-conv-preview">'+esc(preview)+'</span>'+
        (unread?'<b class="cs-conv-unread">'+esc(unreadText)+'</b>':'')+
      '</div>'+
      '</button>';
  }
  function conversationsHtml(){
    var data=state.data||{};
    var counts=filterCounts();
    var list=filteredConversations();
    var active=(data.conversations||[]).find(function(c){return c.id===state.activeConversation})||null;
    var msgs=(data.messages||[]).filter(function(m){return active&&m.conversationId===active.id});
    var order=(data.orders||[]).find(function(o){return active&&o.id===active.orderId});
    var activeProduct=null;
    msgs.forEach(function(m){if(m.messageType==='product_card')activeProduct=parseProductCard(m.content)||activeProduct;});
    var myId=myServiceId();
    var takenByOther=isLockedByOther(active);
    var takenByMe=isMineConv(active);
    var canReply=composerCanReply(active);
    var blockReason=composerBlockReason(active);
    var isClosed=isClosedConv(active);
    var lockedActive=takenByOther;
    var takeBtn=active?(isClosed
      ?'<button class="cs-btn" type="button" disabled>会话已结�?/button>'+(active.orderId?'<button class="cs-btn" type="button" data-after-sales="'+esc(active.orderId)+'">创建售后会话</button>':'')
      :takenByOther
      ?'<button class="cs-btn" type="button" disabled>只读 · '+esc(active.assignedCsName||active.currentServiceName||'其他客服')+'</button>'+(isAdminSession()?'<button class="cs-btn primary" type="button" data-admin-takeover="'+esc(active.id)+'">管理员接�?/button>':'')
      :(takenByMe
        ?'<span class="cs-chat-head-actions"><button class="cs-btn cs-icon-btn" type="button" data-transfer-cs="'+esc(active.id)+'" title="转交客服">转交</button><button class="cs-btn cs-icon-btn danger" type="button" data-end="'+esc(active.id)+'" title="结束对话">结束</button></span>'
        :(!active.currentServiceId
          ?'<button class="cs-btn primary" type="button" data-take="'+esc(active.id)+'"'+(state.acceptingId===active.id?' disabled data-taking="1"':'')+'>'+(state.acceptingId===active.id?'接待中�?:'开始接�?)+'</button>'
          :''))):'';
    var bossLabel=active?((active.conversationType==='companion_support'||(!active.bossId&&active.companionId))?'':publicBossCode(active)):'';
    var activeTitle=active
      ? ((active.conversationType==='companion_support'||(!active.bossId&&active.companionId))
        ? ('陪玩 · '+(String(active.bossName||'').replace(/^陪玩\s*·\s*/,'')||'陪玩'))
        : sanitizeBossLabel(active.bossName,bossLabel))
      : '';
    var listOpen=!!state.showConversationList;
    var composerHtml=(active&&!isClosed)
      ?('<div class="cs-chat-composer" data-cs-composer-wrap>'+
        (lockedActive?lockPanelHtml(active):'')+
        '<p class="cs-composer-hint" data-cs-composer-hint'+(canReply?' hidden':'')+'>'+esc(canReply?'':blockReason)+'</p>'+
        '<form class="cs-chat-input" data-send-message action="#" method="post" autocomplete="off" onsubmit="return false;">'+
        '<div class="cs-composer-tools">'+
        '<button class="cs-tool" type="button" data-cs-emoji'+(canReply?'':' disabled')+' aria-label="表情" title="表情">'+CS_ICO_EMOJI+'</button>'+
        '<button class="cs-tool" type="button" data-cs-image'+(canReply?'':' disabled')+' aria-label="图片" title="图片">'+CS_ICO_IMAGE+'</button>'+
        '<button class="cs-tool cs-tool-quick" type="button" data-cs-quick'+(canReply?'':' disabled')+' aria-label="快捷回复" title="快捷回复" aria-expanded="false">'+CS_ICO_BOLT+'<span>快捷回复</span></button>'+
        '</div>'+
        '<div class="cs-composer-line">'+
        '<textarea name="content" data-cs-composer rows="1" placeholder="'+esc(canReply?'输入消息':(blockReason||'无法回复'))+'" autocomplete="off" enterkeyhint="send" maxlength="2000"'+(canReply?'':' disabled readonly')+'></textarea>'+
        '<button class="cs-send-btn" type="button" data-cs-send aria-label="发�?'+(canReply&&String(state.composerDraft||'').trim()?'':' disabled')+'>'+CS_ICO_SEND+'</button>'+
        '</div>'+
        '</form>'+
        '<div class="mcj-upload-status" data-cs-upload-status></div></div>')
      :'';
    var listHtml='<aside class="cs-chat-list'+(listOpen?' is-open':'')+'" data-cs-chat-list>'+
      '<div class="cs-chat-list-head"><strong>会话列表</strong><div class="cs-actions">'+
      '<button class="cs-btn cs-icon-btn" type="button" data-cs-notices>通知'+(((state.data&&state.data.notifications)||[]).filter(function(n){return !n.readAt;}).length?'<em class="cs-conv-unread">'+((state.data.notifications||[]).filter(function(n){return !n.readAt;}).length)+'</em>':'')+'</button>'+
      '<button class="cs-btn" type="button" data-refresh>刷新</button>'+
      '<button class="cs-btn cs-list-close" type="button" data-close-conv-list>关闭</button>'+
      '</div></div>'+
      companionContactBarHtml()+
      '<div class="cs-conv-tabs" role="tablist">'+
      '<button type="button" class="cs-conv-tab'+(state.convFilter==='waiting'?' active':'')+'" data-conv-filter="waiting">待接�?<em>'+countLabel(counts.waiting)+'</em></button>'+
      '<button type="button" class="cs-conv-tab'+(state.convFilter==='active'?' active':'')+'" data-conv-filter="active">接待�?<em>'+countLabel(counts.active)+'</em></button>'+
      '<button type="button" class="cs-conv-tab'+(state.convFilter==='ended'?' active':'')+'" data-conv-filter="ended">已结�?<em>'+countLabel(counts.ended)+'</em></button>'+
      '</div>'+
      '<div data-cs-virt-body>'+virtualListHtml(list,active,data,state.listScrollTop||0,560)+'</div>'+
      '</aside>';
    var orderPanel=order
      ?('<div class="cs-info-list">'+
        '<div><span>订单编号</span><strong title="'+esc(order.orderNo||'')+'">'+esc(order.orderNo)+'</strong></div>'+
        '<div><span>付款状�?/span><strong>'+esc(paymentStatusLabel(order))+'</strong></div>'+
        (order.paymentReviewedByName?('<div><span>审核�?/span><strong>'+esc(order.paymentReviewedByName)+'</strong></div>'):'')+
        (order.paymentReviewedAt?('<div><span>审核时间</span><strong>'+esc(fmtOrderDateTime(order.paymentReviewedAt))+'</strong></div>'):'')+
        (order.paymentRejectReason?('<div><span>拒绝原因</span><strong>'+esc(order.paymentRejectReason)+'</strong></div>'):'')+
        '<div><span>指定陪玩</span><strong>'+esc(order.companionName||'-')+'</strong></div>'+
        '<div><span>陪玩确认</span><strong>'+esc(companionAcceptLabel(order))+'</strong></div>'+
        '<div><span>确认时间</span><strong>'+esc(order.acceptedAt?fmtChatTime(order.acceptedAt):'-')+'</strong></div>'+
        '<div><span>拒绝原因</span><strong>'+esc((/无法接单[�?]?\s*(.+)/.exec(String(order.cancelReason||order.note||''))||[])[1]||'-')+'</strong></div>'+
        '<div><span>当前处理�?/span><strong>'+esc(active&&active.currentServiceName?active.currentServiceName:'待接�?)+'</strong></div>'+
        '<div><span>游戏</span><strong>'+esc(order.game||'-')+'</strong></div>'+
        '<div><span>订单金额</span><strong>'+money(order.totalAmount)+'</strong></div>'+
        (order.platformFee!=null&&order.platformFee!==''?'<div><span>平台手续�?/span><strong>'+money(order.platformFee)+(order.platformFeeRate!=null?' ('+esc(order.platformFeeRate)+'%)':'')+'</strong></div>':'')+
        (order.bossCommissionAmount!=null&&Number(order.bossCommissionAmount)>0?'<div><span>Boss 分成</span><strong>'+money(order.bossCommissionAmount)+(order.bossCommissionRate!=null?' ('+esc(order.bossCommissionRate)+'% · 平台手续费内)':'')+'</strong></div>':'')+
        (order.companionIncome!=null&&order.companionIncome!==''?'<div><span>陪玩收入</span><strong>'+money(order.companionIncome)+'</strong></div>':'')+
        (order.settlementNote?'<div><span>结算说明</span><strong>'+esc(order.settlementNote)+'</strong></div>':'')+
        '<div><span>订单状�?/span><strong>'+esc(order.statusText||'-')+'</strong></div>'+
        (order.needsReassign?'<div><span>待处�?/span><strong style="color:#ff6b7a">需要重新安�?/strong></div>':'')+
        '</div><button class="cs-btn" type="button" data-route="/customer-service/orders">查看订单</button>')
      :(!activeProduct?'<div class="cs-empty">暂无关联订单</div>':'');
    return '<div class="cs-chat-layout'+(listOpen?' list-open':'')+'">'+
      (listOpen?'<div class="cs-chat-list-backdrop" data-close-conv-list></div>':'')+
      listHtml+
      '<section class="cs-chat-main">'+
      (active
        ?('<header class="cs-chat-head">'+
          '<div class="cs-chat-head-main">'+
          '<button class="cs-btn cs-icon-btn cs-back-list" type="button" data-open-conv-list>列表</button>'+
          '<div><h2>'+esc(activeTitle||'老板')+'</h2>'+
          '<p>'+(bossLabel?'编号 '+esc(bossLabel)+' · ':'')+(active.orderNo?'订单 '+esc(active.orderNo)+' · ':'')+esc(isClosed?'已结�?:(active.currentServiceId?(active.currentServiceName||'接待�?):'待接�?))+'</p></div></div>'+
          takeBtn+
          '</header>'+
          '<div class="cs-chat-messages">'+threadChromeHtml(active.id,msgs.length)+(lockedActive?lockPanelHtml(active):'')+(msgs.length?msgs.map(messageHtml).join(''):(lockedActive||threadChromeHtml(active.id,0)?'':'<div class="cs-empty">暂无消息</div>'))+'</div>'+
          composerHtml)
        :'<div class="cs-empty cs-pick-session">请从左侧选择会话<button class="cs-btn primary" style="margin-top:12px" type="button" data-open-conv-list>打开会话列表</button></div>')+
      '</section>'+
      '<aside class="cs-chat-side"><h3>订单 / 商品资料</h3>'+(activeProduct?productCardHtml(activeProduct):'')+orderPanel+'</aside></div>';
  }
  function messageHtml(m){
    var when=fmtChatTime(m.createdAt||m.created_at);
    var senderRole=String(m.senderRole||m.sender_role||'').toLowerCase();
    var senderId=String(m.senderId||m.sender_id||'').trim();
    var system=senderRole==='system'||m.messageType==='system'||m.message_type==='system';
    var mine=!system&&(senderRole==='customer_service'||senderRole==='service'||senderId===myServiceId());
    if(m.messageType==='product_card'||m.message_type==='product_card'){
      var card=parseProductCard(m.content);
      if(card)return '<div class="cs-msg '+(mine?'mine':'')+'">'+productCardHtml(card)+'<small>'+esc(when)+'</small></div>';
    }
    if(m.messageType==='companion_card'||m.message_type==='companion_card'||(String(m.content||'').trim().charAt(0)==='{'&&/companionId|companion_card/.test(String(m.content||'')))){
      try{
        var cc=typeof m.content==='string'?JSON.parse(m.content):m.content;
        if(cc&&(cc.type==='companion_card'||cc.companionId)){
          return '<div class="cs-msg '+(mine?'mine':'')+'"><div class="cs-product-card" style="display:flex;gap:10px"><img src="'+esc(cc.avatarUrl||'')+'" alt="" style="width:52px;height:52px;border-radius:12px;object-fit:cover" onerror="this.style.display=\'none\'"><div><strong>'+esc(cc.nickname||'陪玩')+'</strong><p style="margin:4px 0;font-size:12px">ID '+esc(cc.companionCode||cc.companionId||'-')+' · '+esc(cc.level||'-')+' · '+esc(cc.game||'-')+' · '+money(cc.unitPrice||0)+'</p><p style="margin:0;font-size:12px">标签�?+esc(cc.tags||'-')+'</p><a class="cs-btn" href="'+esc(cc.detailUrl||'#')+'" target="_blank" rel="noopener">查看详情</a></div></div><small>'+esc(when)+'</small></div>';
        }
      }catch(e){}
    }
    var who=mine?(m.senderName||m.sender_name||'客服'):(system?'':(m.senderName||m.sender_name||(senderRole==='boss'?'老板':(senderRole==='companion'?'陪玩':''))));
    var Media=window.MCJChatMedia;
    var isImg=Media&&Media.isImageMessage(m);
    var body=isImg?Media.imageBubbleHtml(Media.imageUrlOf(m)||'',esc,{
      createdAt:m.createdAt||m.created_at,
      storageRef:m.storageRef||m.storage_ref||(Media.storageRefOf?Media.storageRefOf(m):'')||'',
      conversationId:m.conversationId||m.conversation_id||state.activeConversation||''
    }):('<p>'+esc(m.content||'')+'</p>');
    var isImgPending=(m.messageType==='image'||m.message_type==='image');
    var pending=m._pending?(isImgPending?' · 上传中�?:' · 发送中�?):'';
    var failed=m._failed?' · 发送失�?<button type="button" class="cs-link" data-retry-img="'+esc(m._localId||m.id||'')+'">重试</button>':'';
    return '<div class="cs-msg '+(mine?'mine':'')+(system?' system':'')+(m._failed?' failed':'')+'" data-msg-id="'+esc(m.id||m._localId||'')+'">'+(who?'<strong>'+esc(who)+'</strong>':'')+body+'<small>'+esc(when)+pending+failed+'</small></div>';
  }  var giftOrdersState={loading:false,orders:[],filter:'under_review',error:'',proofMap:{}};
  function giftOrderStatusLabel(st){
    return ({pending_payment:'待付�?,payment_submitted:'已提交付�?,under_review:'待审�?,approved:'已通过',rejected:'已拒�?,cancelled:'已取�?})[st]||st||'-';
  }
  function hydrateGiftProofThumbs(orders){
    (orders||[]).forEach(function(o){
      if(!o||!o.id)return;
      if(giftOrdersState.proofMap[o.id])return;
      if(o.paymentProofUrl){
        giftOrdersState.proofMap[o.id]=o.paymentProofUrl;
        return;
      }
      giftOrdersState.proofMap[o.id]='__loading__';
      api('get_gift_order_proof',{id:o.id}).then(function(res){
        giftOrdersState.proofMap[o.id]=res.paymentProofUrl||'';
        var btn=root.querySelector('[data-gift-proof-thumb="'+o.id+'"]');
        if(!btn)return;
        var url=giftOrdersState.proofMap[o.id];
        if(url){
          btn.innerHTML='<img class="cs-proof-thumb" src="'+esc(url)+'" alt="付款凭证" loading="lazy">';
          btn.setAttribute('data-proof-lightbox',url);
        }else{
          btn.innerHTML='<span class="cs-btn ghost cs-proof-fallback">无截�?/span>';
        }
      }).catch(function(){
        giftOrdersState.proofMap[o.id]='';
        var btn=root.querySelector('[data-gift-proof-thumb="'+o.id+'"]');
        if(btn)btn.innerHTML='<span class="cs-btn ghost cs-proof-fallback">加载失败</span>';
      });
    });
  }
  function loadGiftOrders(){
    giftOrdersState.loading=true;giftOrdersState.error='';paint();
    api('list_gift_orders',{status:giftOrdersState.filter||'under_review'}).then(function(res){
      giftOrdersState.orders=Array.isArray(res.orders)?res.orders:[];
      giftOrdersState.loading=false;paint();
      hydrateGiftProofThumbs(giftOrdersState.orders);
    }).catch(function(err){
      giftOrdersState.loading=false;giftOrdersState.error=err.message||'加载失败';paint();
    });
    api('mark_staff_notifications_read',{kinds:['gift_proof']}).catch(function(){});
  }
  function giftOrdersHtml(){
    if(!giftOrdersState._booted){giftOrdersState._booted=true;setTimeout(loadGiftOrders,0)}
    var filters=[['all','全部'],['under_review','待审�?],['approved','已通过'],['rejected','已拒�?]];
    var tabs=filters.map(function(f){
      return '<button type="button" class="cs-btn'+(giftOrdersState.filter===f[0]?' active':'')+'" data-gift-filter="'+f[0]+'">'+f[1]+'</button>';
    }).join('');
    var body='';
    if(giftOrdersState.loading) body='<div class="cs-card">加载礼物订单�?/div>';
    else if(giftOrdersState.error) body='<div class="cs-card">'+esc(giftOrdersState.error)+' <button class="cs-btn" data-gift-reload>重试</button></div>';
    else if(!giftOrdersState.orders.length) body='<div class="cs-card">暂无礼物订单</div>';
    else {
      var rows=giftOrdersState.orders.map(function(o){
        var proof=giftOrdersState.proofMap[o.id]||o.paymentProofUrl||'';
        var proofCell=proof&&proof!=='__loading__'
          ?('<button type="button" class="cs-proof-thumb-btn" data-gift-proof-thumb="'+esc(o.id)+'" data-proof-lightbox="'+esc(proof)+'" title="查看付款截图"><img class="cs-proof-thumb" src="'+esc(proof)+'" alt="付款凭证" loading="lazy"></button>')
          :('<button type="button" class="cs-proof-thumb-btn" data-gift-proof-thumb="'+esc(o.id)+'" data-gift-proof="'+esc(o.id)+'" title="加载付款截图"><span class="cs-btn ghost cs-proof-fallback">'+(proof==='__loading__'?'加载中�?:'加载截图')+'</span></button>');
        var actions=(o.status==='under_review'||o.status==='payment_submitted')
          ?('<button class="cs-btn primary" data-gift-approve="'+esc(o.id)+'" data-gift-name="'+esc(giftLabel(o.giftName))+'">通过</button> <button class="cs-btn danger" data-gift-reject="'+esc(o.id)+'">拒绝</button>')
          :'';
        var focusGift='';
        try{focusGift=new URLSearchParams(location.search).get('id')||'';}catch(eGift){}
        var sender=personLabel(o.senderName,o.senderBossId);
        var receiver=personLabel(o.receiverName,o.receiverCompanionId);
        var gname=giftLabel(o.giftName);
        var no=orderNoLabel(o);
        var when=fmtOrderDateTime(o.createdAt||o.paymentProofUploadedAt);
        var st=giftOrderStatusLabel(o.status);
        return {
          tr:'<tr data-gift-order="'+esc(o.id)+'"'+(focusGift&&focusGift===String(o.id)?' class="cs-row-focus"':'')+'>'+
            '<td>'+esc(no)+'</td>'+
            '<td>'+esc(sender)+'</td>'+
            '<td>'+esc(receiver)+'</td>'+
            '<td>'+esc(gname)+(o.quantity?' ×'+esc(o.quantity):'')+'</td>'+
            '<td>'+esc(o.totalAmount)+' 猫粮</td>'+
            '<td>'+proofCell+'</td>'+
            '<td>'+esc(when)+'</td>'+
            '<td>'+esc(st)+(o.rejectReason?'<br><small>'+esc(o.rejectReason)+'</small>':'')+'</td>'+
            '<td><div class="cs-actions">'+actions+' <button class="cs-btn ghost" type="button" data-gift-detail="'+esc(o.id)+'">详情</button></div></td></tr>',
          card:'<article class="cs-gift-card'+(focusGift&&focusGift===String(o.id)?' cs-row-focus':'')+'" data-gift-order="'+esc(o.id)+'">'+
            '<header><strong>'+esc(no)+'</strong><em>'+esc(st)+'</em></header>'+
            '<dl>'+
            '<div><dt>陪玩</dt><dd>'+esc(receiver)+'</dd></div>'+
            '<div><dt>送礼用户</dt><dd>'+esc(sender)+'</dd></div>'+
            '<div><dt>礼物</dt><dd>'+esc(gname)+(o.quantity?' ×'+esc(o.quantity):'')+'</dd></div>'+
            '<div><dt>金额</dt><dd>'+esc(o.totalAmount)+' 猫粮</dd></div>'+
            '<div><dt>创建时间</dt><dd>'+esc(when)+'</dd></div>'+
            '</dl>'+
            '<div class="cs-gift-card-actions">'+proofCell+actions+'<button class="cs-btn ghost" type="button" data-gift-detail="'+esc(o.id)+'">详情</button></div></article>'
        };
      });
      body='<section class="cs-table-wrap cs-gift-table-wrap"><table class="cs-table"><thead><tr><th>订单编号</th><th>送礼用户</th><th>陪玩</th><th>礼物</th><th>金额</th><th>凭证</th><th>创建时间</th><th>状�?/th><th>操作</th></tr></thead><tbody>'+
        rows.map(function(r){return r.tr;}).join('')+'</tbody></table></section>'+
        '<div class="cs-gift-card-list">'+rows.map(function(r){return r.card;}).join('')+'</div>';
    }
    return '<p class="cs-gift-head-note">审核付款截图；通过后礼物到账并进入礼物墙�?/p>'+
      '<div class="cs-actions cs-gift-filters">'+tabs+'<button class="cs-btn" data-gift-reload>刷新</button></div>'+body;
  }
  var reviewBadges={giftOrders:0,recharges:0,loaded:false,busy:false,timer:null};
  function reviewBadgeHtml(key){
    if(key!=='giftOrders'&&key!=='recharges')return '';
    var n=Number(reviewBadges[key]||0)||0;
    return '<b class="cs-nav-unread" data-nav-review="'+key+'"'+(n?'':' hidden')+'>'+(n>99?'99+':String(n||''))+'</b>';
  }
  function paintReviewBadges(){
    Array.prototype.forEach.call(root.querySelectorAll('[data-nav-review]'),function(el){
      var n=Number(reviewBadges[el.getAttribute('data-nav-review')]||0)||0;
      el.textContent=n>99?'99+':String(n||'');
      if(n)el.removeAttribute('hidden');else el.setAttribute('hidden','');
    });
  }
  function showReviewNotice(text,path){
    var el=document.getElementById('csReviewNotice');
    if(!el){
      el=document.createElement('button');
      el.type='button';
      el.id='csReviewNotice';
      el.className='cs-review-notice';
      el.addEventListener('click',function(){
        var p=el.getAttribute('data-path');
        if(el.parentNode)el.parentNode.removeChild(el);
        if(p)go(p);
      });
      document.body.appendChild(el);
    }
    el.setAttribute('data-path',path);
    el.textContent=text+' · 点击查看';
    clearTimeout(el._t);
    el._t=setTimeout(function(){if(el.parentNode)el.parentNode.removeChild(el);},10000);
  }
  function refreshReviewBadges(){
    if(reviewBadges.busy||!state.session||!state.session.token||isLoginView())return Promise.resolve();
    reviewBadges.busy=true;
    return api('review_badges',{}).then(function(res){
      var c=(res&&res.counts)||{};
      var nextRecharge=Number(c.recharges||0)||0, nextGift=Number(c.giftOrders||0)||0;
      if(reviewBadges.loaded){
        if(nextRecharge>reviewBadges.recharges&&state.route!=='recharges'){
          var pno=String((res&&res.latestRechargePaymentNo)||'');
          showReviewNotice('新充值申请待审核�?+nextRecharge+'�?,pno?('/customer-service/recharges?paymentNo='+encodeURIComponent(pno)):'/customer-service/recharges');
        }
        else if(nextGift>reviewBadges.giftOrders&&state.route!=='giftOrders')showReviewNotice('新礼物申请待审核�?+nextGift+'�?,'/customer-service/gift-orders');
      }
      reviewBadges.recharges=nextRecharge;reviewBadges.giftOrders=nextGift;reviewBadges.loaded=true;
      paintReviewBadges();
      paintWorkQueue();
    }).catch(function(){}).then(function(){reviewBadges.busy=false;});
  }
  function startReviewBadgePoll(){
    if(reviewBadges.timer)return;
    refreshReviewBadges();
    reviewBadges.timer=setInterval(function(){if(!document.hidden)refreshReviewBadges();},30000);
    document.addEventListener('visibilitychange',function(){if(!document.hidden)refreshReviewBadges();});
  }
  var rechargesState={loading:false,items:[],filter:'pending_review',error:'',busyId:''};
  function rechargeStatusLabel(st){
    return ({pending_payment:'待付�?,pending_review:'待审�?,paid:'已到�?,credited:'已到�?,rejected:'已拒�?,cancelled:'已取�?,expired:'已过�?})[st]||st||'-';
  }
  function rechargeMethodLabel(m){
    return ({tng:"Touch 'n Go",touchngo:"Touch 'n Go",duitnow:'DuitNow',bank:'银行转账',bank_transfer:'银行转账',fpx:'FPX',manual:'线下转账'})[String(m||'').toLowerCase()]||m||'-';
  }
  function loadRecharges(){
    rechargesState.loading=true;rechargesState.error='';paint();
    api('list_recharges',{status:rechargesState.filter||'pending_review'}).then(function(res){
      rechargesState.items=Array.isArray(res.items)?res.items:[];
      rechargesState.loading=false;paint();
    }).catch(function(err){
      rechargesState.loading=false;rechargesState.error=err.message||'加载失败';paint();
    });
    api('mark_staff_notifications_read',{kinds:['recharge_proof']}).catch(function(){});
  }
  function rechargesHtml(){
    if(!rechargesState._booted){rechargesState._booted=true;setTimeout(loadRecharges,0)}
    var filters=[['pending_review','待审�?],['paid','已到�?],['rejected','已拒�?]];
    var tabs=filters.map(function(f){
      return '<button type="button" class="cs-btn'+(rechargesState.filter===f[0]?' active':'')+'" data-recharge-filter="'+f[0]+'">'+f[1]+(f[0]==='pending_review'&&reviewBadges.recharges?' ('+reviewBadges.recharges+')':'')+'</button>';
    }).join('');
    var focus='';
    try{focus=new URLSearchParams(location.search).get('paymentNo')||'';}catch(e){}
    var body='';
    if(rechargesState.loading&&!rechargesState.items.length) body='<div class="cs-card">加载充值记录�?/div>';
    else if(rechargesState.error) body='<div class="cs-card">'+esc(rechargesState.error)+' <button class="cs-btn" data-recharge-reload>重试</button></div>';
    else if(!rechargesState.items.length) body='<div class="cs-card">'+(rechargesState.filter==='pending_review'?'暂无待审核的充�?:'暂无记录')+'</div>';
    else body='<section class="cs-table-wrap"><table class="cs-table cs-recharge-table"><thead><tr><th>充值单�?/th><th>老板</th><th>金额</th><th>到账猫粮</th><th>付款方式</th><th>凭证</th><th>提交时间</th><th>状�?/th><th>审核</th><th>操作</th></tr></thead><tbody>'+
      rechargesState.items.map(function(r){
        var proofCell=r.proofUrl
          ?('<button type="button" class="cs-proof-thumb-btn" data-proof-lightbox="'+esc(r.proofUrl)+'" title="查看付款截图"><img class="cs-proof-thumb" src="'+esc(r.proofUrl)+'" alt="付款凭证" loading="lazy"></button>')
          :'<span class="cs-proof-fallback">'+(r.hasProof?'截图不可�?:'未上�?)+'</span>';
        var busy=rechargesState.busyId===r.paymentNo;
        var actions=r.status==='pending_review'
          ?('<button class="cs-btn primary" data-recharge-approve="'+esc(r.paymentNo)+'"'+(busy||!r.hasProof?' disabled':'')+'>'+(busy?'处理中�?:'通过')+'</button> <button class="cs-btn danger" data-recharge-reject="'+esc(r.paymentNo)+'"'+(busy?' disabled':'')+'>拒绝</button>')
          :'-';
        var reviewer=r.reviewedByStaffName?esc(r.reviewedByStaffName)+'<br><small>'+esc(fmtOrderDateTime(r.reviewedAt||r.creditedAt))+'</small>':'-';
        var bonus=Number(r.bonusCatFood||0)>0?'<br><small>含赠�?'+esc(r.bonusCatFood)+'</small>':'';
        return '<tr data-recharge-row="'+esc(r.paymentNo)+'"'+(focus&&focus===r.paymentNo?' class="cs-row-focus"':'')+'>'+
          '<td>'+esc(r.paymentNo)+'</td>'+
          '<td>'+esc(r.bossName||'-')+(r.bossEmail?'<br><small>'+esc(r.bossEmail)+'</small>':'')+'</td>'+
          '<td>RM '+esc(Number(r.amountRm||0).toFixed(2))+'</td>'+
          '<td>'+esc(r.totalCatFood)+bonus+'</td>'+
          '<td>'+esc(r.paymentMethodName||rechargeMethodLabel(r.paymentMethod))+'</td>'+
          '<td>'+proofCell+'</td>'+
          '<td>'+esc(fmtOrderDateTime(r.submittedAt||r.createdAt))+'</td>'+
          '<td>'+esc(rechargeStatusLabel(r.status))+(r.rejectReason?'<br><small>'+esc(r.rejectReason)+'</small>':'')+'</td>'+
          '<td>'+reviewer+'</td>'+
          '<td><div class="cs-actions">'+actions+'</div></td></tr>';
      }).join('')+'</tbody></table></section>';
    return '<div class="cs-page-head"><div><h2>充值审�?/h2><p>核对付款截图与金额；通过后猫粮自动入账（同一笔只会入账一次），拒绝不会入账并通知老板�?/p></div></div>'+
      '<div class="cs-actions" style="margin-bottom:12px">'+tabs+'<button class="cs-btn" data-recharge-reload>刷新</button></div>'+body;
  }
  function isGrabHallOrder(o){
    if(!o||o.companionId||o.isMultiGroupChild||o.parentOrderId||o.parent_order_id)return false;
    var st=String(o.status||'');
    var assignment=String(o.assignmentType||'').toLowerCase();
    var isPublic=assignment==='public'||assignment==='open'||assignment==='open_grab'||!assignment||o.orderType==='open_grab';
    return isPublic&&(st==='pending'||st==='waiting_boss_confirm');
  }
  function grabShareLink(orderId){
    try{
      return location.origin+'/g/'+encodeURIComponent(orderId);
    }catch(e){
      return '/g/'+encodeURIComponent(orderId);
    }
  }
  function grabHallHtml(){
    var rows=((state.data&&state.data.orders)||[]).filter(isGrabHallOrder).slice().sort(function(a,b){
      return Number(b.grabCount||0)-Number(a.grabCount||0)||String(b.updatedAt||b.createdAt||'').localeCompare(String(a.updatedAt||a.createdAt||''));
    });
    var cards=rows.map(function(o){
      var income=o.companionIncome!=null?o.companionIncome:o.totalAmount;
      return '<article class="cs-order-card cs-grab-card" data-order-status="'+esc(o.status)+'">'+
        '<div class="cs-order-top"><div class="cs-order-id"><span class="cs-order-kicker">抢单订单</span><strong>'+esc(o.orderNo||o.id)+'</strong></div><span class="cs-order-tag cs-tag-grab">抢单�?· '+(o.grabCount||0)+' �?/span></div>'+
        '<div class="cs-order-hero"><div class="cs-order-amount"><span>订单金额</span><b>'+money(o.totalAmount)+'</b></div><div class="cs-order-svc"><span>服务</span><b>'+esc(o.game||o.title||'-')+(o.hours!=null?' · '+esc(String(o.hours))+'h':'')+'</b></div></div>'+
        '<div class="cs-order-meta"><span>老板 <b>'+esc(sanitizeBossLabel(o.bossName,publicBossCode(o))||'-')+'</b></span><span>报酬参�?<b>'+money(income)+'</b></span><span>创建 <b>'+esc(fmtOrderDateTime(o.createdAt))+'</b></span></div>'+
        '<div class="cs-op-panel cs-order-primary">'+
          '<button class="cs-btn primary" type="button" data-view-grabs="'+esc(o.id)+'">抢单进度 ('+(o.grabCount||0)+')</button>'+
          '<button class="cs-btn" type="button" data-view-grabs="'+esc(o.id)+'">确认指定</button>'+
          '<button class="cs-btn ghost" type="button" data-copy-grab-link="'+esc(o.id)+'">复制抢单链接</button>'+
          '<button class="cs-btn ghost" type="button" data-share-grab-wechat="'+esc(o.id)+'">转发微信</button>'+
          '<button class="cs-btn danger" type="button" data-cancel-grab-hall="'+esc(o.id)+'">撤回抢单</button>'+
        '</div></article>';
    }).join('');
    var publishHint='<div class="cs-dev-note"><strong>发布到抢单大�?/strong><span>待付款公开单在「订单处理」点确认收款后会进入本大厅；也可在代下单时选择「发布到抢单大厅」。此处与陪玩端共用真实订单数据�?/span></div>';
    return '<div class="cs-page-head cs-dash-head"><div><h2>抢单大厅管理</h2><p>正在抢单 '+rows.length+' �?· 真实数据</p></div><div class="cs-actions"><button class="cs-btn" data-route="/customer-service/orders">订单处理</button><button class="cs-btn" data-refresh>刷新</button></div></div>'+
      publishHint+
      '<div class="cs-order-list">'+(rows.length?cards:'<div class="cs-empty">当前没有正在抢单的订�?/div>')+'</div>';
  }
  function ordersHtml(){
    var q=String(state.orderQuery||'').trim().toLowerCase();
    var group=String(state.orderGroup||'');
    var rows=((state.data&&state.data.orders)||[]).slice().filter(function(o){
      if(state.orderFilter==='payment_review'){if(!o.paymentReview)return false;}
      else if(state.orderFilter==='awaiting_payment'){if(o.status!=='awaiting_payment'||o.paymentReview)return false;}
      else if(state.orderFilter&&o.status!==state.orderFilter)return false;
      if(o.isMultiGroupChild||o.parentOrderId||o.parent_order_id)return false;
      var st=String(o.status||'');
      var hall=(!o.companionId)&&((String(o.assignmentType||'').toLowerCase()==='public')||!o.assignmentType||o.orderType==='open_grab'||st==='pending'||st==='waiting_boss_confirm')&&(st==='pending'||st==='waiting_boss_confirm');
      if(group==='archive'){
        if(!o.csArchived)return false;
      }else{
        if(o.csArchived)return false;
        if(!orderMatchesGroup(o, st, hall, group))return false;
      }
      if(q&&orderSearchText(o, o.paymentReview?'待人工审�?:(hall?'抢单�?:(o.statusText||st))).indexOf(q)<0)return false;
      return true;
    });
    rows.sort(function(a,b){
      return String(b.createdAt||b.updatedAt||'').localeCompare(String(a.createdAt||a.updatedAt||''));
    });
    var statuses=(state.data&&state.data.orderStatuses)||{};
    var archivedCount=((state.data&&state.data.orders)||[]).filter(function(o){return o.csArchived&&!o.isMultiGroupChild&&!o.parentOrderId&&!o.parent_order_id;}).length;
    var chips=[['','全部'],['todo','待处�?],['run','进行�?],['done','已完�?],['cancel','已取�?],['archive','历史归档'+(archivedCount?'('+archivedCount+')':'')]].map(function(item){
      return '<button type="button" class="cs-order-chip'+(group===item[0]?' active':'')+'" data-order-group="'+item[0]+'">'+item[1]+'</button>';
    }).join('');
    var empty=group==='archive'?'<div class="cs-empty">暂无已归档的取消订单</div>':'<div class="cs-empty">暂无订单</div>';
    var batchBar=group==='cancel'&&rows.length
      ?('<div class="cs-order-batch"><label class="cs-batch-check"><input type="checkbox" data-archive-select-all> 全选本页已取消</label><button type="button" class="cs-btn ghost" data-archive-batch>批量移除记录</button><span class="cs-note">仅从客服日常列表隐藏，不删除财务数据</span></div>')
      :'';
    return '<div class="cs-page-head cs-dash-head"><div><h2>订单处理</h2><p>�?'+rows.length+' �?+(group==='archive'?' · 历史归档':'')+'</p></div><div class="cs-actions"><button class="cs-btn" data-route="/customer-service/create-order">代下�?/button><button class="cs-btn" data-refresh>刷新</button></div></div>'+
      '<div class="cs-order-tools"><input class="cs-order-search" data-order-query value="'+esc(state.orderQuery||'')+'" placeholder="搜索订单号、老板、陪玩、游戏、状�? autocomplete="off">'+
      '<div class="cs-order-chips">'+chips+'</div>'+
      '<select data-order-filter><option value="">全部状�?/option>'+Object.keys(statuses).map(function(k){return '<option value="'+esc(k)+'" '+(state.orderFilter===k?'selected':'')+'>'+esc(statuses[k])+'</option>';}).join('')+'</select></div>'+
      batchBar+
      '<div class="cs-order-list">'+(rows.length?rows.map(orderCard).join(''):empty)+'</div>'+
      '<section class="cs-table-wrap cs-orders-table-wrap"><table class="cs-table cs-orders-table"><thead><tr><th class="cs-col-check"></th><th class="cs-col-no">订单编号</th><th class="cs-col-boss">老板</th><th class="cs-col-companion">陪玩</th><th class="cs-col-game">游戏</th><th class="cs-col-amount">金额</th><th class="cs-col-status">状�?/th><th class="cs-col-time">创建时间</th><th class="cs-col-actions">操作</th></tr></thead><tbody>'+(rows.length?rows.map(orderRow).join(''):'<tr><td colspan="9">'+empty+'</td></tr>')+'</tbody></table></section>';
  }
  function compensationHtml(){
    var bosses=(state.data&&state.data.bosses)||[];
    var policy=(state.data&&state.data.compensationPolicy)||{};
    var allow=policy.allowCsApply!==false;
    var allowed=policy.allowedOrderStatuses||['in_progress','confirmed','completed'];
    var orders=((state.data&&state.data.orders)||[]).filter(function(o){return allowed.indexOf(o.status)>=0;});
    if(!allow){
      return '<div class="cs-page-head"><div><h2>申请补偿</h2><p>管理员已关闭客服补偿申请�?/p></div></div><div class="cs-empty">当前不可申请补偿</div>';
    }
    return '<div class="cs-page-head"><div><h2>申请补偿</h2><p>仅进行中 / 已完成订单可申请；管理员审核通过后才会入账赠送猫粮�?/p></div></div><form class="cs-card cs-form" data-compensation-form><label>老板 UID / 选择老板<select name="boss_id" required><option value="">请选择老板</option>'+bosses.map(function(b){return '<option value="'+esc(b.id)+'">'+esc(b.bossUid||b.uid||'')+' / '+esc(b.name)+'</option>'}).join('')+'</select></label><label>或输入老板 UID<input name="boss_uid" placeholder="MCJ00001"></label><label>关联订单<select name="related_order_id"><option value="">可选（建议选择�?/option>'+orders.map(function(o){return '<option value="'+esc(o.id)+'">'+esc(o.orderNo)+' / '+esc(o.bossName)+' / '+esc(o.statusText||o.status)+'</option>'}).join('')+'</select></label><label>类型<select name="request_type"><option value="bad_review">差评安抚</option><option value="after_sale">售后补偿</option><option value="activity">活动奖励</option><option value="other">其他</option></select></label><label>建议补偿猫粮<input name="suggested_amount" type="number" min="1" required></label><label>差评或投诉原�?textarea name="reason" required></textarea></label><label>客服说明<textarea name="staff_note"></textarea></label><button class="cs-btn primary" type="submit">提交申请</button></form>';
  }
  function canApplyCompensation(o){
    var policy=(state.data&&state.data.compensationPolicy)||{};
    if(policy.allowCsApply===false)return false;
    var allowed=policy.allowedOrderStatuses||['in_progress','confirmed','completed'];
    return allowed.indexOf(String(o&&o.status||''))>=0;
  }
  function openOrderConv(orderId){
    var list=(state.data&&state.data.conversations)||[];
    var hit=list.find(function(c){return c.orderId===orderId;});
    if(hit){
      state.activeConversation=hit.id;
      state.convFilter=convBucket(hit);
      state.showConversationList=false;
      go('/customer-service/conversations');
      loadActiveConversationMessages(hit.id);
      return;
    }
    toast('未找到关联会话，请到会话池查�?);
    go('/customer-service/conversations');
  }
  function openOrderDetailModal(o, mode){
    mode=mode||'detail';
    var title=mode==='cancel'?'取消原因':(mode==='refund'?'退款详�?:(mode==='pay'?'付款记录':(mode==='review'?'评价':'订单详情')));
    var rows=[
      ['订单编号',o.orderNo||'-'],
      ...(o.isRenewal?[['续单','�?+(o.renewalSourceOrderNo?' · 原订�?'+o.renewalSourceOrderNo:'')],['服务小时',o.hours!=null?String(o.hours):'-']]:[]),
      ['状�?,o.statusText||o.status||'-'],
      ['老板',sanitizeBossLabel(o.bossName,publicBossCode(o))],
      ['陪玩',o.companionName||'-'],
      ['游戏',o.game||'-'],
      ['订单金额',money(o.totalAmount)],
      ['平台手续�?,o.platformFee!=null?money(o.platformFee)+(o.platformFeeRate!=null?' ('+o.platformFeeRate+'%)':''):'-'],
      ['Boss 分成',o.bossCommissionAmount!=null?money(o.bossCommissionAmount)+(o.bossCommissionRate!=null?' · '+o.bossCommissionRate+'%':''):'-'],
      ['陪玩收入',o.companionIncome!=null?money(o.companionIncome):'-'],
      ['结算说明',o.settlementNote||(Number(o.bossCommissionAmount)>0?'历史 Boss 分成记录（新订单已停止直属分成）':'-')],
      ['创建时间',fmtOrderDateTime(o.createdAt)]
    ];
    if(o.csArchived)rows.push(['列表归档','已归�?· '+fmtOrderDateTime(o.csArchivedAt)+(o.csArchivedByName?' · '+o.csArchivedByName:'')]);
    if(mode==='cancel')rows.push(['取消原因',o.cancelReason||o.note||'-']);
    if(mode==='refund'){
      rows.push(['退款状�?,o.statusText||o.status||'-']);
      rows.push(['退款说�?,o.refundNote||o.note||'-']);
    }
    if(mode==='pay'){
      rows.push(['付款状�?,paymentStatusLabel(o)]);
      rows.push(['支付时间',fmtOrderDateTime(o.paidAt||o.acceptedAt)]);
      rows.push(['审核�?,o.paymentReviewedByName||'-']);
      if(o.paymentReviewedByStaffId)rows.push(['审核人ID',o.paymentReviewedByStaffId]);
      rows.push(['审核时间',fmtOrderDateTime(o.paymentReviewedAt)]);
      if(o.paymentRejectReason)rows.push(['拒绝原因',o.paymentRejectReason]);
    }
    if(mode==='review')rows.push(['评价',o.reviewText||o.rating||'暂无评价']);
    if(String(o.voiceMode||o.voice_mode||'')==='discord'){
      rows.push(['语音方式','Discord 语音�?]);
      rows.push(['老板账号 ID',o.bossUid||'-']);
      rows.push(['陪玩 ID',o.companionCode||'-']);
      rows.push(['Discord 麦克�?联系信息',o.discordUsername||'未填�?]);
      rows.push(['Discord 对接状�?,o.discordDeskStatus||'未到填写阶段']);
    }
    var hasProof=!(o.paymentWalletHold&&!o.paymentProofUrl)&&((o.paymentProofUrl&&!/^proof:/i.test(String(o.paymentProofUrl||'')))||o.paymentReceiptId||o.paymentReview);
    var proof=(mode==='pay'||mode==='refund')&&hasProof
      ?('<div style="margin-top:12px"><button type="button" class="cs-btn ghost" data-proof-lightbox="'+(esc(o.paymentProofUrl||''))+'" data-proof-order-id="'+esc(o.id)+'" data-proof-receipt-id="'+esc(o.paymentReceiptId||'')+'">查看凭证图片</button></div>')
      :'';
    var discordActions='';
    if(String(o.voiceMode||o.voice_mode||'')==='discord'){
      var discordName=String(o.discordUsername||'').trim();
      var discordCopy=discordName?'<button type="button" class="cs-btn" data-discord-copy="'+esc(discordName)+'">复制 Discord ID</button>':'';
      var discordInvite=o.discordDeskPhase==='waiting_invite'?'<button type="button" class="cs-btn primary" data-discord-invited="'+esc(o.id)+'">已邀请进入语音房</button>':'';
      if(discordCopy||discordInvite)discordActions='<div class="cs-actions" style="margin-top:12px">'+discordCopy+discordInvite+'</div>';
    }
    modal('<div class="cs-dialog-head"><h3>'+esc(title)+'</h3><button class="cs-btn ghost" type="button" data-close-modal>关闭</button></div><div class="cs-info-list">'+
      rows.map(function(r){return '<div><span>'+esc(r[0])+'</span><strong>'+esc(String(r[1]==null?'-':r[1]))+'</strong></div>';}).join('')+
      '</div>'+discordActions+(mode==='detail'?earlyFinishDetailHtml(o)+orderServiceStandardHtml(o):'')+proof, 'cs-sheet');
  }
  function orderServiceStandardHtml(o){
    var s=o&&o.serviceSnapshot;
    if(!s)return '';
    var rows=s.sections&&s.sections.length
      ?s.sections.map(function(sec){return '<div><span>'+esc(sec.label)+'</span><strong style="white-space:pre-wrap;font-weight:500;text-align:left">'+esc(sec.value)+'</strong></div>';}).join('')
      :'<div><span>服务标准</span><strong>下单时陪玩未填写详细标准（按'+esc(s.pricingUnit||'小时')+'计费�?/strong></div>';
    if(s.bossRank&&s.bossRank.rank)rows='<div data-order-boss-rank><span>老板段位</span><strong>'+esc((s.bossRank.game?s.bossRank.game+' · ':'')+s.bossRank.rank)+'</strong></div>'+rows;
    if(s.requirements&&s.requirements.length){
      rows=(s.requirements.map(function(field){
        var val=Array.isArray(field.value)?field.value.join('�?):String(field.value||'');
        return '<div data-order-requirement><span>'+esc(field.name)+'</span><strong style="white-space:pre-wrap">'+esc(val||'-')+'</strong></div>';
      }).join(''))+rows;
    }
    return '<h4 style="margin:14px 0 6px">服务标准（下单时快照）�?'+esc(s.serviceName||o.game||'-')+'</h4>'+
      '<div class="cs-info-list" data-order-service-standard>'+rows+'</div>'+
      '<p class="cs-note" style="margin:6px 0 0">老板下单时看到的标准，陪玩之后修改不会影响本单；售后判定以此为准�?/p>';
  }
  function orderEarlyPending(o){
    if(!o)return false;
    if(o.completionPending)return true;
    var kids=o.children||o.allocations||[];
    return kids.some(function(c){return c&&(c.completionPending||c.earlyFinishPending);});
  }
  function orderView(o){
    var actions=[];
    var st=String(o.status||'');
    var isPublicHall=(!o.companionId)&&((String(o.assignmentType||'').toLowerCase()==='public')||!o.assignmentType||o.orderType==='open_grab'||st==='pending'||st==='waiting_boss_confirm');
    var inGrabHall=isPublicHall&&(st==='pending'||st==='waiting_boss_confirm')&&!o.companionId;
    var proofUrl=(!/^proof:/i.test(String(o.paymentProofUrl||''))?String(o.paymentProofUrl||''):'');
    var canShowProof=!!(o.paymentReview&&(o.paymentReceiptId||proofUrl));
    var proofBlock=canShowProof&&o.paymentWalletHold&&!proofUrl?'<div class="cs-proof-preview" data-wallet-hold><span class="cs-note">猫粮支付 · 已冻�?'+esc(String(o.totalAmount||o.amount||''))+' 猫粮（无需截图�?/span></div>':canShowProof?('<div class="cs-proof-preview"><button type="button" class="cs-proof-thumb-btn" data-proof-lightbox="'+esc(proofUrl)+'" data-proof-order-id="'+esc(o.id)+'" data-proof-receipt-id="'+esc(o.paymentReceiptId||'')+'" title="查看付款截图大图">'+(proofUrl?('<img class="cs-proof-thumb" src="'+esc(proofUrl)+'" alt="付款凭证" loading="lazy">'):('<span class="cs-btn ghost cs-proof-fallback">查看付款截图</span>'))+'</button></div>'):'';

    if(st==='awaiting_payment'){
      if(o.paymentReview){
        var isMultiParent=!!(o.isMultiGroupParent||(String(o.orderType||'').toLowerCase()==='multi_group'&&!o.parentOrderId&&!o.parent_order_id));
        if(isMultiParent||o.companionId){
          // Multi parent has no companionId but MUST call confirm_payment (not grab hall).
          actions.push('<button class="cs-btn primary" data-confirm-payment="'+esc(o.id)+'"'+(isMultiParent?' data-multi-confirm="1"':'')+'>'+(isMultiParent?'确认收款并通知陪玩':'确认收款')+'</button>');
        }else{
          actions.push('<button class="cs-btn primary" data-confirm-payment="'+esc(o.id)+'" data-send-hall="1">确认收款</button>');
        }
        actions.push('<button class="cs-btn danger" data-reject-payment-proof="'+esc(o.id)+'">驳回付款</button>');
      }else{
        actions.push('<span class="cs-note">等待老板扫码付款并上传截�?/span>');
        actions.push('<button class="cs-btn ghost" data-cancel-order="'+esc(o.id)+'">取消订单</button>');
      }
    }else if(inGrabHall){
      actions.push('<button class="cs-btn ghost" data-view-grabs="'+esc(o.id)+'">查看抢单人数('+(o.grabCount||0)+')</button>');
      actions.push('<button class="cs-btn primary" data-view-grabs="'+esc(o.id)+'">确认指定</button>');
      actions.push('<button class="cs-btn danger" data-cancel-grab-hall="'+esc(o.id)+'">取消抢单</button>');
    }else if(st==='claimed'){
      if((o.grabCount||0)>0)actions.push('<button class="cs-btn ghost" data-view-grabs="'+esc(o.id)+'">查看抢单�?'+(o.grabCount||0)+')</button>');
      actions.push('<button class="cs-btn warn" data-urge-companion="'+esc(o.id)+'">催单</button>');
      actions.push('<button class="cs-btn ghost" data-return-grab-hall="'+esc(o.id)+'">返回抢单大厅</button>');
      actions.push('<button class="cs-btn danger" data-cancel-order="'+esc(o.id)+'">取消订单</button>');
    }else if(st==='confirmed'){
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="detail">查看订单</button>');
      actions.push('<button class="cs-btn ghost" data-open-order-chat="'+esc(o.id)+'">打开会话</button>');
      actions.push('<button class="cs-btn primary" data-mark-in-progress="'+esc(o.id)+'">标记为服务中</button>');
    }else if(st==='in_progress'||orderEarlyPending(o)){
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="detail">查看订单</button>');
      actions.push('<button class="cs-btn ghost" data-open-order-chat="'+esc(o.id)+'">打开会话</button>');
      if(canApplyCompensation(o))actions.push('<button class="cs-btn warn" data-route="/customer-service/compensation" type="button">申请补偿</button>');
      if(o.completionPending||orderEarlyPending(o)){
        actions.push('<button class="cs-btn primary" data-cs-confirm-complete="'+esc(o.id)+'">帮老板确认完成</button>');
        actions.push('<button class="cs-btn ghost" data-complete-order="'+esc(o.id)+'">提前结束 / 改结�?/button>');
      }else{
        actions.push('<button class="cs-btn primary" data-cs-confirm-complete="'+esc(o.id)+'">帮老板完成订单</button>');
        actions.push('<button class="cs-btn warn" data-complete-order="'+esc(o.id)+'">提前结束订单</button>');
      }
    }else if(st==='completed'||st==='reviewed'){
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="detail">查看详情</button>');
      actions.push('<button class="cs-btn ghost" data-open-order-chat="'+esc(o.id)+'">查看聊天记录</button>');
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="pay">查看付款记录</button>');
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="review">查看评价</button>');
      if(st==='completed'&&canApplyCompensation(o)&&actions.length<4){
        /* keep max 4; compensation already covered when needed via dedicated page */
      }
    }else if(st==='cancelled'){
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="detail">查看详情</button>');
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="cancel">查看取消原因</button>');
      if(o.csArchived){
        actions.push('<button class="cs-btn ghost" data-unarchive-order="'+esc(o.id)+'">恢复到日常列�?/button>');
      }else{
        actions.push('<button class="cs-btn warn" data-archive-order="'+esc(o.id)+'">移除记录</button>');
      }
    }else if(st==='refunded'){
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="refund">查看退款详�?/button>');
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="pay">查看退款凭�?/button>');
    }else if(st==='refund_requested'){
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="refund">查看售后</button>');
      actions.push('<button class="cs-btn danger" data-refund-order="'+esc(o.id)+'">处理退�?/button>');
    }else{
      actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="detail">查看详情</button>');
    }

    // Soft cap for confirm/archive actions
    if(actions.length>6)actions=actions.slice(0,6);

    var orderConv=((state.data&&state.data.conversations)||[]).find(function(c){return c.orderId===o.id&&!isClosedConv(c);});
    if(orderConv&&isLockedByOther(orderConv)){
      actions=['<span class="cs-note">该订单正在由�?+esc(orderConv.assignedCsName||orderConv.currentServiceName||'其他客服')+'】处理中，当前仅可查看�?/span>'];
      if(inGrabHall)actions.push('<button class="cs-btn ghost" data-view-grabs="'+esc(o.id)+'">查看抢单人数('+(o.grabCount||0)+')</button>');
      else actions.push('<button class="cs-btn ghost" data-order-detail="'+esc(o.id)+'" data-detail-mode="detail">查看详情</button>');
      if(st==='in_progress'||orderEarlyPending(o)){
        actions.push('<button class="cs-btn primary" data-cs-confirm-complete="'+esc(o.id)+'">'+(o.completionPending||orderEarlyPending(o)?'帮老板确认完成':'帮老板完成订单')+'</button>');
      }else if(st==='confirmed'){
        actions.push('<button class="cs-btn primary" data-mark-in-progress="'+esc(o.id)+'">标记为服务中</button>');
      }
    }

    var statusLabel=o.paymentReview?'待人工审�?:(inGrabHall?'抢单�?:(st==='claimed'?'待陪玩确�?:(o.statusText||st)));
    var isMultiParentRow=!!(o.isMultiGroupParent||(String(o.orderType||'').toLowerCase()==='multi_group'&&!o.parentOrderId&&!o.parent_order_id));
    var companionCell=isMultiParentRow
      ?('多人主订�?+(o.title||o.description?'<br><small>'+esc(String(o.title||o.description||'').slice(0,36))+'</small>':''))
      :esc(o.companionName||'-');
    var statusCell=esc(statusLabel)+(orderEarlyPending(o)?'<br><small data-early-pending>待处理提前结�?/small>':'')+(o.needsReassign?'<br><small style="color:#f59e0b">'+(esc(o.reassignHint||'待重新安�?))+'</small>':'')+(inGrabHall?'<br><small>抢单 '+(o.grabCount||0)+' �?/small>':'')+(o.preferredCompanionId?'<br><small style="color:#60a5fa">老板意向已提�?/small>':'')+(isMultiParentRow?'<br><small>子订单见详情</small>':'')+proofBlock;
    return {o:o,actions:actions,statusLabel:statusLabel,inGrabHall:inGrabHall,proofBlock:proofBlock,isMultiParentRow:isMultiParentRow,companionCell:companionCell,statusCell:statusCell,st:st};
  }
  function orderStatusTone(o, st, inGrabHall){
    if(o&&o.paymentReview)return 'review';
    if(inGrabHall)return 'grab';
    if(st==='awaiting_payment')return 'wait';
    if(st==='claimed'||st==='waiting_boss_confirm')return 'review';
    if(st==='confirmed'||st==='in_progress')return 'run';
    if(st==='completed'||st==='reviewed')return 'done';
    if(st==='cancelled')return 'cancel';
    if(st==='refund_requested'||st==='refunded')return 'refund';
    return 'wait';
  }
  function orderSearchText(o, statusLabel){
    return [o.orderNo,o.status,o.statusText,statusLabel,o.bossName,publicBossCode(o),o.companionName,o.game,o.title].map(function(v){return String(v||'').toLowerCase();}).join(' ');
  }
  function orderMatchesGroup(o, st, inGrabHall, group){
    if(!group)return true;
    if(group==='todo')return !!(o.paymentReview||o.needsReassign||st==='awaiting_payment'||st==='pending'||st==='waiting_boss_confirm'||st==='claimed'||st==='refund_requested'||inGrabHall);
    if(group==='run')return st==='confirmed'||st==='in_progress';
    if(group==='done')return st==='completed'||st==='reviewed';
    if(group==='cancel')return st==='cancelled';
    return true;
  }
  function orderRow(o){
    var v=orderView(o);
    var row=v.o;
    var search=esc(orderSearchText(row,v.statusLabel));
    var desk=discordDeskHtml(row);
    var checkCell=v.st==='cancelled'&&!row.csArchived
      ?('<td class="cs-col-check"><input type="checkbox" data-archive-pick value="'+esc(row.id)+'"></td>')
      :'<td class="cs-col-check"></td>';
    var main='<tr data-order-search="'+search+'"'+(row.needsReassign?' style="background:rgba(245,158,11,.08)"':'')+(v.inGrabHall?' data-grab-hall="1"':'')+(v.isMultiParentRow?' data-multi-parent="1"':'')+(row.isRenewal?' data-renewal="1"':'')+' data-order-status="'+esc(v.st)+'">'+checkCell+'<td class="cs-col-no">'+esc(row.orderNo)+(row.isRenewal?'<br><small>续单'+(row.renewalSourceOrderNo?' · �?+esc(row.renewalSourceOrderNo):'')+'</small>':'')+(v.isMultiParentRow?'<br><small>多人</small>':'')+'</td><td class="cs-col-boss">'+esc(sanitizeBossLabel(row.bossName,publicBossCode(row)))+(publicBossCode(row)?'<br><small>'+esc(publicBossCode(row))+'</small>':'')+'</td><td class="cs-col-companion">'+v.companionCell+'</td><td class="cs-col-game">'+esc(row.game||'-')+'</td><td class="cs-col-amount">'+money(row.totalAmount)+'</td><td class="cs-col-status">'+v.statusCell+'</td><td class="cs-col-time">'+esc(fmtOrderDateTime(row.createdAt))+'</td><td class="cs-col-actions"><div class="cs-actions">'+v.actions.join('')+'</div></td></tr>';
    var extra=desk?'<tr data-discord-desk-row="1" data-order-search="'+search+'" data-order-status="'+esc(v.st)+'"><td colspan="9">'+desk+'</td></tr>':'';
    return main+extra;
  }
  function discordDeskHtml(o){
    if(String(o.voiceMode||o.voice_mode||'')!=='discord')return '';
    var name=String(o.discordUsername||'').trim();
    var status=o.discordDeskStatus||'未到填写阶段';
    var copy=name?'<button type="button" class="cs-btn" data-discord-copy="'+esc(name)+'">复制 Discord ID</button>':'';
    var invite=o.discordDeskPhase==='waiting_invite'?'<button type="button" class="cs-btn primary" data-discord-invited="'+esc(o.id)+'">已邀请进入语音房</button>':'';
    return '<div class="cs-order-note" data-discord-desk="1">'+
      '<div>老板�?+esc((o.bossName||'-')+' / '+(o.bossUid||'-'))+'</div>'+
      '<div>陪玩�?+esc((o.companionName||'-')+' / '+(o.companionCode||'-'))+'</div>'+
      '<div>订单编号�?+esc(o.orderNo||'-')+'</div>'+
      '<div>语音方式：Discord 语音�?/div>'+
      '<div>Discord 麦克�?联系信息�?+esc(name||'未填�?)+'</div>'+
      '<div>Discord 对接状态：'+esc(status)+'</div>'+
      (copy||invite?'<div class="cs-actions" style="margin-top:8px">'+copy+invite+'</div>':'')+
      '</div>';
  }
  function orderCard(o){
    var v=orderView(o);
    var row=v.o;
    var notes=[];
    if(orderEarlyPending(row))notes.push('待处理提前结�?);
    if(row.needsReassign)notes.push(row.reassignHint||'待重新安�?);
    if(row.csArchived)notes.push('已归�?· '+fmtOrderDateTime(row.csArchivedAt));
    if(v.inGrabHall)notes.push('抢单 '+(row.grabCount||0)+' �?);
    if(row.preferredCompanionId)notes.push('老板意向已提�?);
    if(v.isMultiParentRow)notes.push('多人订单，子订单见详�?);
    if(row.isRenewal)notes.push('续单'+(row.renewalSourceOrderNo?' · �?+row.renewalSourceOrderNo:''));
    var menu=v.actions.filter(function(html){return !/data-detail-mode="detail"/.test(html);});
    var detailBtn='<button class="cs-btn" type="button" data-order-detail="'+esc(row.id)+'" data-detail-mode="detail">查看详情</button>';
    var moreBtn=menu.length?'<button class="cs-btn ghost" type="button" data-order-more>更多操作</button>':'';
    return '<article class="cs-order-card" data-order-search="'+esc(orderSearchText(row,v.statusLabel))+'" data-order-status="'+esc(v.st)+'">'+
      (v.st==='cancelled'&&!row.csArchived?'<label class="cs-card-check"><input type="checkbox" data-archive-pick value="'+esc(row.id)+'"> 选中</label>':'')+
      '<div class="cs-order-top"><strong>'+esc(row.orderNo||'-')+'</strong><span class="cs-order-tag cs-tag-'+orderStatusTone(row,v.st,v.inGrabHall)+'">'+esc(v.statusLabel)+'</span></div>'+
      '<div class="cs-order-meta"><span>金额 <b>'+money(row.totalAmount)+'</b></span><span>老板 <b>'+esc(sanitizeBossLabel(row.bossName,publicBossCode(row))||'-')+'</b></span><span>陪玩 <b>'+(v.isMultiParentRow?'多人主订�?:esc(row.companionName||'未指�?))+'</b></span>'+(row.game?'<span>项目 <b>'+esc(row.game)+'</b></span>':'')+'</div>'+
      discordDeskHtml(row)+
      (notes.length?'<p class="cs-order-note">'+esc(notes.join(' · '))+'</p>':'')+
      (v.proofBlock||'')+
      '<div class="cs-order-actions">'+detailBtn+moreBtn+'</div>'+
      (menu.length?'<div class="cs-order-more" hidden>'+menu.join('')+'</div>':'')+
      '</article>';
  }
  
  function proxyMoney(n){var x=Number(n);return (Number.isFinite(x)?x:0).toFixed(2)}
  function bindProxyOrderForm(root){
    root=root||document.querySelector('[data-proxy-order-root]');
    if(!root||root._proxyBound)return;
    root._proxyBound=true;
    var form=root.querySelector('[data-order-form]');
    if(!form)return;
    function selectedBoss(){
      var sel=form.querySelector('[data-proxy-boss-select]');
      var opt=sel&&sel.selectedOptions&&sel.selectedOptions[0];
      if(!sel||!sel.value||!opt)return null;
      return {id:sel.value,uid:opt.getAttribute('data-boss-uid')||'',name:opt.getAttribute('data-boss-name')||opt.textContent||'',avatar:opt.getAttribute('data-boss-avatar')||''};
    }
    function syncBossUidHidden(b){
      var uidInput=form.querySelector('[data-proxy-boss-uid]');
      if(uidInput)uidInput.value=(b&&b.uid)||'';
    }
    function syncBossPickUi(){
      var b=selectedBoss();
      var pick=form.querySelector('[data-proxy-boss-pick]');
      var card=form.querySelector('[data-proxy-boss-card]');
      syncBossUidHidden(b);
      if(pick)pick.hidden=!!b;
      if(!card)return;
      if(!b){card.hidden=true;return;}
      card.hidden=false;
      var av=card.querySelector('[data-proxy-boss-avatar]');if(av)av.src=b.avatar||'/default-avatar.png';
      var nm=card.querySelector('[data-proxy-boss-name]');if(nm)nm.textContent=b.name||'-';
      var uid=card.querySelector('[data-proxy-boss-uid]');if(uid)uid.textContent=b.uid||b.id||'-';
    }
    function refreshCompanionChip(){
      var sel=form.querySelector('[data-proxy-companion-select]');
      var chip=form.querySelector('[data-proxy-companion-chip]');
      var pick=form.querySelector('[data-proxy-companion-pick]');
      if(!sel||!chip)return;
      var opt=sel.selectedOptions&&sel.selectedOptions[0];
      if(!sel.value||!opt){
        chip.hidden=true;chip.innerHTML='';
        if(pick)pick.hidden=false;
        return;
      }
      if(pick)pick.hidden=true;
      chip.hidden=false;
      chip.innerHTML='<img src="'+esc(opt.getAttribute('data-avatar')||'/default-avatar.png')+'" alt="" onerror="this.onerror=null;this.src=\'/default-avatar.png\'"><div class="cs-proxy-chip-meta"><strong>'+esc(opt.getAttribute('data-name')||'')+'</strong><span>'+esc(opt.getAttribute('data-code')||'')+(opt.getAttribute('data-level')?' · '+esc(opt.getAttribute('data-level')):'')+(opt.getAttribute('data-game')?' · '+esc(opt.getAttribute('data-game')):'')+'</span></div><button type="button" class="cs-proxy-text-btn" data-proxy-companion-clear>更换 �?/button>';
    }
    function syncMode(){
      var mode=(form.querySelector('[name="publish_mode"]:checked')||{}).value||'assigned';
      var block=form.querySelector('[data-proxy-companion-block]');
      if(block)block.hidden=mode!=='assigned';
      var csel=form.querySelector('[data-proxy-companion-select]');
      if(mode==='public'&&csel){
        csel.value='';
        var cq=form.querySelector('[data-proxy-companion-q]');
        if(cq)cq.value='';
      }
      refreshCompanionChip();
      recalc();
    }
    function loadBossWallet(){
      var b=selectedBoss();
      syncBossPickUi();
      var card=form.querySelector('[data-proxy-boss-card]');
      if(!b){state._proxyWallet=null;recalc();return;}
      api('get_boss_wallet',{boss_id:b.id||'',boss_uid:b.uid||''}).then(function(res){
        state._proxyWallet=res.wallet||null;
        if(res.boss&&card){
          card.hidden=false;
          var av2=card.querySelector('[data-proxy-boss-avatar]');if(av2)av2.src=res.boss.avatar||'/default-avatar.png';
          var nm2=card.querySelector('[data-proxy-boss-name]');if(nm2)nm2.textContent=res.boss.name||'-';
          var uid2=card.querySelector('[data-proxy-boss-uid]');if(uid2)uid2.textContent=res.boss.bossUid||b.uid||'-';
          syncBossUidHidden({uid:res.boss.bossUid||b.uid||''});
        }
        var bal=card&&card.querySelector('[data-proxy-boss-balance]');
        if(bal)bal.textContent=proxyMoney((res.wallet&&res.wallet.availableBalance)||0);
        var held=card&&card.querySelector('[data-proxy-boss-held]');
        if(held){
          var h=Number((res.wallet&&res.wallet.heldBalance)||0);
          held.hidden=!(h>0);
          held.textContent=h>0?('冻结 '+proxyMoney(h)):'';
        }
        recalc();
      }).catch(function(){state._proxyWallet=null;recalc();});
    }
    function recalc(){
      var svc=form.querySelector('[data-proxy-service]');
      var opt=svc&&svc.selectedOptions&&svc.selectedOptions[0];
      var unitInput=form.querySelector('[data-proxy-unit-input]');
      var unit=Number((opt&&opt.getAttribute('data-unit-price'))||(unitInput&&unitInput.value)||0);
      var csel=form.querySelector('[data-proxy-companion-select]');
      var copt=csel&&csel.value&&csel.selectedOptions&&csel.selectedOptions[0];
      if(copt&&Number(copt.getAttribute('data-price'))>0)unit=Number(copt.getAttribute('data-price'));
      var pricingUnit=(opt&&opt.getAttribute('data-pricing-unit'))||'小时';
      var pu=form.querySelector('[data-proxy-pricing-unit]');if(pu)pu.value=pricingUnit;
      var sid=form.querySelector('[data-proxy-service-id]');if(sid)sid.value=(opt&&opt.getAttribute('data-service-id'))||'';
      var hoursEl=form.querySelector('[data-proxy-hours]');
      var hours=Math.max(1,Math.round(Number(hoursEl&&hoursEl.value)||1));
      if(hoursEl)hoursEl.value=String(hours);
      var hourly=/小时|hour/i.test(pricingUnit)&&!/局|单|�?.test(pricingUnit);
      var hoursTitle=form.querySelector('[data-proxy-hours-title]');
      if(hoursTitle)hoursTitle.textContent=hourly?'服务时长':'服务数量';
      var hoursUnit=form.querySelector('[data-proxy-hours-unit]');
      if(hoursUnit)hoursUnit.textContent=hourly?'小时':(pricingUnit||'单位');
      form.querySelectorAll('[data-proxy-qty-label]').forEach(function(el){el.textContent=hourly?'下单数量（单�?:'下单数量';});
      var total=Math.round(unit*hours*100)/100;
      var setTxt=function(sel,v){form.querySelectorAll(sel).forEach(function(el){el.textContent=v;});};
      var faceName=form.querySelector('[data-proxy-svc-face-name]');
      var facePrice=form.querySelector('[data-proxy-svc-face-price]');
      if(faceName)faceName.textContent=(opt&&opt.value)?String(opt.value):'选择服务';
      if(facePrice)facePrice.textContent=(opt&&opt.value&&unit>0)?(proxyMoney(unit)+' / '+(pricingUnit||'小时')):'';
      setTxt('[data-proxy-unit]',proxyMoney(unit));
      setTxt('[data-proxy-qty]',String(hours));
      setTxt('[data-proxy-total-hours]',hourly?(hours+' 小时'):(hours+' '+pricingUnit));
      setTxt('[data-proxy-total]',proxyMoney(total));
      if(unitInput)unitInput.value=String(unit);
      var ti=form.querySelector('[data-proxy-total-input]');if(ti)ti.value=String(total);
      var before=Number((state._proxyWallet&&state._proxyWallet.availableBalance)||0);
      setTxt('[data-proxy-bal-before]',proxyMoney(before));
      setTxt('[data-proxy-bal-debit]',proxyMoney(total));
      setTxt('[data-proxy-bal-after]',proxyMoney(before-total));
      var insuffEls=form.querySelectorAll('[data-proxy-insuff]');
      var submits=form.querySelectorAll('[data-proxy-submit]');
      var bad=!(before+0.001>=total)||!(total>0)||!!(state._proxyWallet&&state._proxyWallet.frozen)||!!state._proxySubmitting;
      insuffEls.forEach(function(insuff){insuff.hidden=!bad||!(total>0)||!!state._proxySubmitting;});
      submits.forEach(function(submit){if(!state._proxySubmitting)submit.disabled=bad;});
    }
    function setSearchStatus(kind,text){
      var el=form.querySelector(kind==='boss'?'[data-proxy-boss-status]':'[data-proxy-companion-status]');
      if(!el)return;
      if(!text){el.hidden=true;el.textContent='';return;}
      el.hidden=false;
      el.textContent=text;
    }
    function hideSearchResults(kind){
      var box=form.querySelector(kind==='boss'?'[data-proxy-boss-results]':'[data-proxy-companion-results]');
      if(box){box.hidden=true;box.innerHTML='';}
    }
    function ensureSelectOption(sel,value,label,attrs){
      if(!sel||!value)return;
      var opt=[].slice.call(sel.options).find(function(o){return String(o.value)===String(value);});
      if(!opt){
        opt=document.createElement('option');
        opt.value=String(value);
        sel.appendChild(opt);
      }
      opt.textContent=label||value;
      Object.keys(attrs||{}).forEach(function(k){opt.setAttribute(k,attrs[k]==null?'':String(attrs[k]));});
      sel.value=String(value);
    }
    function renderPeopleResults(kind,items){
      var box=form.querySelector(kind==='boss'?'[data-proxy-boss-results]':'[data-proxy-companion-results]');
      if(!box)return;
      if(!items||!items.length){
        box.hidden=true;box.innerHTML='';
        return;
      }
      box.hidden=false;
      box.innerHTML=items.map(function(p){
        var uid=kind==='boss'?(p.bossUid||p.uid||''):(p.companionCode||p.uid||'');
        var meta=kind==='boss'?uid:(uid+(p.level?' · '+p.level:'')+(p.game?' · '+p.game:''));
        return '<button type="button" class="cs-proxy-search-item" data-proxy-pick="'+esc(kind)+'" data-id="'+esc(p.id||'')+'" data-name="'+esc(p.name||'')+'" data-uid="'+esc(uid)+'" data-avatar="'+esc(p.avatar||'/default-avatar.png')+'" data-code="'+esc(p.companionCode||'')+'" data-level="'+esc(p.level||'')+'" data-game="'+esc(p.game||'')+'" data-price="'+esc(p.price!=null?p.price:'')+'">'+
          '<img src="'+esc(p.avatar||'/default-avatar.png')+'" alt="" onerror="this.onerror=null;this.src=\'/default-avatar.png\'">'+
          '<span><strong>'+esc(p.name||'-')+'</strong><em>'+esc(meta||'-')+'</em></span></button>';
      }).join('');
    }
    var searchTimers={boss:null,companion:null};
    var searchSeq={boss:0,companion:0};
    var composing={boss:false,companion:false};
    function runPeopleSearch(kind,rawQ){
      var q=String(rawQ||'').trim();
      if(!q){
        setSearchStatus(kind,'');
        hideSearchResults(kind);
        return;
      }
      var seq=++searchSeq[kind];
      setSearchStatus(kind,'搜索中�?);
      hideSearchResults(kind);
      api('search_proxy_people',{role:kind,q:q,limit:12}).then(function(res){
        if(seq!==searchSeq[kind])return;
        var items=(res&&res.items)||[];
        if(!items.length){
          setSearchStatus(kind,'未找到匹配用�?);
          hideSearchResults(kind);
          return;
        }
        setSearchStatus(kind,'');
        renderPeopleResults(kind,items);
      }).catch(function(){
        if(seq!==searchSeq[kind])return;
        setSearchStatus(kind,'搜索失败，请重试');
        hideSearchResults(kind);
      });
    }
    function schedulePeopleSearch(kind,rawQ){
      clearTimeout(searchTimers[kind]);
      searchTimers[kind]=setTimeout(function(){runPeopleSearch(kind,rawQ);},400);
    }
    function pickBossFromSearch(btn){
      var id=btn.getAttribute('data-id')||'';
      var name=btn.getAttribute('data-name')||'';
      var uid=btn.getAttribute('data-uid')||'';
      var avatar=btn.getAttribute('data-avatar')||'/default-avatar.png';
      var bsel=form.querySelector('[data-proxy-boss-select]');
      ensureSelectOption(bsel,id,name+' · '+uid,{
        'data-boss-uid':uid,
        'data-boss-name':name,
        'data-boss-avatar':avatar
      });
      var bq=form.querySelector('[data-proxy-boss-q]');
      if(bq)bq.value=name;
      hideSearchResults('boss');
      setSearchStatus('boss','');
      loadBossWallet();
    }
    function pickCompanionFromSearch(btn){
      var id=btn.getAttribute('data-id')||'';
      var name=btn.getAttribute('data-name')||'';
      var code=btn.getAttribute('data-code')||btn.getAttribute('data-uid')||'';
      var level=btn.getAttribute('data-level')||'';
      var game=btn.getAttribute('data-game')||'';
      var price=btn.getAttribute('data-price')||'';
      var avatar=btn.getAttribute('data-avatar')||'/default-avatar.png';
      var csel=form.querySelector('[data-proxy-companion-select]');
      ensureSelectOption(csel,id,name+' · '+code,{
        'data-name':name,
        'data-code':code,
        'data-level':level,
        'data-game':game,
        'data-price':price,
        'data-avatar':avatar
      });
      var cq=form.querySelector('[data-proxy-companion-q]');
      if(cq)cq.value=name;
      hideSearchResults('companion');
      setSearchStatus('companion','');
      refreshCompanionChip();
      recalc();
    }
    form.addEventListener('change',function(ev){
      if(ev.target.matches('[data-proxy-mode]'))syncMode();
      if(ev.target.matches('[data-proxy-boss-select]'))loadBossWallet();
      if(ev.target.matches('[data-proxy-companion-select]')){refreshCompanionChip();recalc();}
      if(ev.target.matches('[data-proxy-service],[data-proxy-hours]'))recalc();
    });
    form.addEventListener('compositionstart',function(ev){
      if(ev.target.matches('[data-proxy-boss-q]'))composing.boss=true;
      if(ev.target.matches('[data-proxy-companion-q]'))composing.companion=true;
    });
    form.addEventListener('compositionend',function(ev){
      if(ev.target.matches('[data-proxy-boss-q]')){
        composing.boss=false;
        schedulePeopleSearch('boss',ev.target.value);
      }
      if(ev.target.matches('[data-proxy-companion-q]')){
        composing.companion=false;
        schedulePeopleSearch('companion',ev.target.value);
      }
    });
    form.addEventListener('input',function(ev){
      if(ev.target.matches('[data-proxy-hours]'))recalc();
      if(ev.target.matches('[data-proxy-boss-q]')){
        if(ev.isComposing||composing.boss)return;
        schedulePeopleSearch('boss',ev.target.value);
      }
      if(ev.target.matches('[data-proxy-companion-q]')){
        if(ev.isComposing||composing.companion)return;
        schedulePeopleSearch('companion',ev.target.value);
      }
    });
    form.addEventListener('click',function(ev){
      var pickBtn=ev.target.closest('[data-proxy-pick]');
      if(pickBtn){
        ev.preventDefault();
        var kind=pickBtn.getAttribute('data-proxy-pick');
        if(kind==='boss')pickBossFromSearch(pickBtn);
        else if(kind==='companion')pickCompanionFromSearch(pickBtn);
        return;
      }
      var clearBoss=ev.target.closest('[data-proxy-boss-clear]');
      if(clearBoss){
        ev.preventDefault();
        var bsel=form.querySelector('[data-proxy-boss-select]');
        var bq=form.querySelector('[data-proxy-boss-q]');
        if(bsel)bsel.value='';
        if(bq)bq.value='';
        hideSearchResults('boss');
        setSearchStatus('boss','');
        state._proxyPrefillBossId='';
        state._proxyPrefillUid='';
        loadBossWallet();
        return;
      }
      var clearComp=ev.target.closest('[data-proxy-companion-clear]');
      if(clearComp){
        ev.preventDefault();
        var csel=form.querySelector('[data-proxy-companion-select]');
        var cq=form.querySelector('[data-proxy-companion-q]');
        if(csel)csel.value='';
        if(cq)cq.value='';
        hideSearchResults('companion');
        setSearchStatus('companion','');
        refreshCompanionChip();
        recalc();
        return;
      }
      var dec=ev.target.closest('[data-proxy-hours-dec]');
      var inc=ev.target.closest('[data-proxy-hours-inc]');
      if(!dec&&!inc)return;
      ev.preventDefault();
      var hoursEl=form.querySelector('[data-proxy-hours]');
      var h=Math.max(1,Math.round(Number(hoursEl&&hoursEl.value)||1));
      if(dec)h=Math.max(1,h-1);
      if(inc)h=h+1;
      if(hoursEl)hoursEl.value=String(h);
      recalc();
    });
    // Prefill by boss_uid query when id missing.
    (function prefillBoss(){
      var bsel=form.querySelector('[data-proxy-boss-select]');
      if(!bsel)return;
      if(bsel.value)return;
      var preUid=String(state._proxyPrefillUid||'').trim().toLowerCase();
      if(!preUid)return;
      [].slice.call(bsel.options).some(function(opt){
        var uid=String(opt.getAttribute('data-boss-uid')||'').trim().toLowerCase();
        if(uid&&uid===preUid){bsel.value=opt.value;return true;}
        return false;
      });
    })();
    syncMode();
    if((form.querySelector('[data-proxy-boss-select]')||{}).value)loadBossWallet();
    else{syncBossPickUi();recalc();}
  }

  function createOrderHtml(){
    var bosses=(state.data&&state.data.bosses)||[];
    var companions=(state.data&&state.data.companions)||[];
    var services=(state.services||[]).filter(function(s){return s.allowOrder!==false});
    var errs=state.createOrderErrors||{};
    var bossesErr=errs.bosses||'';
    var companionsErr=errs.companions||'';
    var servicesErr=errs.services||state.servicesError||'';
    var draft=null;
    try{draft=JSON.parse(sessionStorage.getItem('mcjGameplayOrderDraft')||'null');}catch(e){draft=null;}
    var qBoss= '';
    try{var sp=new URLSearchParams(location.search||'');qBoss=String(sp.get('boss_id')||sp.get('bossId')||'').trim();var qUid=String(sp.get('boss_uid')||sp.get('bossUid')||'').trim();if(qUid)state._proxyPrefillUid=qUid;if(qBoss)state._proxyPrefillBossId=qBoss;}catch(e){}
    var preBoss=state._proxyPrefillBossId||(draft&&draft.bossId)||'';
    var preUid=state._proxyPrefillUid||'';
    var bossesTip=bossesErr
      ?('<div class="cs-empty" data-create-order-bosses-err>'+esc(bossesErr)+'</div>')
      :(!bosses.length?'<div class="cs-empty">可搜索昵�?/ UID 选择老板�?/div>':'');
    var companionsTip=companionsErr
      ?('<div class="cs-empty">'+esc(companionsErr)+'</div>')
      :'';
    var serviceOptions=services.length
      ? services.map(function(svc){
          var price=svc.defaultPrice||svc.default_price||'';
          var unit=svc.pricingUnit||svc.pricing_unit||svc.unit||'小时';
          return '<option value="'+esc(svc.name)+'" data-service-id="'+esc(svc.id||'')+'" data-unit-price="'+esc(price||'')+'" data-pricing-unit="'+esc(unit)+'">'+esc(svc.name||'')+'</option>';
        }).join('')
      : '';
    var settleBody=
      '<div class="cs-proxy-settle-title">结算明细</div>'+
      '<div class="cs-proxy-bill-row"><span>服务单价</span><strong data-proxy-unit>0.00</strong></div>'+
      '<div class="cs-proxy-bill-row"><span data-proxy-qty-label>下单数量（单�?/span><strong data-proxy-qty>1</strong></div>'+
      '<div class="cs-proxy-bill-row"><span>总时�?/span><strong data-proxy-total-hours>1 小时</strong></div>'+
      '<div class="cs-proxy-bill-row total"><span>结算金额</span><strong data-proxy-total>0.00</strong></div>'+
      '<div class="cs-proxy-wallet-preview" data-proxy-wallet-preview>'+
        '<div><span>扣款�?/span><b data-proxy-bal-before>0.00</b></div>'+
        '<div><span>本次扣款</span><b class="debit" data-proxy-bal-debit>0.00</b></div>'+
        '<div><span>扣款�?/span><b data-proxy-bal-after>0.00</b></div>'+
      '</div>'+
      '<p class="cs-proxy-warn" data-proxy-insuff hidden>余额不足，禁止下�?/p>';
    var bossOptions=bosses.map(function(b){
      var selected=preBoss&&String(preBoss)===String(b.id);
      if(!selected&&preUid&&String(preUid)===String(b.bossUid||b.uid||''))selected=true;
      return '<option value="'+esc(b.id)+'" '+(selected?'selected':'')+' data-boss-uid="'+esc(b.bossUid||b.uid||'')+'" data-boss-name="'+esc(b.name||b.bossName||'')+'" data-boss-avatar="'+esc(b.avatar||'')+'">'+esc((b.name||b.bossName||'')+' · '+(b.bossUid||b.uid||''))+'</option>';
    }).join('');
    var companionOptions=companions.map(function(p){
      var code=(p.companionCode||p.publicId||(p.companionUid?('PW'+String(p.companionUid).padStart(5,'0')):''))||'';
      return '<option value="'+esc(p.id)+'" data-name="'+esc(p.name)+'" data-code="'+esc(code)+'" data-level="'+esc(p.level||'')+'" data-game="'+esc(p.game||'')+'" data-price="'+esc(p.price||'')+'" data-avatar="'+esc(p.avatar||'')+'">'+esc(p.name)+' · '+esc(code)+(p.level?' · '+esc(p.level):'')+(p.game?' · '+esc(p.game):'')+(p.price!=null?' · '+proxyMoney(p.price):'')+'</option>';
    }).join('');
    return '<div class="cs-proxy-page" data-proxy-order-root>'+
      '<p class="cs-proxy-sub">扣老板猫粮 · 1小时�?�?/p>'+
      '<form class="cs-proxy-form" data-order-form>'+
        '<div class="cs-proxy-scroll">'+
          '<div class="cs-proxy-layout">'+
            '<div class="cs-proxy-main">'+
              '<div class="cs-proxy-sheet">'+
                '<section class="cs-proxy-block">'+
                  '<div class="cs-proxy-block-label">老板</div>'+
                  '<div class="cs-proxy-combo" data-proxy-boss-pick>'+
                    '<div class="cs-proxy-search-wrap">'+
                      '<input type="search" data-proxy-boss-q placeholder="搜索昵称 / UID" autocomplete="off" enterkeyhint="search" inputmode="search">'+
                      '<div class="cs-proxy-search-status" data-proxy-boss-status hidden></div>'+
                      '<div class="cs-proxy-search-results" data-proxy-boss-results hidden></div>'+
                    '</div>'+
                    '<select name="boss_id" data-proxy-boss-select required class="cs-proxy-select-hidden" tabindex="-1" aria-hidden="true"><option value="">选择老板</option>'+bossOptions+'</select>'+
                  '</div>'+
                  bossesTip+
                  '<div class="cs-proxy-boss" data-proxy-boss-card hidden>'+
                    '<img data-proxy-boss-avatar alt="" class="cs-proxy-avatar" src="/default-avatar.png" onerror="this.onerror=null;this.src=\'/default-avatar.png\'">'+
                    '<div class="cs-proxy-boss-meta"><strong data-proxy-boss-name>-</strong><span data-proxy-boss-uid>-</span></div>'+
                    '<div class="cs-proxy-boss-bal"><em>可用</em><b data-proxy-boss-balance>0.00</b><small data-proxy-boss-held hidden></small></div>'+
                    '<button type="button" class="cs-proxy-text-btn" data-proxy-boss-clear>更换 �?/button>'+
                  '</div>'+
                  '<input type="hidden" name="boss_uid" value="'+esc(preUid)+'" data-proxy-boss-uid>'+
                '</section>'+
                '<section class="cs-proxy-block">'+
                  '<div class="cs-proxy-block-label">发布方式</div>'+
                  '<div class="cs-proxy-mode-seg" role="radiogroup" aria-label="发布方式">'+
                    '<label class="cs-proxy-mode-opt"><input type="radio" name="publish_mode" value="assigned" data-proxy-mode checked><span>指定陪玩</span></label>'+
                    '<label class="cs-proxy-mode-opt"><input type="radio" name="publish_mode" value="public" data-proxy-mode><span>公开抢单</span></label>'+
                  '</div>'+
                  '<div class="cs-proxy-companion-block" data-proxy-companion-block>'+
                    '<div class="cs-proxy-combo" data-proxy-companion-pick>'+
                      '<div class="cs-proxy-search-wrap">'+
                        '<input type="search" data-proxy-companion-q placeholder="搜索陪玩昵称 / UID" autocomplete="off" enterkeyhint="search" inputmode="search">'+
                        '<div class="cs-proxy-search-status" data-proxy-companion-status hidden></div>'+
                        '<div class="cs-proxy-search-results" data-proxy-companion-results hidden></div>'+
                      '</div>'+
                      '<select name="companion_id" data-proxy-companion-select class="cs-proxy-select-hidden" tabindex="-1" aria-hidden="true"><option value="">选择陪玩</option>'+companionOptions+'</select>'+
                    '</div>'+
                    '<div class="cs-proxy-companion-chip" data-proxy-companion-chip hidden></div>'+
                    companionsTip+
                  '</div>'+
                '</section>'+
                '<section class="cs-proxy-block">'+
                  '<div class="cs-proxy-line cs-proxy-svc-line">'+
                    '<div class="cs-proxy-svc-face" aria-hidden="true">'+
                      '<span data-proxy-svc-face-name>选择服务</span>'+
                      '<span class="cs-proxy-svc-face-right"><em data-proxy-svc-face-price></em><i></i></span>'+
                    '</div>'+
                    '<select name="game" required data-proxy-service class="cs-proxy-svc-native"><option value="">选择服务</option>'+(draft&&draft.name?'<option value="'+esc(draft.name)+'" selected data-unit-price="'+esc(draft.price||'')+'" data-pricing-unit="小时">'+esc(draft.name)+'</option>':'')+serviceOptions+'</select>'+
                  '</div>'+
                  (servicesErr&&!services.length?'<div class="cs-empty">'+esc(servicesErr)+'</div>':'')+
                  '<div class="cs-proxy-line" data-proxy-hours-label>'+
                    '<span class="cs-proxy-line-k" data-proxy-hours-title>服务时长</span>'+
                    '<div class="cs-proxy-stepper">'+
                      '<button type="button" class="cs-proxy-step" data-proxy-hours-dec aria-label="减少">�?/button>'+
                      '<div class="cs-proxy-hours-mid"><input name="hours" type="number" min="1" step="1" value="1" required data-proxy-hours inputmode="numeric"><span class="cs-proxy-hours-unit" data-proxy-hours-unit>小时</span></div>'+
                      '<button type="button" class="cs-proxy-step" data-proxy-hours-inc aria-label="增加">+</button>'+
                    '</div>'+
                  '</div>'+
                  '<p class="cs-proxy-hint">1 小时�? �?· 单价读取真实服务价与加价规则</p>'+
                '</section>'+
                '<section class="cs-proxy-block">'+
                  '<label class="cs-proxy-field"><span>老板需�?/span><textarea name="description" rows="3" required placeholder="区服、时间、对局要求�?>'+(draft?('更多玩法�?+(draft.name||'')):'')+'</textarea></label>'+
                  '<details class="cs-proxy-note">'+
                    '<summary>订单备注（可选）</summary>'+
                    '<textarea name="boss_note" rows="2" placeholder="内部备注，会同步到陪玩端"></textarea>'+
                  '</details>'+
                '</section>'+
                '<section class="cs-proxy-settle-inline" data-proxy-settle-inline>'+settleBody+'</section>'+
              '</div>'+
              '<input type="hidden" name="order_type" value="'+(draft?'gameplay_mall':'direct_companion')+'">'+
              '<input type="hidden" name="pricing_unit" value="小时" data-proxy-pricing-unit>'+
              '<input type="hidden" name="service_id" value="" data-proxy-service-id>'+
              '<input type="hidden" name="unit_price" value="'+esc(draft&&draft.price||'0')+'" data-proxy-unit-input>'+
              '<input type="hidden" name="total_amount" value="'+esc(draft&&draft.price||'0')+'" data-proxy-total-input>'+
            '</div>'+
            '<aside class="cs-proxy-settle cs-proxy-settle-desk" data-proxy-settle>'+
              '<div class="cs-proxy-settle-panel">'+settleBody+
                '<button class="cs-btn cs-proxy-submit cs-proxy-submit-desk" type="submit" data-proxy-submit>确认扣款并派�?/button>'+
              '</div>'+
            '</aside>'+
          '</div>'+
        '</div>'+
        '<div class="cs-proxy-footer">'+
          '<div class="cs-proxy-footer-sum"><span>本次扣款</span><b data-proxy-total>0.00</b></div>'+
          '<button class="cs-btn cs-proxy-submit" type="submit" data-proxy-submit>确认扣款并派�?/button>'+
        '</div>'+
      '</form></div>';
  }
  function reportsHtml(){var work=(state.data&&state.data.workData)||{},salary=work.salary||{},cur=salary.current||{},history=salary.history||[],attRows=(work.attendance&&work.attendance.rows)||[],notices=((state.data&&state.data.notifications)||[]).filter(function(n){return n.kind!=='recharge_proof'&&n.kind!=='gift_proof'}),payrolls=(state.data&&state.data.payrolls)||[],settlements=(state.data&&state.data.commissionSettlements)||work.commissionSettlements||[],sum=(state.data&&state.data.summary)||{},cfg=work.config||{},withdrawable=sum.withdrawableSalary!=null?sum.withdrawableSalary:(cur.totalSalary||0);var noticeBlock=notices.length?'<section class="cs-card" style="margin-bottom:14px"><h3 style="margin:0 0 8px">工资通知</h3>'+notices.slice(0,8).map(function(n){return '<div style="padding:8px 0;border-bottom:1px solid #eee"><strong>'+esc(n.title||'通知')+'</strong><div style="color:#9ca3af;font-size:12px;margin-top:4px">'+esc(n.body||'')+'</div><div style="color:#6b7280;font-size:11px;margin-top:4px">'+esc(n.at||'')+'</div></div>'}).join('')+'</section>':'';var withdrawBlock='<section class="cs-card" style="margin-bottom:14px"><h3 style="margin:0 0 8px">每周五统一结算</h3><p style="margin:0 0 10px;color:#6b7280;font-size:13px">'+esc(((state.data&&state.data.weeklySettlement)||{}).csBannerBody||'周四 23:59 �?�?本周五；截止�?�?下周五。金额系统自动计算，不可手填�?)+'</p><div class="cs-info-list"><div><span>本周可结算工�?/span><strong>'+money(((state.data&&state.data.payrollSummary)||{}).settleableAmount!=null?state.data.payrollSummary.settleableAmount:withdrawable)+'</strong></div><div><span>已申请金�?/span><strong>'+money(((state.data&&state.data.payrollSummary)||{}).appliedAmount||0)+'</strong></div><div><span>待周五发放金�?/span><strong>'+money(((state.data&&state.data.payrollSummary)||{}).pendingFridayAmount||0)+'</strong></div><div><span>预计发放日期</span><strong>'+esc((((state.data&&state.data.weeklySettlement)||{}).nextSettlementDate||((state.data&&state.data.payrollSummary)||{}).nextSettlementDate||'-'))+( ((state.data&&state.data.weeklySettlement)||{}).nextSettlementDate?'（星期五�?:'')+'</strong></div><div><span>可申请金�?/span><strong>'+money(withdrawable)+'</strong></div></div><div class="cs-actions" style="margin-top:12px"><button class="cs-btn primary" type="button" data-request-salary-withdraw '+(Number(withdrawable)<=0?'disabled':'')+'>申请本周结算�?+money(withdrawable)+'�?/button></div></section>';var dockRows=((state.data&&state.data.dockRewards)||[]).filter(function(r){return r&&(r.status==='settled'||r.status==='clawed_back')});var dockTotal=dockRows.reduce(function(sum,r){return sum+(r.status==='settled'?Number(r.amount)||0:0)},0);var dockBlock='<section class="cs-table-wrap" style="margin-top:14px"><h3 style="margin:0 0 10px">订单对接猫粮</h3><p style="margin:0 0 8px">已入账钱�?'+money(dockTotal)+'。同一订单只入账一次�?/p><table class="cs-table"><thead><tr><th>订单�?/th><th>猫粮</th><th>状�?/th></tr></thead><tbody>'+(dockRows.length?dockRows.map(function(r){return '<tr><td>'+esc(r.orderNo||'-')+'</td><td>'+money(r.amount||0)+'</td><td>'+esc(r.status==='settled'?'已入�?:r.status)+'</td></tr>'}).join(''):'<tr><td colspan="3">暂无对接奖励</td></tr>')+'</tbody></table></section>';var rewardBlock='<section class="cs-table-wrap" style="margin-top:14px"><h3 style="margin:0 0 10px">奖励记录</h3><table class="cs-table"><thead><tr><th>订单�?/th><th>奖励类型</th><th>固定奖励</th><th>提成</th><th>夜班补贴</th><th>全勤奖励</th><th>退款扣�?/th><th>最终金�?/th><th>状�?/th></tr></thead><tbody>'+(settlements.length?settlements.map(function(r){return '<tr><td>'+esc(r.orderNo||'-')+'</td><td>'+esc(r.rewardType||'order_commission')+'</td><td>'+money(r.fixedRewardRm||0)+'</td><td>'+money(r.percentCommissionRm||0)+'</td><td>'+money(r.nightShiftRm||0)+'</td><td>'+money(r.attendanceBonusRm||0)+'</td><td>'+money(r.clawbackRm||0)+'</td><td>'+money(r.finalAmountRm||0)+'</td><td>'+esc(r.status||'-')+'</td></tr>'}).join(''):'<tr><td colspan="9">暂无奖励记录（完成订单后按后台佣金设置自动入账）</td></tr>')+'</tbody></table></section>';var payrollBlock='<section class="cs-table-wrap" style="margin-top:14px"><h3 style="margin:0 0 10px">历史结算记录</h3><table class="cs-table"><thead><tr><th>单号</th><th>周期</th><th>底薪</th><th>奖金</th><th>扣款</th><th>应发</th><th>预计发放</th><th>状�?/th><th></th></tr></thead><tbody>'+(payrolls.length?payrolls.map(function(p){return '<tr><td>'+esc(p.payrollNo||'-')+'</td><td>'+esc((p.periodStart||'')+' ~ '+(p.periodEnd||''))+'</td><td>'+money(p.baseSalaryRm||0)+'</td><td>'+money(p.bonusRm||0)+'</td><td>'+money(p.deductionRm||0)+'</td><td>'+money(p.netSalaryRm||0)+'</td><td>'+esc(p.settlementDate||'-')+'</td><td>'+esc(p.statusText||p.status||'-')+'</td><td>'+(function(){var st=String(p.status||'');var btns=[];if(/paid|paid_pending_receipt/.test(st))btns.push('<button class="cs-btn primary" type="button" data-payroll-confirm="'+esc(p.id)+'">确认收款</button>');if(st!=='completed')btns.push('<button class="cs-btn ghost" type="button" data-payroll-appeal="'+esc(p.id)+'">金额异常</button>');return btns.length?btns.join(' '):'-';})()+'</td></tr>'}).join(''):'<tr><td colspan="9">暂无发放记录</td></tr>')+'</tbody></table></section>';var fold=function(title,hint,body){return '<section class="cs-fold"><button type="button" class="cs-fold-toggle" data-cs-fold aria-expanded="false"><span>'+title+'</span><em'+(hint==='本月暂无打卡记录'?' data-fold-static="1"':'')+'>'+hint+'</em></button><div class="cs-fold-body" hidden>'+body+'</div></section>';};
    var weekly=(state.data&&state.data.weeklySettlement)||{};
    var payrollSum=(state.data&&state.data.payrollSummary)||{};
    var payDate=esc(weekly.nextSettlementDate||payrollSum.nextSettlementDate||'-');
    var payHint=weekly.nextSettlementDate?'（星期五�?:'';
    var catFood=(function(v){var n=Number(v||0);return (Number.isFinite(n)?n:0).toFixed(2)+' 猫粮';})(sum.orderCommissionCatFood!=null?sum.orderCommissionCatFood:0);
    var historyTable='<div class="cs-table-wrap"><table class="cs-table"><thead><tr><th>月份</th><th>基础工资</th><th>全勤奖励</th><th>接待奖励</th><th>订单提成</th><th>扣款合计</th><th>预计工资</th><th>状�?/th></tr></thead><tbody>'+(history.length?history.map(function(r){var deductions=(Number(r.lateDeduction||0)+Number(r.absenceDeduction||0)+Number(r.earlyLeaveDeduction||0));var monthCommission=(r.salaryMonth&&cur.salaryMonth&&r.salaryMonth===cur.salaryMonth&&sum.orderCommissionCatFood!=null)?sum.orderCommissionCatFood:(r.orderCommission||0);return '<tr><td>'+esc(r.salaryMonth||'-')+'</td><td>'+money(r.baseSalary||0)+'</td><td>'+money(r.attendanceBonus||0)+'</td><td>'+money(r.receptionBonus||0)+'</td><td>'+(function(v){var n=Number(v||0);return (Number.isFinite(n)?n:0).toFixed(2)+' 猫粮'})(monthCommission)+'</td><td>'+money(deductions)+'</td><td>'+money(r.totalSalary||0)+'</td><td>'+esc(r.status||'统计�?)+'</td></tr>'}).join(''):'<tr><td colspan="8">暂无工资记录</td></tr>')+'</tbody></table></div>';
    var attTable='<div class="cs-table-wrap"><table class="cs-table"><thead><tr><th>日期</th><th>上班</th><th>下班</th><th>工时</th><th>迟到</th><th>缺勤</th><th>状�?/th></tr></thead><tbody>'+(attRows.length?attRows.map(function(r){return '<tr><td>'+esc(r.reportDate||r.date||'-')+'</td><td>'+esc(r.clockInText||'-')+'</td><td>'+esc(r.clockOutText||'-')+'</td><td>'+esc(r.workHours!=null?r.workHours:'-')+'</td><td>'+esc(r.isLate?'�?:'�?)+'</td><td>'+esc(r.isAbsent?'�?:'�?)+'</td><td>'+esc(r.attendanceStatus||'-')+'</td></tr>'}).join(''):'<tr><td colspan="7">本月暂无打卡记录</td></tr>')+'</tbody></table></div>';
    return '<section class="cs-pay-hero"><p>本周可申请结�?/p><strong>'+money(withdrawable)+'</strong><span>预计发放日期�?+payDate+payHint+'</span><small>'+esc(weekly.csBannerBody||'周四 23:59 �?�?本周五；截止�?�?下周五。金额系统自动计算，不可手填�?)+'</small><button class="cs-btn primary" type="button" data-request-salary-withdraw '+(Number(withdrawable)<=0?'disabled':'')+'>申请本周结算</button><div class="cs-pay-extra"><div><span>本周可结�?/span><b>'+money(payrollSum.settleableAmount!=null?payrollSum.settleableAmount:withdrawable)+'</b></div><div><span>已申�?/span><b>'+money(payrollSum.appliedAmount||0)+'</b></div><div><span>待发�?/span><b>'+money(payrollSum.pendingFridayAmount||0)+'</b></div></div></section>'+(notices.length?fold('工资通知','查看 >',noticeBlock):'')+'<h3 class="cs-section-label">工资组成</h3><section class="cs-grid cs-metrics">'+metric('基础工资',money(cur.baseSalary||0))+metric('全勤奖励',money(cur.attendanceBonus||0))+metric('接待奖励',money(cur.receptionBonus||0))+metric('订单提成',catFood)+metric('夜班补贴',money(cur.nightShiftAllowance||0))+metric('迟到扣款',money(cur.lateDeduction||0))+metric('缺勤扣款',money(cur.absenceDeduction||0))+metric('其他调整',money(cur.otherAdjustment||0))+metric('本月预计工资',money(cur.totalSalary||0))+metric('工资状�?,cur.status||'统计�?)+'</section>'+fold('工资明细','查看 >',historyTable+dockBlock+rewardBlock)+fold('结算记录','查看 >',payrollBlock)+fold('打卡记录',attRows.length?'查看 >':'本月暂无打卡记录',attTable);
  }
  function reportStatus(s){return ({pending:'待审�?,approved:'已批�?,rejected:'已拒�?,paid:'已支�?,completed:'已发�?})[s]||s||'-'}
  function profileHtml(){var s=(state.data&&state.data.staff)||state.session.user||{},work=(state.data&&state.data.workData)||{},cfg=work.config||{},att=work.attendance||{},sum=(state.data&&state.data.summary)||{},csName=String(s.name||s.displayName||'').trim()||'客服',avatar='<div class="cs-avatar" style="width:64px;height:64px;display:grid;place-items:center">'+esc(csName.slice(0,1))+'</div>';var attText=dataUnavailable()?'--':((att.actualDays!=null||att.standardDays!=null)?((att.actualDays!=null?att.actualDays:'--')+' / '+(att.standardDays!=null?att.standardDays:'--')):'--');var histLen=work.salary&&work.salary.history&&work.salary.history.length;var histText=dataUnavailable()?'--':(histLen!=null?histLen+' �?:'--');var joinText=dataUnavailable()?(cfg.joinDate?esc(cfg.joinDate):'--'):esc(cfg.joinDate||'-');return '<section class="cs-card"><h2>我的资料</h2><div class="cs-user-card">'+avatar+'<div><strong>'+esc(csName)+'</strong><div style="color:#9ca3af;margin-top:4px">'+esc(cfg.shiftName||'默认班次')+'</div></div></div><div class="cs-info-list"><div><span>当前班次</span><strong>'+esc((cfg.shiftStart||'09:00')+' - '+(cfg.shiftEnd||'18:00'))+'</strong></div><div><span>入职日期</span><strong>'+joinText+'</strong></div><div><span>在线状�?/span><strong>'+esc(sum.currentReceptions>0?'接待�?:'在线')+'</strong></div><div><span>今日打卡状�?/span><strong>'+esc((work.todayAttendance&&work.todayAttendance.attendanceStatus)||'未打�?)+'</strong></div><div><span>本月出勤</span><strong>'+esc(attText)+'</strong></div><div><span>本月预计工资</span><strong>'+moneyOrDash(sum.estimatedSalary!=null?sum.estimatedSalary:null)+'</strong></div><div><span>历史工资记录</span><strong>'+esc(histText)+'</strong></div></div>'+(dataUnavailable()?'<p style="margin:12px 0 0;color:#f59e0b;font-size:13px">数据暂不可用</p>':'')+'</section><section class="cs-card" style="margin-top:14px"><h3 style="margin:0 0 10px">消息通知</h3><div id="mcjWebPushSettingsMount" class="mcj-webpush-cs-mount"></div><p style="margin:10px 0 0;color:#9ca3af;font-size:12px;line-height:1.45">开启后可及时收到订单与会话相关推送；关闭开关仅取消本机订阅�?/p></section>'}
  function ensureCsWebPushScript(){
    return new Promise(function(resolve){
      if(window.MCJWebPush){resolve(window.MCJWebPush);return}
      var existing=document.querySelector('script[data-mcj-webpush-client]');
      if(existing){
        existing.addEventListener('load',function(){resolve(window.MCJWebPush)});
        existing.addEventListener('error',function(){resolve(null)});
        return;
      }
      var s=document.createElement('script');
      s.src='/src/web-push-client.js?v=20261009ship1';
      s.defer=true;
      s.setAttribute('data-mcj-webpush-client','1');
      s.onload=function(){resolve(window.MCJWebPush)};
      s.onerror=function(){resolve(null)};
      document.head.appendChild(s);
    });
  }
  function mountCsWebPushSettings(){
    try{
      ensureCsWebPushScript().then(function(api){
        var mount=document.getElementById('mcjWebPushSettingsMount');
        if(mount&&api&&typeof api.mountSettings==='function'){
          api.mountSettings(mount,{role:'customer_service'});
        }
      });
    }catch(e){}
  }
  function maybePromptCsWebPush(){
    try{
      ensureCsWebPushScript().then(function(api){
        if(api&&typeof api.maybePromptOnFirstVisit==='function'){
          api.maybePromptOnFirstVisit({role:'customer_service'});
        }
      });
    }catch(e){}
  }
  function sendChatImage(payload){
    var up=typeof payload==='string'?{url:payload}:(payload||{});
    var displayUrl=String(up.url||up.imageUrl||up.image_url||'').trim();
    var durable=String(up.storageRef||up.storage_ref||up.url||'').trim();
    if(!durable||!state.activeConversation)return Promise.resolve();
    var conv=activeConversation();
    if(!composerCanReply(conv)){
      toast(composerBlockReason(conv)||'当前无法发送消�?);
      return Promise.resolve();
    }
    var localId='local-img-'+Date.now();
    var preview=displayUrl||durable;
    var optimistic={
      id:localId,_localId:localId,_pending:true,
      conversationId:state.activeConversation,
      senderId:myServiceId()||'',
      senderRole:'customer_service',senderName:myServiceName()||'客服',
      messageType:'image',content:preview,imageUrl:preview,storageRef:up.storageRef||'',createdAt:new Date().toISOString()
    };
    if(!state.data)state.data=emptyDashboardData();
    if(!state.data.messages)state.data.messages=[];
    state.data.messages.push(optimistic);
    state.chatStickBottom=true;
    var box=root.querySelector('.cs-chat-messages');
    if(box){
      var empty=box.querySelector('.cs-empty');
      if(empty)empty.remove();
      box.insertAdjacentHTML('beforeend',messageHtml(optimistic));
      try{box.scrollTop=box.scrollHeight;}catch(e){}
    }
    return api('send_message',{conversation_id:state.activeConversation,content:durable,message_type:'image',image_url:displayUrl||durable}).then(function(res){
      if(res&&res.messageRow){
        state.data.messages=(state.data.messages||[]).filter(function(m){return m.id!==localId&&m._localId!==localId;});
        if(!state.data.messages.some(function(m){return m.id===res.messageRow.id;})){
          state.data.messages.push(Object.assign({},res.messageRow,{conversationId:res.messageRow.conversationId||state.activeConversation}));
        }
        if(box){
          var old=box.querySelector('[data-msg-id="'+localId+'"]');
          if(old)old.outerHTML=messageHtml(res.messageRow);
        }
      }
      return softRefresh();
    }).catch(function(err){
      // Do not leave a blank/orphan image message on failure.
      state.data.messages=(state.data.messages||[]).filter(function(m){return m.id!==localId&&m._localId!==localId;});
      if(box){
        var oldFail=box.querySelector('[data-msg-id="'+localId+'"]');
        if(oldFail)oldFail.remove();
      }
      toast('图片发送失败，请重�?);
    });
  }
  function closeQuickPanel(){
    state.quickOpen=false;
    state.quickEditing=null;
    root.querySelectorAll('[data-cs-quick-panel]').forEach(function(node){node.remove();});
    var btn=root.querySelector('[data-cs-quick]');
    if(btn){
      btn.setAttribute('aria-expanded','false');
      btn.classList.remove('is-on');
    }
  }
  function quickReplyById(id){
    return (state.quickReplies||[]).find(function(item){return String(item.id)===String(id);})||null;
  }
  function renderQuickSheet(){
    var panel=root.querySelector('[data-cs-quick-panel]');
    if(!panel||!state.quickOpen)return;
    var replies=(state.quickReplies||[]).filter(function(item){return item.enabled!==false;});
    var editing=state.quickEditing;
    var editItem=editing&&editing.id?quickReplyById(editing.id):null;
    var listHtml=replies.length?replies.map(function(item){
      return '<article class="cs-quick-item"><button type="button" class="cs-quick-send" data-quick-send-id="'+esc(item.id)+'"><strong>'+esc(item.title)+'</strong><span>'+esc(item.content)+'</span></button><button type="button" class="cs-quick-mini" data-quick-edit="'+esc(item.id)+'">编辑</button><button type="button" class="cs-quick-mini is-danger" data-quick-delete="'+esc(item.id)+'">删除</button></article>';
    }).join(''):'<p class="cs-quick-empty">还没有快捷回�?/p>';
    var formHtml='';
    if(editing){
      formHtml='<form class="cs-quick-form" data-quick-form action="#" onsubmit="return false">'+
        '<label>标题<input name="title" maxlength="40" value="'+esc(editItem?editItem.title:'')+'" placeholder="例如：付款提�?></label>'+
        '<label>回复内容<textarea name="content" maxlength="500" rows="3" placeholder="输入要发送的内容">'+esc(editItem?editItem.content:'')+'</textarea></label>'+
        '<div class="cs-quick-form-actions"><button type="button" class="cs-btn ghost" data-quick-cancel>取消</button><button type="button" class="cs-btn primary" data-quick-save>保存</button></div></form>';
    }
    panel.innerHTML=
      '<button type="button" class="cs-quick-backdrop" data-cs-quick-close aria-label="关闭快捷回复"></button>'+
      '<div class="cs-quick-card" role="dialog" aria-modal="false" aria-label="快捷回复">'+
      '<header class="cs-quick-head"><strong>快捷回复</strong><button type="button" class="cs-quick-x" data-cs-quick-close aria-label="关闭">×</button></header>'+
      '<div class="cs-quick-scroll">'+(editing?formHtml:listHtml)+'</div>'+
      (editing?'':'<footer class="cs-quick-foot"><button type="button" class="cs-btn primary" data-quick-add>新增快捷回复</button></footer>')+
      '</div>';
  }
  function openQuickReplies(){
    var wrap=root.querySelector('[data-cs-composer-wrap]');
    if(!wrap)return;
    root.querySelectorAll('[data-cs-emoji-panel]').forEach(function(node){node.hidden=true;});
    root.querySelectorAll('[data-cs-quick-panel]').forEach(function(node,index){if(index>0)node.remove();});
    var panel=root.querySelector('[data-cs-quick-panel]');
    if(!panel){
      panel=document.createElement('div');
      panel.className='cs-quick-sheet';
      panel.setAttribute('data-cs-quick-panel','1');
      wrap.appendChild(panel);
    }
    state.quickOpen=true;
    state.quickEditing=null;
    var btn=root.querySelector('[data-cs-quick]');
    if(btn){
      btn.setAttribute('aria-expanded','true');
      btn.classList.add('is-on');
    }
    panel.innerHTML='<button type="button" class="cs-quick-backdrop" data-cs-quick-close aria-label="关闭快捷回复"></button><div class="cs-quick-card" role="dialog" aria-label="快捷回复"><header class="cs-quick-head"><strong>快捷回复</strong><button type="button" class="cs-quick-x" data-cs-quick-close aria-label="关闭">×</button></header><p class="cs-quick-empty">读取快捷回复�?/p></div>';
    api('list_quick_replies').then(function(res){
      if(!state.quickOpen)return;
      state.quickReplies=res.replies||[];
      renderQuickSheet();
    }).catch(function(err){
      if(!state.quickOpen||!panel.isConnected)return;
      panel.innerHTML='<button type="button" class="cs-quick-backdrop" data-cs-quick-close aria-label="关闭"></button><div class="cs-quick-card"><header class="cs-quick-head"><strong>快捷回复</strong><button type="button" class="cs-quick-x" data-cs-quick-close aria-label="关闭">×</button></header><p class="cs-quick-empty">'+esc(err.message||'读取失败')+'</p></div>';
    });
  }
  function persistQuickReplies(next){
    return api('save_quick_replies',{replies:next}).then(function(res){
      state.quickReplies=(res&&res.replies)||next;
      state.quickEditing=null;
      if(state.quickOpen)renderQuickSheet();
      return res;
    });
  }
  function saveQuickReplyFromPanel(){
    var panel=root.querySelector('[data-cs-quick-panel]');
    if(!panel)return;
    var titleEl=panel.querySelector('[name="title"]');
    var contentEl=panel.querySelector('[name="content"]');
    var title=titleEl?String(titleEl.value||'').trim():'';
    var content=contentEl?String(contentEl.value||'').trim():'';
    if(!title||!content){toast('请填写标题和内容');return;}
    var replies=(state.quickReplies||[]).slice();
    var editing=state.quickEditing;
    if(editing&&editing.id){
      replies=replies.map(function(item){
        if(String(item.id)!==String(editing.id))return item;
        return Object.assign({},item,{title:title,content:content,enabled:true});
      });
    }else{
      replies.push({id:'qr'+Date.now().toString(36),title:title,content:content,enabled:true,sort:replies.length});
    }
    persistQuickReplies(replies).then(function(){toast('快捷回复已保�?);}).catch(function(err){toast(err.message||'保存失败');});
  }
  function sendChatMessage(overrideText){
    if(state.sendingChat)return;
    var conv=activeConversation();
    if(!composerCanReply(conv)){
      toast(composerBlockReason(conv)||'当前无法发送消�?);
      syncComposerEnabled();
      return;
    }
    var input=root.querySelector(COMPOSER_SEL);
    var forced=overrideText!=null;
    var content=forced?String(overrideText):String((input&&input.value)||state.composerDraft||'');
    // Keep exact draft for failure restore; only trim for empty check / API.
    var trimmed=content.trim();
    if(!trimmed||!state.activeConversation)return;
    var cid=state.activeConversation;
    var localId='local-txt-'+Date.now()+'-'+Math.random().toString(36).slice(2,6);
    var optimistic={
      id:localId,_localId:localId,_pending:true,
      conversationId:cid,
      senderId:myServiceId()||'',
      senderRole:'customer_service',senderName:myServiceName()||'客服',
      messageType:'text',content:trimmed,createdAt:new Date().toISOString()
    };
    state.sendingChat=true;
    if(!forced){
      state.composerDraft='';
      if(state.composerDrafts)state.composerDrafts[cid]='';
      if(input){
        input.value='';
        try{input.style.height='';}catch(e){}
      }
    }
    state.composerFocused=true;
    if(!state.data)state.data=emptyDashboardData();
    if(!state.data.messages)state.data.messages=[];
    state.data.messages.push(optimistic);
    state.chatStickBottom=true;
    var list=state.data.conversations||[];
    var cIdx=list.findIndex(function(c){return c.id===cid});
    if(cIdx>=0){
      list[cIdx]=Object.assign({},list[cIdx],{
        lastMessage:trimmed,
        lastTime:optimistic.createdAt,
        updatedAt:optimistic.createdAt,
        unread:0,unreadCount:0
      });
    }
    var box=root.querySelector('.cs-chat-messages');
    if(box){
      var empty=box.querySelector('.cs-empty');
      if(empty)empty.remove();
      box.insertAdjacentHTML('beforeend',messageHtml(optimistic));
      try{box.scrollTop=box.scrollHeight;}catch(e){}
    }else if(root.querySelector('.cs-chat-layout')){
      patchConversationMessages();
    }
    syncComposerEnabled();
    var safety=setTimeout(function(){state.sendingChat=false;syncComposerEnabled();},12000);
    api('send_message',{conversation_id:cid,content:trimmed}).then(function(res){
      if(res&&res.messageRow){
        var server=res.messageRow;
        if(!server.conversationId)server.conversationId=cid;
        state.data.messages=(state.data.messages||[]).filter(function(m){return m.id!==localId&&m._localId!==localId;});
        if(!state.data.messages.some(function(m){return m.id===server.id;})){
          state.data.messages.push(server);
        }
        if(box){
          var old=box.querySelector('[data-msg-id="'+localId+'"]');
          if(old)old.outerHTML=messageHtml(server);
        }
      }else{
        // No row returned �?drop pending flag; softRefresh/realtime will reconcile.
        state.data.messages=(state.data.messages||[]).map(function(m){
          if(m.id!==localId&&m._localId!==localId)return m;
          return Object.assign({},m,{_pending:false});
        });
        if(box){
          var node=box.querySelector('[data-msg-id="'+localId+'"]');
          if(node)node.outerHTML=messageHtml(Object.assign({},optimistic,{_pending:false}));
        }
      }
      return softRefresh();
    }).catch(function(err){
      state.data.messages=(state.data.messages||[]).map(function(m){
        if(m.id!==localId&&m._localId!==localId)return m;
        return Object.assign({},m,{_pending:false,_failed:true});
      });
      if(box){
        var failedNode=box.querySelector('[data-msg-id="'+localId+'"]');
        if(failedNode)failedNode.outerHTML=messageHtml(Object.assign({},optimistic,{_pending:false,_failed:true}));
      }
      // Keep original text on failure; do not remount composer.
      state.composerDraft=content;
      if(!state.composerDrafts)state.composerDrafts={};
      state.composerDrafts[cid]=content;
      var input2=root.querySelector(COMPOSER_SEL);
      if(input2){
        input2.value=content;
        try{
          input2.focus({preventScroll:true});
          var len=content.length;
          input2.setSelectionRange(len,len);
        }catch(e){}
      }
      toast(err.message||'发送失�?);
    }).finally(function(){
      clearTimeout(safety);
      state.sendingChat=false;
      syncComposerEnabled();
    });
  }
  document.addEventListener('compositionstart',function(e){
    if(e.target&&e.target.matches&&e.target.matches('[data-cs-companion-search]'))companionSearchComposing=true;
  },true);
  document.addEventListener('compositionend',function(e){
    if(e.target&&e.target.matches&&e.target.matches('[data-cs-companion-search]')){
      companionSearchComposing=false;
      scheduleCompanionResults(e.target);
    }
  },true);
  document.addEventListener('input',function(e){
    if(!e.target||!e.target.closest)return;
    if(e.target.closest('form[data-login]'))captureLoginDraft();
    if(e.target.matches&&e.target.matches(COMPOSER_SEL)){
      state.composerDraft=String(e.target.value||'');
      if(state.activeConversation){
        if(!state.composerDrafts)state.composerDrafts={};
        state.composerDrafts[state.activeConversation]=state.composerDraft;
      }
      state.composerFocused=true;
      autoResizeComposer(e.target);
      syncComposerEnabled();
      syncKeyboardInset();
    }
    if(e.target.matches&&e.target.matches('[data-cs-companion-search]')){
      if(e.isComposing||companionSearchComposing)return;
      scheduleCompanionResults(e.target);
    }
    if(e.target.matches&&e.target.matches('[data-order-query]')){
      state.orderQuery=String(e.target.value||'');
      var orderQ=state.orderQuery.trim().toLowerCase();
      root.querySelectorAll('[data-order-search]').forEach(function(el){
        var hay=String(el.getAttribute('data-order-search')||'');
        el.hidden=!!(orderQ&&hay.indexOf(orderQ)<0);
      });
      var shown=root.querySelectorAll('.cs-order-card:not([hidden])').length;
      var countNote=root.querySelector('.cs-dash-head p');
      if(countNote&&state.route==='orders')countNote.textContent='�?'+shown+' �?;
    }
  },true);
  document.addEventListener('focusin',function(e){
    if(e.target&&e.target.matches&&e.target.matches(COMPOSER_SEL)){
      state.composerFocused=true;
    }
  },true);
  document.addEventListener('focusout',function(e){
    if(e.target&&e.target.matches&&e.target.matches(COMPOSER_SEL)){
      state.composerDraft=String(e.target.value||'');
      if(state.activeConversation){
        if(!state.composerDrafts)state.composerDrafts={};
        state.composerDrafts[state.activeConversation]=state.composerDraft;
      }
      // Keep sticky focus flag during poll windows; only clear if focus left the composer wrap.
      setTimeout(function(){
        var ae=document.activeElement;
        if(!(ae&&ae.matches&&ae.matches(COMPOSER_SEL)))state.composerFocused=false;
      },0);
    }
  },true);
  document.addEventListener('change',function(e){
    if(!e.target||!e.target.matches)return;
    if(e.target.closest&&e.target.closest('form[data-login]'))captureLoginDraft();
    if(e.target.matches('[data-order-filter]')){state.orderFilter=e.target.value;state.orderGroup='';paint()}
  });
  document.addEventListener('keydown',function(e){
    if(e.key!=='Enter')return;
    if(e.isComposing||e.keyCode===229)return;
    if(e.target&&e.target.matches&&e.target.matches('[data-cs-companion-search]')){
      e.preventDefault();
      var q=String(e.target.value||'').trim();
      if(!q)return;
      api('search_proxy_people',{role:'companion',q:q,limit:5}).then(function(res){
        var items=(res&&res.items)||[];
        openCompanionChat(items.length===1?items[0].id:q);
      }).catch(function(){
        var items=filterCompanions(q);
        openCompanionChat(items.length===1?items[0].id:q);
      });
      return;
    }
    var input=e.target&&e.target.closest&&e.target.closest(COMPOSER_SEL);
    if(!input)return;
    // Shift+Enter = newline (textarea default); Enter alone = send.
    if(e.shiftKey)return;
    e.preventDefault();
    e.stopPropagation();
    sendChatMessage();
  },true);
  document.addEventListener('submit',function(e){
    if(e.target.matches('[data-send-message]')){
      e.preventDefault();
      e.stopPropagation();
      sendChatMessage();
      return;
    }
    if(e.target.matches('[data-login]')){e.preventDefault();var form=e.target;var fd=new FormData(form);var btn=form.querySelector('[type="submit"]');var remember=!!fd.get('remember');captureLoginDraft();state.loginError='';state.loginBusy=true;updateLoginChrome();if(Auth&&Auth.setFormError)Auth.setFormError(form,'');else{var box=form.querySelector('[data-auth-error]');if(box)box.textContent='';}if(Auth&&Auth.setLoading)Auth.setLoading(btn,true);else if(btn){btn.disabled=true;btn.textContent='登录中�?;}api('login',{account:String(fd.get('account')||'').trim(),password:String(fd.get('password')||''),remember:remember}).then(function(res){saveSession(res.session,true);state.loginBusy=false;state.loginError='';state.loginDraft={account:'',password:'',remember:false};location.assign('/customer-service/dashboard/');}).catch(function(err){state.loginBusy=false;state.loginError=err.message||'账号或密码错误�?;updateLoginChrome();if(Auth&&Auth.setLoading)Auth.setLoading(btn,false,'登录');else if(btn){btn.disabled=false;btn.textContent='登录';}if(Auth&&Auth.setFormError)Auth.setFormError(form,state.loginError);else{var errBox=form.querySelector('[data-auth-error]');if(errBox)errBox.textContent=state.loginError;else toast(state.loginError);}restoreLoginDraft();});return}if(e.target.matches('[data-order-form]')){e.preventDefault();if(state._proxySubmitting)return;var form=e.target;var fd2=new FormData(form),order={};fd2.forEach(function(v,k){order[k]=String(v||'')});var bossId=String(order.boss_id||'').trim();var bossUid=String(order.boss_uid||'').trim();var mode=(form.querySelector('[name="publish_mode"]:checked')||{}).value||'assigned';var companionId=mode==='public'?'':String(order.companion_id||'').trim();if(!bossId&&!bossUid){toast('请选择老板');return;}if(mode==='assigned'&&!companionId){toast('请选择指定陪玩');return;}order.boss_id=bossId||bossUid;order.boss_uid=bossUid||'';order.companion_id=companionId||null;order.send_to_hall=mode==='public';order.order_type=mode==='public'?'open_grab':(order.order_type||'direct_companion');order.hours=String(Math.max(1,Math.round(Number(order.hours)||1)));order.boss_note=String(order.boss_note||'').trim();order.idempotency_key='cs-proxy-'+String(Date.now())+'-'+Math.random().toString(36).slice(2,8);var total=Number(order.total_amount||0);var before=Number((state._proxyWallet&&state._proxyWallet.availableBalance)!=null?state._proxyWallet.availableBalance:((form.querySelector('[data-proxy-bal-before]')||{}).textContent||0));if(!(total>0)){toast('总金额无�?);return;}if(!!(state._proxyWallet&&state._proxyWallet.frozen)){toast('老板钱包已冻结，禁止下单');return;}if(!(before+0.001>=total)){toast('老板余额不足，禁止下�?);return;}if(!confirm('确认扣除老板 '+total.toFixed(2)+' 猫粮并派单？'))return;state._proxySubmitting=true;var btns=[].slice.call(form.querySelectorAll('[data-proxy-submit]'));btns.forEach(function(btn){btn.disabled=true;btn.textContent='提交中�?;});api('create_order',{order:order}).then(function(res){toast(res.message||'已扣款并派单');try{sessionStorage.removeItem('mcjGameplayOrderDraft');}catch(e){}go(res.sentToGrabHall?'/customer-service/grab-hall':'/customer-service/orders');return softRefresh()}).catch(function(err){state._proxySubmitting=false;toast(err.message||'创建订单失败');btns.forEach(function(btn){btn.disabled=false;btn.textContent='确认扣款并派�?;});}).finally(function(){});return}if(e.target.matches('[data-compensation-form]')){e.preventDefault();var cf=new FormData(e.target),payload={};cf.forEach(function(v,k){payload[k]=String(v||'')});if(payload.boss_uid&&payload.boss_uid.trim())payload.boss_id=payload.boss_uid.trim();api('apply_compensation',payload).then(function(res){toast(res.message||'补偿申请已提�?);go('/customer-service/orders');return softRefresh()}).catch(function(err){toast(err.message)});return}if(e.target.matches('[data-report-form]')){e.preventDefault();toast('客服不能自行填写应付工资，请使用工资记录申诉');return}
  });
  document.addEventListener('click',function(e){
    if(e.target.closest('[data-clock-in]')){
      e.preventDefault();
      runClock('clock_in');
      return;
    }
    if(e.target.closest('[data-clock-out]')){
      e.preventDefault();
      runClock('clock_out');
      return;
    }
    if(e.target.closest('[data-cs-notices]')){
      e.preventDefault();
      e.stopPropagation();
      if(state.csNoticeOpen)closeCsNotices();
      else openCsNotices();
      return;
    }
    if(e.target.closest('[data-cs-notice-close]')){
      e.preventDefault();
      closeCsNotices();
      return;
    }
    if(e.target.closest('[data-cs-notice-read-all]')){
      e.preventDefault();
      var tokAll=token();
      if(!tokAll)return;
      if(window.MCJAppBadge&&typeof window.MCJAppBadge.markAll==='function'){
        window.MCJAppBadge.markAll().then(function(body){
          if(body&&body.ok===false){toast(body.message||'已读状态写入失�?);return;}
          (state.csNoticeItems||[]).forEach(function(n){n.isRead=true;n.readAt=n.readAt||new Date().toISOString();});
          paintCsNoticeList();
          return fetchCsNoticeInbox();
        }).catch(function(err){toast((err&&err.message)||'已读状态写入失�?);});
      }else{
        notifyApi('badge_read_all',{}).then(function(){return fetchCsNoticeInbox();}).catch(function(err){toast((err&&err.message)||'已读状态写入失�?);});
      }
      return;
    }
    var noticeItem=e.target.closest('[data-cs-notice-id]');
    if(noticeItem){
      e.preventDefault();
      var nid=noticeItem.getAttribute('data-cs-notice-id')||'';
      var nhref=noticeItem.getAttribute('data-cs-notice-href')||'';
      var afterRead=function(){
        (state.csNoticeItems||[]).forEach(function(n){if(String(n.id)===String(nid)){n.isRead=true;n.readAt=n.readAt||new Date().toISOString();}});
        paintCsNoticeList();
        if(window.MCJAppBadge&&typeof window.MCJAppBadge.refreshUnreadCount==='function')window.MCJAppBadge.refreshUnreadCount();
        if(nhref){closeCsNotices();go(nhref);}
        else fetchCsNoticeInbox().catch(function(){});
      };
      if(window.MCJAppBadge&&typeof window.MCJAppBadge.markOne==='function'&&nid){
        window.MCJAppBadge.markOne(nid).then(function(body){
          if(body&&body.ok===false){toast(body.message||'已读状态写入失�?);return;}
          afterRead();
        }).catch(function(err){toast((err&&err.message)||'已读状态写入失�?);});
      }else if(nid){
        notifyApi('badge_read',{id:nid}).then(afterRead).catch(function(err){toast((err&&err.message)||'已读状态写入失�?);});
      }
      return;
    }
    if(e.target.closest('[data-cs-quick-close]')){
      e.preventDefault();
      closeQuickPanel();
      return;
    }
    if(e.target.closest('[data-cs-quick]')){
      e.preventDefault();
      if(root.querySelector('[data-cs-quick-panel]'))closeQuickPanel();
      else openQuickReplies();
      return;
    }
    if(state.quickOpen&&!e.target.closest('[data-cs-quick-panel],[data-cs-quick]')){
      closeQuickPanel();
    }
    if(!e.target.closest('[data-cs-emoji-panel],[data-cs-emoji]')){
      var emojiOpen=root.querySelector('[data-cs-emoji-panel]');
      if(emojiOpen)emojiOpen.hidden=true;
    }
    var quickSend=e.target.closest('[data-quick-send-id]');
    if(quickSend){
      e.preventDefault();
      if(state.sendingChat)return;
      var picked=quickReplyById(quickSend.getAttribute('data-quick-send-id'));
      if(!picked)return;
      closeQuickPanel();
      sendChatMessage(picked.content||'');
      return;
    }
    if(e.target.closest('[data-quick-add]')){
      e.preventDefault();
      state.quickEditing={mode:'new'};
      renderQuickSheet();
      return;
    }
    var quickEdit=e.target.closest('[data-quick-edit]');
    if(quickEdit){
      e.preventDefault();
      state.quickEditing={mode:'edit',id:quickEdit.getAttribute('data-quick-edit')};
      renderQuickSheet();
      return;
    }
    if(e.target.closest('[data-quick-cancel]')){
      e.preventDefault();
      state.quickEditing=null;
      renderQuickSheet();
      return;
    }
    var quickDelete=e.target.closest('[data-quick-delete]');
    if(quickDelete){
      e.preventDefault();
      var deleteId=quickDelete.getAttribute('data-quick-delete');
      var doomed=quickReplyById(deleteId);
      if(!doomed)return;
      if(!window.confirm('删除快捷回复�?+doomed.title+'」？'))return;
      persistQuickReplies((state.quickReplies||[]).filter(function(item){return String(item.id)!==String(deleteId);})).then(function(){toast('已删�?);}).catch(function(err){toast(err.message||'删除失败');});
      return;
    }
    if(e.target.closest('[data-quick-save]')){
      e.preventDefault();
      saveQuickReplyFromPanel();
      return;
    }
    if(e.target.closest('[data-cs-send]')){
      e.preventDefault();
      e.stopPropagation();
      sendChatMessage();
      return;
    }
    if(e.target.closest('[data-cs-emoji]')){
      e.preventDefault();
      var input=root.querySelector(COMPOSER_SEL);
      if(!input||input.disabled)return;
      closeQuickPanel();
      var emojis=['😊','😂','👍','❤️','🙏','🔥','�?,'😺','👌','🎉'];
      var emojiPanel=root.querySelector('[data-cs-emoji-panel]');
      if(!emojiPanel){
        emojiPanel=document.createElement('div');
        emojiPanel.setAttribute('data-cs-emoji-panel','1');
        emojiPanel.className='cs-emoji-pop';
        emojiPanel.innerHTML=emojis.map(function(em){return '<button type="button" data-cs-pick-emoji="'+em+'" aria-label="'+em+'">'+em+'</button>';}).join('');
        var wrap=root.querySelector('[data-cs-composer-wrap]');
        if(wrap)wrap.appendChild(emojiPanel);
      }else{
        emojiPanel.hidden=!emojiPanel.hidden;
      }
      return;
    }
    var pickEm=e.target.closest('[data-cs-pick-emoji]');
    if(pickEm){
      e.preventDefault();
      var input2=root.querySelector(COMPOSER_SEL);
      if(!input2||input2.disabled)return;
      input2.value=String(input2.value||'')+pickEm.getAttribute('data-cs-pick-emoji');
      state.composerDraft=input2.value;
      autoResizeComposer(input2);
      syncComposerEnabled();
      input2.focus();
      return;
    }
    if(e.target.closest('[data-cs-image]')){
      e.preventDefault();
      var conv=activeConversation();
      if(!composerCanReply(conv)){toast(composerBlockReason(conv)||'当前无法发送图�?);return}
      var Media=window.MCJChatMedia;
      if(!Media){toast('图片组件未加�?);return}
      var token=(state.session&&state.session.token)||'';
      var statusEl=root.querySelector('[data-cs-upload-status]');
      Media.pickAndSendImages({
        token:token,
        conversationId:String(state.activeConversation||''),
        multiple:true,
        onStatus:function(t){if(statusEl)statusEl.textContent=t||'';},
        onError:function(){toast('图片发送失败，请重�?);},
        onUploaded:function(url,up){return sendChatImage(up||{url:url});}
      }).then(function(){if(statusEl)setTimeout(function(){statusEl.textContent='';},1500);});
      return;
    }
    var retryImg=e.target.closest('[data-retry-img]');
    if(retryImg){
      e.preventDefault();
      var id=retryImg.getAttribute('data-retry-img');
      var node=root.querySelector('[data-msg-id="'+id+'"]');
      var url='';
      if(node){
        var a=node.querySelector('[data-chat-image]');
        url=a?a.getAttribute('data-chat-image'):'';
      }
      if(url)sendChatImage(url);
      return;
    }
    var filterBtn=e.target.closest('[data-conv-filter]');
    if(filterBtn){
      e.preventDefault();
      state.convFilter=filterBtn.getAttribute('data-conv-filter')||'active';
      if(state.route==='conversations'){
        if(root.querySelector('.cs-chat-layout')&&patchConversationMessages()){/* ok */}
        else paint();
      }
      return;
    }
    var orderGroupBtn=e.target.closest('[data-order-group]');
    if(orderGroupBtn){
      e.preventDefault();
      state.orderGroup=orderGroupBtn.getAttribute('data-order-group')||'';
      state.orderFilter='';
      paint();
      return;
    }
    var orderMoreBtn=e.target.closest('[data-order-more]');
    if(orderMoreBtn){
      e.preventDefault();
      var orderCardEl=orderMoreBtn.closest('.cs-order-card');
      var orderMenu=orderCardEl&&orderCardEl.querySelector('.cs-order-more');
      if(!orderMenu)return;
      var orderOpen=orderMenu.hasAttribute('hidden');
      root.querySelectorAll('.cs-order-more').forEach(function(el){el.hidden=true;});
      root.querySelectorAll('[data-order-more]').forEach(function(el){el.setAttribute('aria-expanded','false');});
      if(orderOpen){
        orderMenu.hidden=false;
        orderMoreBtn.setAttribute('aria-expanded','true');
      }
      return;
    }
    // Only real nav controls �?never #serviceApp[data-route] (that mapped every chat click to 工作�?.
    var moreBtn=e.target.closest('[data-cs-more]');
    if(moreBtn && !moreBtn.closest('[data-cs-more-sheet]')){
      e.preventDefault();
      var moreSheet=root.querySelector('[data-cs-more-sheet]');
      if(moreSheet)moreSheet.hidden=false;
      return;
    }
    if(e.target.closest('[data-cs-more-close]') || e.target.classList.contains('cs-more-sheet')){
      var moreClose=root.querySelector('[data-cs-more-sheet]');
      if(moreClose)moreClose.hidden=true;
      return;
    }
    var foldBtn=e.target.closest('[data-cs-fold]');
    if(foldBtn){
      e.preventDefault();
      var foldKey=foldBtn.getAttribute('data-cs-fold')||'';
      var foldBody=foldKey?root.querySelector('[data-cs-fold-body="'+foldKey+'"]'):(foldBtn.parentElement&&foldBtn.parentElement.querySelector('.cs-fold-body'));
      if(!foldBody)return;
      var opening=foldBody.hasAttribute('hidden');
      if(opening)foldBody.removeAttribute('hidden');
      else foldBody.setAttribute('hidden','');
      foldBtn.setAttribute('aria-expanded', opening?'true':'false');
      if(foldKey==='att')state.attOpen=opening;
      var foldEm=foldBtn.querySelector('em');
      if(foldEm && foldEm.getAttribute('data-fold-static')!=='1')foldEm.textContent=opening?'收起':'查看 >';
      return;
    }
    var r=e.target.closest('a[data-route], button[data-route]');
    if(r&&r!==root&&!r.closest('form[data-send-message], form[data-login]')){
    e.preventDefault();
    e.stopPropagation();
    var fill=r.getAttribute('data-gp-fill');
    if(fill!=null){
      try{sessionStorage.setItem('mcjGameplayOrderDraft',JSON.stringify({productId:fill,name:r.getAttribute('data-gp-name')||'',price:r.getAttribute('data-gp-price')||'',unit:r.getAttribute('data-gp-unit')||'',bossId:r.getAttribute('data-gp-boss')||''}));}catch(err){}
    }
    var targetPath=r.getAttribute('data-route');
    var queueFilter=r.getAttribute('data-conv-filter');
    if(queueFilter)state.convFilter=queueFilter;
    if(!targetPath||targetPath==='/'||targetPath==='/customer-service'||targetPath==='/customer-service/')return;
    setTimeout(function(){ go(targetPath); }, 0);
    return;
  }var confirmPayBtn=e.target.closest('[data-payroll-confirm]');if(confirmPayBtn){if(!confirm('确认已收到该笔工资？'))return;api('confirm_payroll_receipt',{payrollId:confirmPayBtn.dataset.payrollConfirm}).then(function(res){toast(res.message||'已确认收款');return softRefresh()}).catch(function(err){toast(err.message)});return}var appealBtn=e.target.closest('[data-payroll-appeal]');if(appealBtn){var reason=prompt('请填写金额异常原因');if(!reason)return;api('appeal_payroll',{payrollId:appealBtn.dataset.payrollAppeal,reason:reason}).then(function(res){toast(res.message||'异常反馈已提交');return softRefresh()}).catch(function(err){toast(err.message)});return}
  var wdBtn=e.target.closest('[data-request-salary-withdraw]');if(wdBtn){if(wdBtn.disabled)return;if(!confirm('确认按系统计算金额申请本周结算？金额不可修改，将进入待周五结算�?))return;wdBtn.disabled=true;api('request_salary_withdraw',{}).then(function(res){toast(res.message||('已申�?'+money(res.amount||0)+'，预计发�?'+(res.settlementDate||'')));return softRefresh()}).catch(function(err){toast(err.message||'申请失败');wdBtn.disabled=false});return}
  var logoutCancel=e.target.closest('[data-logout-cancel]');
  if(logoutCancel){
    var cancelModal=logoutCancel.closest('.cs-modal');
    if(cancelModal)cancelModal.remove();
    state.logoutConfirmOpen=false;
    return;
  }
  var logoutConfirm=e.target.closest('[data-logout-confirm]');
  if(logoutConfirm){
    if(state.logoutBusy)return;
    state.logoutBusy=true;
    logoutConfirm.disabled=true;
    clearSession();
    try{if(window.MCJWebPush&&window.MCJWebPush.disablePush)window.MCJWebPush.disablePush()}catch(ePushOff){}
    if(window.MCJRoleGate&&window.MCJRoleGate.logout)window.MCJRoleGate.logout('customer_service');
    location.replace('/customer-service/login/');
    return;
  }
  if(e.target.closest('[data-logout]')){
    if(state.logoutConfirmOpen||document.querySelector('[data-logout-confirm-modal]'))return;
    state.logoutConfirmOpen=true;
    document.body.insertAdjacentHTML('beforeend',
      '<div class="cs-modal" data-logout-confirm-modal role="dialog" aria-modal="true" aria-labelledby="csLogoutTitle">'+
      '<div class="cs-dialog cs-form" style="max-width:360px;width:min(92vw,360px)">'+
      '<h3 id="csLogoutTitle" style="margin:0 0 8px;font-size:18px">确定退出登录？</h3>'+
      '<p style="margin:0 0 18px;color:var(--muted);line-height:1.55">退出后需要重新登录客服工作台�?/p>'+
      '<div style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap">'+
      '<button type="button" class="cs-btn" data-logout-cancel>取消</button>'+
      '<button type="button" class="cs-btn primary" data-logout-confirm>确认退�?/button>'+
      '</div></div></div>');
    return;
  }
  if(e.target.closest('[data-retry-conv]')){e.preventDefault();state.error='';state.pollError='';load();return}
  var retryThread=e.target.closest('[data-retry-thread]');
  if(retryThread){e.preventDefault();loadActiveConversationMessages(retryThread.getAttribute('data-retry-thread'),{force:true});return}
  var olderBtn=e.target.closest('[data-load-older]');
  if(olderBtn){
    e.preventDefault();
    var olderId=olderBtn.getAttribute('data-load-older');
    var olderMeta=(state.threadMeta||{})[olderId]||{};
    if(olderMeta.oldest)loadActiveConversationMessages(olderId,{before:olderMeta.oldest});
    return;
  }
  if(e.target.closest('[data-refresh]')){hardRefresh();return}
  var attPageBtn=e.target.closest('[data-att-page]');
  if(attPageBtn){
    e.preventDefault();
    if(attPageBtn.disabled)return;
    var dir=attPageBtn.getAttribute('data-att-page');
    var total=monthAttendanceRows().length;
    var maxPage=Math.max(0,Math.ceil(total/ATT_PAGE_SIZE)-1);
    if(dir==='prev')state.attPage=Math.max(0,(Number(state.attPage)||0)-1);
    else if(dir==='next')state.attPage=Math.min(maxPage,(Number(state.attPage)||0)+1);
    state.attOpen=true;
    if(state.route==='dashboard')paint();
    return;
  }
  if(e.target.closest('[data-open-conv-list]')){state.showConversationList=true;if(state.route==='conversations')paint();return}
  if(e.target.closest('[data-close-conv-list]')){state.showConversationList=false;if(state.route==='conversations')paint();return}
  if(e.target.closest('[data-cs-new-chat]')){e.preventDefault();openNewChatModal();return}
  var startCompanionBtn=e.target.closest('[data-start-companion]');
  if(startCompanionBtn){
    e.preventDefault();
    openCompanionChat(startCompanionBtn.getAttribute('data-start-companion'));
    return;
  }
  var c=e.target.closest('[data-conversation]');if(c){e.preventDefault();e.stopPropagation();var cid=c.dataset.conversation;setTimeout(function(){
      var prev=state.activeConversation;
      if(prev&&prev!==cid){
        saveComposerDraftFor(prev);
        var pending=String((state.composerDrafts&&state.composerDrafts[prev])||state.composerDraft||'').trim();
        if(pending&&!confirm('当前会话有未发送内容，切换后将为你保留草稿。确定切换？'))return;
      }
      softRefreshSeq+=1;
      state.suppressAutoSelect=false;
      state.activeConversation=cid;
      state.showConversationList=false;
      state.route='conversations';
      // Switch filter tab to match selected conversation bucket.
      var picked=((state.data&&state.data.conversations)||[]).find(function(x){return x.id===cid});
      if(picked)state.convFilter=convBucket(picked);
      if(picked&&!isLockedByOther(picked))clearUnreadLocally(cid);
      loadComposerDraftFor(cid);
      paint();
      markConversationRead(cid);
      loadActiveConversationMessages(cid).then(function(){bindRealtime(cid);});
    },0);return}var take=e.target.closest('[data-take]');if(take){e.preventDefault();e.stopPropagation();
      if(take.disabled||take.getAttribute('data-taking')==='1')return;
      var cid=String(take.getAttribute('data-take')||take.dataset.take||'').trim();
      if(!cid){toast('会话无效');return;}
      take.setAttribute('data-taking','1');
      take.disabled=true;
      take.textContent='接待中�?;
      acceptConversation(cid).then(function(){
        // Button DOM may have been replaced; sync via patch/paint.
        if(root.querySelector('.cs-chat-layout'))patchConversationMessages();
        else if(state.route==='conversations')paint();
        syncComposerEnabled();
      }).catch(function(err){
        take.disabled=false;
        take.removeAttribute('data-taking');
        take.textContent='开始接�?;
        toast(err&&err.message?err.message:'接待失败');
        if(root.querySelector('.cs-chat-layout'))patchConversationMessages();
      });
      return;
    }var endTake=e.target.closest('[data-end]');if(endTake){e.preventDefault();if(!confirm('确认结束本次对话吗？结束后会话只读，聊天记录保留�?))return;
      var endId=String(endTake.dataset.end||'').trim();
      api('end_conversation',{id:endId,conversation_id:endId}).then(function(res){
        var rewardMsg=(res.reward&&res.reward.message)||'';
        var msg=rewardMsg||res.message||'已结束对�?;
        if(!rewardMsg&&/奖励已到账|已结�?*猫粮/i.test(String(res.message||''))){
          msg='本次仅为咨询，未产生有效订单，不结算猫粮�?;
        }
        toast(msg);
        applyEndedLocally(endId);
        state.acceptLock=null;
        state.activeConversation='';
        state.suppressAutoSelect=true;
        state.convFilter='ended';
        state.showConversationList=true;
        state.composerDraft='';
        state.route='conversations';
        paint();
        syncPoolCounters();
      }).catch(function(err){toast(err.message||'结束对话失败')});return}
    var transferBtn=e.target.closest('[data-transfer-cs]');
    if(transferBtn){e.preventDefault();openTransferModal(String(transferBtn.dataset.transferCs||'').trim());return;}
    var adminTake=e.target.closest('[data-admin-takeover]');
    if(adminTake){
      e.preventDefault();
      var aid=String(adminTake.dataset.adminTakeover||'').trim();
      if(!aid)return;
      if(!confirm('确认强制接管该订单会话？原负责客服将立即失去输入和操作权限�?))return;
      adminTake.disabled=true;
      api('admin_takeover',{id:aid,conversation_id:aid}).then(function(res){
        toast(res.message||'已接�?);
        return softRefresh().then(function(){state.activeConversation=aid;state.convFilter='active';paint();});
      }).catch(function(err){adminTake.disabled=false;toast(err.message||'接管失败');});
      return;
    }
    var afterSales=e.target.closest('[data-after-sales]');
    if(afterSales){
      e.preventDefault();
      var oid=String(afterSales.dataset.afterSales||'').trim();
      if(!oid)return;
      if(!confirm('确认创建独立售后会话？将生成新会话并重新指定负责客服�?))return;
      afterSales.disabled=true;
      api('create_after_sales_conversation',{order_id:oid}).then(function(res){
        toast(res.message||'已创建售后会�?);
        var nid=res.conversationId||(res.conversation&&res.conversation.id)||'';
        return softRefresh().then(function(){if(nid){state.activeConversation=nid;state.convFilter='active';}paint();});
      }).catch(function(err){afterSales.disabled=false;toast(err.message||'创建失败');});
      return;
    }
    var doTransfer=e.target.closest('[data-do-transfer]');
    if(doTransfer){
      e.preventDefault();
      var convId=String(doTransfer.dataset.doTransfer||'').trim();
      var sel=document.querySelector('[data-transfer-target]');
      var target=String((sel&&sel.value)||'').trim();
      if(!target){toast('请选择目标客服');return;}
      if(!confirm('确认转交？转交后你将立即变为只读，目标客服获得操作权限�?))return;
      doTransfer.disabled=true;
      api('transfer_to_cs',{id:convId,conversation_id:convId,target_cs_id:target}).then(function(res){
        toast(res.message||'转交成功');
        var modalEl=doTransfer.closest('.cs-modal');if(modalEl)modalEl.remove();
        return softRefresh();
      }).catch(function(err){doTransfer.disabled=false;toast(err.message||'转交失败');});
      return;
    }
    var proofLight=e.target.closest('[data-proof-lightbox]');if(proofLight){
      e.preventDefault();
      var pUrl=proofLight.getAttribute('data-proof-lightbox')||'';
      var pOrderId=proofLight.getAttribute('data-proof-order-id')||'';
      var pReceiptId=proofLight.getAttribute('data-proof-receipt-id')||'';
      function openProofLightbox(url){
        if(!url||/^proof:/i.test(url)){toast('付款截图暂时无法打开');return;}
        var oldLb=document.getElementById('csProofLightbox');if(oldLb)oldLb.remove();
        var lb=document.createElement('div');
        lb.id='csProofLightbox';
        lb.className='cs-modal';
        lb.innerHTML='<div class="cs-dialog" style="max-width:min(96vw,920px);padding:12px;text-align:center"><img src="'+esc(url)+'" alt="付款截图大图" style="max-width:100%;max-height:80vh;object-fit:contain;border-radius:12px"><div style="margin-top:10px"><button class="cs-btn" type="button" data-close-modal>关闭</button></div></div>';
        document.body.appendChild(lb);
      }
      function cacheProofUrl(orderId,url,receiptId){
        if(!orderId||!url||!state.data||!Array.isArray(state.data.orders))return;
        var idx=state.data.orders.findIndex(function(o){return o.id===orderId});
        if(idx>=0){
          state.data.orders[idx]=Object.assign({},state.data.orders[idx],{
            paymentProofUrl:url,
            paymentReceiptId:receiptId||state.data.orders[idx].paymentReceiptId||''
          });
        }
      }
      if(pOrderId){
        // Always re-sign on open so expired/rotating poll URLs do not block CS preview.
        api('get_payment_proof',{id:pOrderId,receipt_id:pReceiptId||undefined}).then(function(res){
          var url=res.paymentProofUrl||'';
          cacheProofUrl(pOrderId,url,res.paymentReceiptId||pReceiptId);
          openProofLightbox(url||pUrl);
        }).catch(function(err){
          if(pUrl&&!/^proof:/i.test(pUrl))openProofLightbox(pUrl);
          else toast(err.message||'付款截图加载失败');
        });
        return;
      }
      openProofLightbox(pUrl);
      return;
    }var discordCopy=e.target.closest('[data-discord-copy]');if(discordCopy){
      var discordText=discordCopy.getAttribute('data-discord-copy')||'';
      var markCopied=function(){discordCopy.textContent='已复�?;toast('已复�?Discord ID');};
      var copyFailed=function(){toast('复制失败，请长按 Discord ID 手动复制');};
      var fallbackCopy=function(){
        try{
          var area=document.createElement('textarea');
          area.value=discordText;
          area.setAttribute('readonly','');
          area.style.position='fixed';
          area.style.left='-9999px';
          document.body.appendChild(area);
          area.select();
          var ok=document.execCommand('copy');
          area.remove();
          if(ok)markCopied();else copyFailed();
        }catch(err){copyFailed();}
      };
      if(navigator.clipboard&&navigator.clipboard.writeText){
        navigator.clipboard.writeText(discordText).then(markCopied).catch(fallbackCopy);
      }else fallbackCopy();
      return;
    }var discordInvited=e.target.closest('[data-discord-invited]');if(discordInvited){
      var discordId=discordInvited.getAttribute('data-discord-invited')||'';
      if(discordInvited.disabled)return;
      discordInvited.disabled=true;
      api('discord_mark_invited',{id:discordId}).then(function(res){
        toast(res.message||'已安排语音房');
        if(res.order&&state.data&&Array.isArray(state.data.orders)){
          var idx=state.data.orders.findIndex(function(o){return o.id===discordId});
          if(idx>=0)state.data.orders[idx]=Object.assign({},state.data.orders[idx],res.order);
          state._ordersPollSig='';
          paint();
        }
      }).catch(function(err){
        discordInvited.disabled=false;
        toast(err.message||'更新失败');
      });
      return;
    }var pay=e.target.closest('[data-confirm-payment]');if(pay){
      var sendHall=pay.getAttribute('data-send-hall')==='1';
      // Multi parent never goes to grab hall �?always confirm_payment �?claimed 0/N.
      if(pay.getAttribute('data-multi-confirm')==='1')sendHall=false;
      var payId=pay.dataset.confirmPayment||'';
      if(pay.disabled)return;
      pay.disabled=true;
      var oldPayText=pay.textContent;
      pay.textContent='处理中�?;
      api(sendHall?'push_to_grab_hall':'confirm_payment',{id:payId}).then(function(res){
        var msg=res.message||(sendHall?'订单已发布到抢单大厅':(pay.getAttribute('data-multi-confirm')==='1'?'已确认收款并通知陪玩':'已确认付�?));
        toast(msg);
        if(res.order&&state.data&&Array.isArray(state.data.orders)){
          var idx=state.data.orders.findIndex(function(o){return o.id===payId});
          if(idx>=0)state.data.orders[idx]=Object.assign({},state.data.orders[idx],res.order,{
            status:res.order.status||state.data.orders[idx].status,
            statusText:res.order.statusText||state.data.orders[idx].statusText,
            grabCount:res.order.grabCount!=null?res.order.grabCount:state.data.orders[idx].grabCount||0,
            paymentReview:false
          });
          // Invalidate orders poll signature so next refresh can remount with new status.
          state._ordersPollSig='';
          paint();
        }
        return softRefresh().then(function(){
          if(res.sentToGrabHall||res.path==='grab_hall'){
            state.orderFilter='pending';
            state.route='orders';
            try{history.replaceState({},'', '/customer-service/orders/?focus='+encodeURIComponent(payId));}catch(err){}
            paint();
            var row=document.querySelector('tr[data-grab-hall="1"] td')||document.querySelector('[data-view-grabs="'+payId+'"]');
            if(row&&row.scrollIntoView)row.scrollIntoView({behavior:'smooth',block:'center'});
          }
        });
      }).catch(function(err){
        pay.disabled=false;
        pay.textContent=oldPayText||'确认收款';
        toast(err.message||'确认付款失败');
      });
      return;
    }
    var giftDetail=e.target.closest('[data-gift-detail]');
    if(giftDetail){
      e.preventDefault();
      var did=giftDetail.getAttribute('data-gift-detail');
      var dOrder=(giftOrdersState.orders||[]).filter(function(x){return String(x.id)===String(did);})[0];
      if(!dOrder)return;
      modal('<div class="cs-dialog-head"><h3>订单详情</h3><button class="cs-btn ghost" type="button" data-close-modal>关闭</button></div>'+
        '<div class="cs-info-list">'+
        '<div><span>订单编号</span><strong>'+esc(orderNoLabel(dOrder))+'</strong></div>'+
        '<div><span>订单 ID</span><strong style="word-break:break-all">'+esc(dOrder.id||'-')+'</strong></div>'+
        '<div><span>送礼用户</span><strong>'+esc(personLabel(dOrder.senderName,dOrder.senderBossId))+'</strong></div>'+
        '<div><span>陪玩</span><strong>'+esc(personLabel(dOrder.receiverName,dOrder.receiverCompanionId))+'</strong></div>'+
        '<div><span>礼物</span><strong>'+esc(giftLabel(dOrder.giftName))+'</strong></div>'+
        '<div><span>金额</span><strong>'+esc(dOrder.totalAmount)+' 猫粮</strong></div>'+
        '<div><span>状�?/span><strong>'+esc(giftOrderStatusLabel(dOrder.status))+'</strong></div>'+
        '<div><span>创建时间</span><strong>'+esc(fmtOrderDateTime(dOrder.createdAt))+'</strong></div>'+
        '</div>');
      return;
    }
    var giftFilter=e.target.closest('[data-gift-filter]');
    if(giftFilter){giftOrdersState.filter=giftFilter.getAttribute('data-gift-filter')||'under_review';giftOrdersState._booted=false;loadGiftOrders();return;}
    if(e.target.closest('[data-gift-reload]')){loadGiftOrders();return;}
    var giftProof=e.target.closest('[data-gift-proof]');
    if(giftProof){
      api('get_gift_order_proof',{id:giftProof.getAttribute('data-gift-proof')}).then(function(res){
        if(res.paymentProofUrl) window.open(res.paymentProofUrl,'_blank');
        else toast('暂无付款截图');
      }).catch(function(err){toast(err.message||'打开失败')});
      return;
    }
    var giftApprove=e.target.closest('[data-gift-approve]');
    if(giftApprove){
      var giftApproveName=String(giftApprove.getAttribute('data-gift-name')||'');
      var giftApproveIsTip=giftApproveName==='自由打赏';
      if(giftApproveIsTip){
        if(!confirm('请先核对该金额已真实到账指定收款账户。截图不能自动视为付款成功。确认已核实到账并放行打赏？'))return;
      }else if(!confirm('确认通过该礼物订单？通过后礼物将正式到账�?))return;
      api('approve_gift_order',{
        id:giftApprove.getAttribute('data-gift-approve'),
        arrivalConfirmed:giftApproveIsTip?true:undefined
      }).then(function(res){
        toast(res.message||'已通过');loadGiftOrders();refreshReviewBadges();
      }).catch(function(err){toast(err.message||'操作失败')});
      return;
    }
    var giftReject=e.target.closest('[data-gift-reject]');
    if(giftReject){
      var giftRejectReason=String(prompt('请输入拒绝原�?)||'').trim();
      if(!giftRejectReason){toast('拒绝必须填写原因');return;}
      api('reject_gift_order',{id:giftReject.getAttribute('data-gift-reject'),reason:giftRejectReason}).then(function(res){
        toast(res.message||'已拒�?);loadGiftOrders();refreshReviewBadges();
      }).catch(function(err){toast(err.message||'操作失败')});
      return;
    }
    var rcFilter=e.target.closest('[data-recharge-filter]');
    if(rcFilter){rechargesState.filter=rcFilter.getAttribute('data-recharge-filter')||'pending_review';rechargesState.items=[];loadRecharges();return;}
    if(e.target.closest('[data-recharge-reload]')){loadRecharges();refreshReviewBadges();return;}
    var rcApprove=e.target.closest('[data-recharge-approve]');
    if(rcApprove){
      var rcNo=rcApprove.getAttribute('data-recharge-approve');
      if(rechargesState.busyId)return;
      var rcRow=rechargesState.items.find(function(x){return x.paymentNo===rcNo})||{};
      if(!confirm('确认已收�?RM '+Number(rcRow.amountRm||0).toFixed(2)+'？通过后将为老板入账 '+(rcRow.totalCatFood||0)+' 猫粮�?))return;
      rechargesState.busyId=rcNo;paint();
      api('approve_recharge',{paymentNo:rcNo}).then(function(res){
        toast(res.duplicate?'该充值单已到账，未重复入�?:(res.message||'已通过，猫粮已入账'));
      }).catch(function(err){toast(err.message||'操作失败')}).then(function(){
        rechargesState.busyId='';loadRecharges();refreshReviewBadges();
      });
      return;
    }
    var rcReject=e.target.closest('[data-recharge-reject]');
    if(rcReject){
      var rcRejectNo=rcReject.getAttribute('data-recharge-reject');
      if(rechargesState.busyId)return;
      var rcReason=String(prompt('请输入拒绝原因（老板会看到）')||'').trim();
      if(!rcReason){toast('拒绝必须填写原因');return;}
      rechargesState.busyId=rcRejectNo;paint();
      api('reject_recharge',{paymentNo:rcRejectNo,reason:rcReason}).then(function(res){
        toast(res.message||'已拒�?);
      }).catch(function(err){toast(err.message||'操作失败')}).then(function(){
        rechargesState.busyId='';loadRecharges();refreshReviewBadges();
      });
      return;
    }
    var rejectProof=e.target.closest('[data-reject-payment-proof]');if(rejectProof){var reason=String(prompt('请输入驳回付款原�?)||'').trim();if(!reason){toast('驳回必须填写原因');return;}api('reject_payment_proof',{id:rejectProof.dataset.rejectPaymentProof,reason:reason}).then(function(res){toast(res.message||'已驳回付款凭�?);return softRefresh()}).catch(function(err){toast(err.message)});return}
    var urge=e.target.closest('[data-urge-companion]');
    if(urge){
      e.preventDefault();
      urge.disabled=true;
      api('urge_companion',{id:urge.dataset.urgeCompanion}).then(function(res){toast(res.message||'已催�?);}).catch(function(err){toast(err.message||'催单失败');}).then(function(){urge.disabled=false;});
      return;
    }
    var retHall=e.target.closest('[data-return-grab-hall]');
    if(retHall){
      e.preventDefault();
      if(!confirm('确认将该订单返回抢单大厅？指定陪玩将被解除�?))return;
      retHall.disabled=true;
      api('return_to_grab_hall',{id:retHall.dataset.returnGrabHall}).then(function(res){toast(res.message||'已返回抢单大�?);return softRefresh();}).catch(function(err){retHall.disabled=false;toast(err.message||'操作失败');});
      return;
    }
    var od=e.target.closest('[data-order-detail]');
    if(od){
      e.preventDefault();
      var oid=od.dataset.orderDetail;
      var mode=od.getAttribute('data-detail-mode')||'detail';
      var order=((state.data&&state.data.orders)||[]).find(function(x){return x.id===oid;})||{};
      openOrderDetailModal(order,mode);
      return;
    }
    var openChat=e.target.closest('[data-open-order-chat]');
    if(openChat){
      e.preventDefault();
      openOrderConv(openChat.dataset.openOrderChat);
      return;
    }
    var cancelOrderBtn=e.target.closest('[data-cancel-order]');
    if(cancelOrderBtn){
      e.preventDefault();
      var cid=cancelOrderBtn.dataset.cancelOrder;
      var cOrder=(((state.data&&state.data.orders)||[]).find(function(x){return x.id===cid}))||{};
      var cPaid=String(cOrder.status||'')!=='awaiting_payment';
      var cReason=String(prompt((cPaid?'取消后已付猫粮将自动全额退回老板余额（只退一次）。\n':'')+'请输入取消原因（老板会看到）')||'').trim();
      if(!cReason){toast('取消必须填写原因');return;}
      cancelOrderBtn.disabled=true;
      api('cs_cancel_order',{id:cid,reason:cReason}).then(function(res){toast(res.message||'订单已取�?);return softRefresh();}).catch(function(err){cancelOrderBtn.disabled=false;toast(err.message||'取消失败');});
      return;
    }
    var csConfirmComplete=e.target.closest('[data-cs-confirm-complete]');
    if(csConfirmComplete){e.preventDefault();openCsConfirmCompleteModal(csConfirmComplete.dataset.csConfirmComplete);return;}
    var markInProgress=e.target.closest('[data-mark-in-progress]');
    if(markInProgress){e.preventDefault();openMarkInProgressModal(markInProgress.dataset.markInProgress);return;}
    var archiveOrderBtn=e.target.closest('[data-archive-order]');
    if(archiveOrderBtn){e.preventDefault();openArchiveOrdersModal([archiveOrderBtn.dataset.archiveOrder]);return;}
    var unarchiveOrderBtn=e.target.closest('[data-unarchive-order]');
    if(unarchiveOrderBtn){
      e.preventDefault();
      var uid=unarchiveOrderBtn.dataset.unarchiveOrder;
      unarchiveOrderBtn.disabled=true;
      api('unarchive_cancelled_order',{id:uid}).then(function(res){toast(res.message||'已恢�?);return softRefresh();}).catch(function(err){unarchiveOrderBtn.disabled=false;toast(err.message||'恢复失败');});
      return;
    }
    var archiveBatch=e.target.closest('[data-archive-batch]');
    if(archiveBatch){
      e.preventDefault();
      var picks=Array.prototype.slice.call(document.querySelectorAll('[data-archive-pick]:checked')).map(function(el){return el.value;}).filter(Boolean);
      if(!picks.length){toast('请先勾选要移除的已取消订单');return;}
      openArchiveOrdersModal(picks);
      return;
    }
    var archiveSelectAll=e.target.closest('[data-archive-select-all]');
    if(archiveSelectAll&&e.target.matches&&e.target.matches('[data-archive-select-all]')){
      var on=!!archiveSelectAll.checked;
      document.querySelectorAll('[data-archive-pick]').forEach(function(el){el.checked=on;});
      return;
    }
    var copyGrab=e.target.closest('[data-copy-grab-link]');
    if(copyGrab){
      e.preventDefault();
      var link=grabShareLink(copyGrab.dataset.copyGrabLink);
      if(navigator.clipboard&&navigator.clipboard.writeText){
        navigator.clipboard.writeText(link).then(function(){toast('已复制抢单链�?);}).catch(function(){window.prompt('复制链接',link);});
      }else{
        window.prompt('复制链接',link);
      }
      return;
    }
    var shareGrab=e.target.closest('[data-share-grab-wechat]');
    if(shareGrab){
      e.preventDefault();
      openWechatGrabShareModal(shareGrab.dataset.shareGrabWechat);
      return;
    }
    var completeOrder=e.target.closest('[data-complete-order]');if(completeOrder){openEarlyFinish(completeOrder.dataset.completeOrder);return}var cancelHall=e.target.closest('[data-cancel-grab-hall]');if(cancelHall){if(cancelHall.disabled)return;var hallReason=String(prompt('取消抢单将关闭订单，已付猫粮自动全额退回老板余额（只退一次）。\n请输入取消原因（老板会看到）','无人接单')||'').trim();if(!hallReason){toast('取消必须填写原因');return;}var cid=cancelHall.dataset.cancelGrabHall;cancelHall.disabled=true;api('cancel_grab_hall',{id:cid,reason:hallReason}).then(function(res){toast(res.message||'已取消抢�?);return softRefresh()}).catch(function(err){cancelHall.disabled=false;toast(err.message||'取消失败')});return}var viewGrabs=e.target.closest('[data-view-grabs]');if(viewGrabs){openGrabList(viewGrabs.dataset.viewGrabs);return}var assign=e.target.closest('[data-assign-order]');if(assign){openAssign(assign.dataset.assignOrder);return}var st=e.target.closest('[data-status-order]');if(st){openStatus(st.dataset.statusOrder);return}var refund=e.target.closest('[data-refund-order]');if(refund){openRefund(refund.dataset.refundOrder);return}var close=e.target.closest('[data-close-modal]');if(close){close.closest('.cs-modal').remove();return}});
  function modal(html, dialogClass){
    var cls=String(dialogClass||'cs-form').trim()||'cs-form';
    document.body.insertAdjacentHTML('beforeend','<div class="cs-modal"><div class="cs-dialog '+cls+'">'+html+'</div></div>');
  }
  function openReasonDialog(opts){
    opts=opts||{};
    var title=opts.title||'确认操作';
    var message=opts.message||'';
    var confirmLabel=opts.confirmLabel||'确认';
    var danger=!!opts.danger;
    var requireReason=opts.requireReason!==false;
    var defaultReason=opts.defaultReason||'';
    var placeholder=opts.placeholder||'请填写原�?;
    modal(
      '<div class="cs-dialog-head"><h3>'+esc(title)+'</h3><button class="cs-btn ghost" type="button" data-close-modal>关闭</button></div>'+
      (message?'<p class="cs-note">'+esc(message)+'</p>':'')+
      (requireReason?'<label>原因<textarea data-reason-input required placeholder="'+esc(placeholder)+'">'+esc(defaultReason)+'</textarea></label>':'')+
      '<div class="cs-actions" style="margin-top:12px"><button type="button" class="cs-btn ghost" data-close-modal>取消</button>'+
      '<button type="button" class="cs-btn '+(danger?'danger':'primary')+'" data-reason-confirm>'+esc(confirmLabel)+'</button></div>',
      'cs-form cs-reason-dialog'
    );
    var box=document.querySelector('.cs-modal .cs-reason-dialog')||document.querySelector('.cs-modal .cs-dialog');
    var btn=box&&box.querySelector('[data-reason-confirm]');
    if(!btn)return;
    btn.addEventListener('click',function(){
      var reason=requireReason?String((box.querySelector('[data-reason-input]')||{}).value||'').trim():'';
      if(requireReason&&!reason){toast('请填写原�?);return;}
      if(typeof opts.onConfirm==='function')opts.onConfirm(reason, btn, box.closest('.cs-modal'));
    });
  }
function openCsConfirmCompleteModal(orderId){
    var order=(((state.data&&state.data.orders)||[]).find(function(x){return x.id===orderId;}))||{};
    var pending=!!(order.completionPending||orderEarlyPending(order));
    openReasonDialog({
      title:pending?'帮老板确认完成':'帮老板完成订单',
      message:pending
        ?('陪玩已申请完成。确认后将正式完结订单并结算陪玩收入（不会重复结算）。订单：'+(order.orderNo||orderId))
        :('将按「服务中 �?已完成」代老板确认完成并结算。已取消/已退款订单不可强制完成。订单：'+(order.orderNo||orderId)),
      confirmLabel:'确认完成并结�?,
      danger:false,
      placeholder:'操作原因（审计留痕，例如：老板口头确认 / 老板联系不上�?,
      onConfirm:function(reason, btn, modalEl){
        btn.disabled=true;btn.textContent='提交中�?;
        api('cs_confirm_complete',{id:orderId,reason:reason}).then(function(res){
          toast(res.message||'已代老板确认完成');
          if(modalEl)modalEl.remove();
          return softRefresh();
        }).catch(function(err){
          btn.disabled=false;btn.textContent='确认完成并结�?;
          toast(err.message||'完成失败');
        });
      }
    });
  }
function openMarkInProgressModal(orderId){
    var order=(((state.data&&state.data.orders)||[]).find(function(x){return x.id===orderId;}))||{};
    openReasonDialog({
      title:'标记为服务中',
      message:'订单当前为「已接单」。标记为服务中后，才可代老板确认完成或提前结束。订单：'+(order.orderNo||orderId),
      confirmLabel:'确认标记',
      requireReason:false,
      onConfirm:function(_reason, btn, modalEl){
        btn.disabled=true;btn.textContent='处理中�?;
        api('update_order_status',{id:orderId,status:'in_progress',note:'客服标记服务�?}).then(function(res){
          toast(res.message||'已标记为服务�?);
          if(modalEl)modalEl.remove();
          return softRefresh();
        }).catch(function(err){
          btn.disabled=false;btn.textContent='确认标记';
          toast(err.message||'操作失败');
        });
      }
    });
  }
function openArchiveOrdersModal(ids){
    ids=(ids||[]).filter(Boolean);
    if(!ids.length)return;
    openReasonDialog({
      title:ids.length>1?'批量移除已取消记�?:'移除已取消记�?,
      message:'将从客服日常订单列表隐藏 '+ids.length+' 条已取消订单。不会删除数据库订单、退款、对账与工资记录；可在「历史归档」查看�?,
      confirmLabel:'确认移除',
      danger:true,
      defaultReason:'清理已取消订单日常列�?,
      placeholder:'移除说明（可选，写入审计�?,
      onConfirm:function(reason, btn, modalEl){
        btn.disabled=true;btn.textContent='处理中�?;
        api(ids.length>1?'archive_cancelled_orders':'archive_cancelled_order',{ids:ids,id:ids[0],reason:reason}).then(function(res){
          toast(res.message||'已移�?);
          if(modalEl)modalEl.remove();
          return softRefresh();
        }).catch(function(err){
          btn.disabled=false;btn.textContent='确认移除';
          toast(err.message||'移除失败');
        });
      }
    });
  }
  function openWechatGrabShareModal(orderId){
    var order=(((state.data&&state.data.orders)||[]).find(function(x){return x.id===orderId;}))||{};
    var link=grabShareLink(orderId);
    modal(
      '<div class="cs-dialog-head"><h3>转发微信</h3><button class="cs-btn ghost" type="button" data-close-modal>关闭</button></div>'+
      '<p class="cs-note">已生成该订单专属 H5 抢单链接。微信内打开可进入抢单详情；聊天链接预览依赖网页 Open Graph 元数据�?/p>'+
      '<div class="cs-info-list">'+
        '<div><span>订单</span><strong>'+esc(order.orderNo||orderId)+'</strong></div>'+
        '<div><span>内容</span><strong>'+esc((order.game||'')+' · '+(order.title||'陪玩服务'))+'</strong></div>'+
        '<div><span>状�?/span><strong>抢单�?/strong></div>'+
        '<div><span>链接</span><strong style="word-break:break-all;font-weight:500">'+esc(link)+'</strong></div>'+
      '</div>'+
      '<p class="cs-note">当前<strong>未配�?/strong>微信 JS-SDK / 公众号已验证域名，因�?strong>不能</strong>调用原生微信分享卡片；请复制链接发到微信，或使用系统分享�?/p>'+
      '<div class="cs-actions" style="margin-top:12px">'+
        '<button type="button" class="cs-btn primary" data-copy-grab-link="'+esc(orderId)+'">复制链接</button>'+
        '<a class="cs-btn ghost" href="'+esc(link)+'" target="_blank" rel="noopener">打开预览�?/a>'+
        '<button type="button" class="cs-btn ghost" data-close-modal>关闭</button>'+
      '</div>',
      'cs-form'
    );
  }
function openTransferModal(conversationId){
    var id=String(conversationId||'').trim();
    if(!id)return;
    modal('<div class="cs-dialog-head"><h3>转交客服</h3><button class="cs-btn" type="button" data-close-modal>关闭</button></div>'+
      '<p class="cs-note">转交后仅目标客服可回复与操作；聊天记录完整保留�?/p>'+
      '<label>目标客服<select data-transfer-target><option value="">加载中�?/option></select></label>'+
      '<button class="cs-btn primary" type="button" data-do-transfer="'+esc(id)+'" disabled>确认转交</button>');
    api('list_cs_staff',{}).then(function(res){
      var sel=document.querySelector('[data-transfer-target]');
      var btn=document.querySelector('[data-do-transfer="'+id+'"]');
      if(!sel)return;
      var me=myServiceId();
      var staff=(res.staff||[]).filter(function(s){return s.id&&s.id!==me;});
      if(!staff.length){
        sel.innerHTML='<option value="">暂无其他可转交客�?/option>';
        return;
      }
      sel.innerHTML='<option value="">请选择客服</option>'+staff.map(function(s){
        return '<option value="'+esc(s.id)+'">'+esc(s.name)+(s.email?(' / '+s.email):'')+'</option>';
      }).join('');
      if(btn)btn.disabled=false;
    }).catch(function(err){
      toast(err.message||'加载客服列表失败');
    });
  }
  function openAssign(id, opts){
    opts=opts||{};
    var order=((state.data&&state.data.orders)||[]).find(function(o){return o.id===id})||{};
    var grabs=order.grabs||[];
    var intent=order.bossIntent||null;
    function grabCard(g){
      var c=g.companion||{};
      var preferred=!!(g.bossPreferred||(intent&&intent.companionId===g.companionId));
      return '<article class="cs-grab-card" style="border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:12px;margin:8px 0">'+
        '<div style="display:flex;gap:10px;align-items:flex-start">'+
        (c.avatarUrl||c.cardImageUrl?'<img src="'+esc(c.avatarUrl||c.cardImageUrl)+'" alt="" style="width:52px;height:52px;border-radius:12px;object-fit:cover">':'<div style="width:52px;height:52px;border-radius:12px;background:#333;display:grid;place-items:center">'+(esc((c.nickname||'?').slice(0,1)))+'</div>')+
        '<div style="flex:1;min-width:0"><strong>'+esc(c.nickname||'陪玩')+(preferred?' · <span style="color:#60a5fa">老板意向</span>':'')+'</strong>'+
        '<p style="margin:4px 0;font-size:12px;opacity:.85">ID '+esc(c.companionUid||c.id||'-')+' · '+esc(c.level||'-')+' · 段位 '+esc(c.gameRank||c.rank||c.mainGame||c.game||'-')+'</p>'+
        '<p style="margin:0;font-size:12px;opacity:.85">单价 '+money(c.price||0)+' · 声线 '+esc(c.voiceType||c.voice_type||'-')+' · '+esc(c.onlineStatusLabel||c.onlineStatus||'-')+'</p>'+
        '<p style="margin:4px 0 0;font-size:12px;opacity:.85">抢单时间 '+esc(fmtOrderDateTime(g.grabbedAt||g.grabbed_at))+'</p>'+
        (window.MCJCompanionIdentity&&window.MCJCompanionIdentity.renderTags
          ? window.MCJCompanionIdentity.renderTags({
              levelId:c.levelId||'',
              levelLabel:c.level||'',
              gender:c.gender||'',
              voiceType:c.voiceType||c.voice_type||'',
              certTags:c.certTags||[],
              tags:c.tags||'',
              includeLevel:false,
              includeGender:true,
              serviceLimit:4,
              className:'cs-id-tags'
            })
          : '<p style="margin:4px 0 0;font-size:12px">标签�?+esc(c.tags||'-')+'</p>')+
        (c.voiceUrl?'<p style="margin:4px 0 0"><a href="'+esc(c.voiceUrl)+'" target="_blank" rel="noopener">试听录音</a></p>':'')+
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">'+
        '<a class="cs-btn" href="'+esc(c.detailUrl||('/profile.html?player='+encodeURIComponent(c.id||'')))+'" target="_blank" rel="noopener">查看详情</a>'+
        '<button class="cs-btn primary" type="button" data-confirm-assign="'+esc(id)+'" data-companion-id="'+esc(g.companionId||c.id||'')+'">'+(preferred?'确认指定（老板意向�?:'确认指定')+'</button>'+
        '<button class="cs-btn" type="button" data-push-to-boss="'+esc(id)+'" data-companion-id="'+esc(g.companionId||c.id||'')+'">推送给老板</button>'+
        '</div></div></div></article>';
    }
    var grabBlock=grabs.length
      ?('<div><h4 style="margin:0 0 8px">已抢单陪玩（'+grabs.length+'�?/h4><p class="cs-note">公开抢单订单只能从抢单人中确认指定；确认后订单离开抢单大厅，进入待陪玩确认�?/p>'+grabs.map(grabCard).join('')+'</div>')
      :'<p class="cs-composer-hint">暂无抢单记录。请等待陪玩抢单；老板提交「我要她」意向后，再点击确认指定�?/p>';
    var isPublicHall=['pending','waiting_boss_confirm'].indexOf(String(order.status||''))>=0 && !order.companionId;
    var freeAssign=isPublicHall
      ? '<p class="cs-composer-hint">公开抢单路径不支持直接指定任意陪玩。请从上方抢单人中确认指定，或走 VIP 指定下单�?/p>'
      : ('<hr style="border:0;border-top:1px solid rgba(255,255,255,.1);margin:14px 0">'+
        '<label>其他陪玩（非抢单大厅路径�?select data-assign-companion>'+((state.data&&state.data.companions)||[]).map(function(p){return '<option value="'+esc(p.id)+'">'+esc(p.name)+(p.companionCode||p.publicId?(' / '+(p.companionCode||p.publicId)):'')+' / '+esc(p.game||'-')+'</option>'}).join('')+'</select></label>'+
        '<label>或输入陪�?UID / UUID<input data-assign-companion-uid placeholder="例如 PW00001 �?UUID"></label>'+
        '<p class="cs-composer-hint" data-assign-hint style="min-height:18px"></p>'+
        '<button class="cs-btn primary" type="button" data-do-assign="'+esc(id)+'">保存</button>');
    modal('<div class="cs-dialog-head"><h3>'+(isPublicHall?'确认指定':'指定陪玩')+'</h3><button class="cs-btn" type="button" data-close-modal>关闭</button></div>'+
      (intent?'<p class="cs-composer-hint">老板意向�?+esc(intent.companionName||intent.companionId)+'（请客服确认指定�?/p>':'')+
      grabBlock+
      freeAssign);
    if(!grabs.length && !opts.skipFetch){
      api('list_grabs',{id:id}).then(function(res){
        order.grabs=res.grabs||[];
        order.grabCount=(res.grabs||[]).length;
        order.bossIntent=res.bossIntent||null;
        var idx=((state.data&&state.data.orders)||[]).findIndex(function(o){return o.id===id});
        if(idx>=0)state.data.orders[idx]=Object.assign({},state.data.orders[idx],order);
        var existing=document.querySelector('.cs-modal');if(existing)existing.remove();
        openAssign(id,{skipFetch:true});
      }).catch(function(){});
    }
  }
  function openGrabList(id){
    api('list_grabs',{id:id}).then(function(res){
      var grabs=res.grabs||[];
      var intent=res.bossIntent||null;
      var ord=res.order||{};
      var boundId=String(ord.companionId||'');
      var html=grabs.length?grabs.map(function(g){
        var c=g.companion||{};
        var picked=!!g.bossPreferred||(!!boundId&&boundId===String(g.companionId||''));
        var notSelected=!picked&&String(g.status||'')==='not_selected';
        var avatar=c.avatarUrl||c.cardImageUrl
          ?('<img src="'+esc(c.avatarUrl||c.cardImageUrl)+'" style="width:48px;height:48px;border-radius:10px;object-fit:cover" alt="">')
          :('<div style="width:48px;height:48px;border-radius:10px;background:#333;display:grid;place-items:center">'+esc((c.nickname||'?').slice(0,1))+'</div>');
        return '<div style="display:flex;gap:10px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.08)">'+
          avatar+
          '<div style="flex:1;min-width:0"><strong>'+esc(c.nickname||'陪玩')+(picked?' · 老板已选择':(notSelected?' · 未选中':''))+'</strong>'+
          '<p style="margin:4px 0;font-size:12px">ID '+esc(c.companionUid||c.id||'-')+' · '+esc(c.level||'-')+' · 音色 '+esc(c.voiceType||c.voice_type||'-')+' · 段位 '+esc(c.gameRank||c.rank||'-')+'</p>'+
          '<p style="margin:0;font-size:12px">'+esc(c.mainGame||c.game||'-')+' · 单价 '+money(c.price||0)+' · '+esc(c.onlineStatusLabel||c.onlineStatus||'-')+'</p>'+
          '<p style="margin:4px 0 0;font-size:12px">标签�?+esc(c.tags||'-')+' · 抢单时间 '+esc(fmtOrderDateTime(g.grabbedAt||g.grabbed_at))+'</p>'+
          (c.voiceUrl?'<p style="margin:4px 0 0"><a href="'+esc(c.voiceUrl)+'" target="_blank" rel="noopener">试听录音</a></p>':'')+
          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">'+
          '<a class="cs-btn" href="'+esc(c.detailUrl||('/profile.html?player='+encodeURIComponent(c.id||'')))+'" target="_blank" rel="noopener">资料详情</a>'+
          (notSelected?'':
            '<button class="cs-btn primary" type="button" data-confirm-assign="'+esc(id)+'" data-companion-id="'+esc(g.companionId||c.id||'')+'">'+(picked?'确认指定（老板已选择�?:'确认指定')+'</button>'+
            (boundId?'':'<button class="cs-btn" type="button" data-push-to-boss="'+esc(id)+'" data-companion-id="'+esc(g.companionId||c.id||'')+'">推送给老板</button>'))+
          '</div></div></div>';
      }).join(''):'<p>暂无抢单人。请等待陪玩抢单，并由老板点击「我要她」选择陪玩�?/p>';
      var pickedGrab=grabs.find(function(g){return !!g.bossPreferred||(!!boundId&&boundId===String(g.companionId||''));});
      var pickedName=pickedGrab?((pickedGrab.companion||{}).nickname||''):'';
      var head=boundId
        ?'<p class="cs-note">老板已选择�?+esc(pickedName||ord.companionName||'陪玩')+'。订单已进入待陪玩确认，等待陪玩确认接单�?/p>'
        :(intent
          ?'<p>老板已选择�?+esc(intent.companionName||pickedName||intent.companionId)+'（请客服确认指定�?/p>'
          :'<p class="cs-note">老板尚未选择陪玩。老板点击「我要她」前，客服不能确认指定�?/p>');
      modal('<div class="cs-dialog-head"><h3>抢单人列�?/ 确认指定</h3><button class="cs-btn" type="button" data-close-modal>关闭</button></div>'+head+'<p class="cs-note">确认指定后订单离开抢单大厅，正式发给该陪玩等待确认接单�?/p>'+html);
    }).catch(function(err){toast(err.message||'加载失败')});
  }
  function openStatus(id){
    var order=((state.data&&state.data.orders)||[]).find(function(o){return o.id===id})||{};
    var box=document.createElement('div');
    modal('<div class="cs-dialog-head"><h3>修改订单状�?/h3><button class="cs-btn" type="button" data-close-modal>关闭</button></div><p>当前�?+esc(order.statusText||order.status||'-')+'</p><label>下一步状�?select data-next-status><option value="">加载中�?/option></select></label><button class="cs-btn primary" type="button" data-do-status="'+esc(id)+'" disabled>保存</button>');
    api('allowed_order_statuses',{id:id}).then(function(res){
      var sel=document.querySelector('[data-next-status]');
      var btn=document.querySelector('[data-do-status="'+id+'"]');
      if(!sel)return;
      var options=res.options||{};
      var keys=Object.keys(options);
      if(!keys.length){
        sel.innerHTML='<option value="">当前无可选下一步（请用专用按钮推进�?/option>';
        if(btn)btn.disabled=true;
        return;
      }
      sel.innerHTML=keys.map(function(k){return '<option value="'+esc(k)+'">'+esc(options[k])+'</option>'}).join('');
      if(btn)btn.disabled=false;
    }).catch(function(err){
      toast(err.message||'加载允许状态失�?);
      var sel=document.querySelector('[data-next-status]');
      if(sel)sel.innerHTML='<option value="">加载失败</option>';
    });
  }
  var EF_INITIATORS=[['companion','陪玩申请'],['boss','老板要求'],['customer_service','客服判定']];
  var efState={orderId:'',preview:null,busy:false};
  function efRound(n){return Math.round((Number(n)||0)*100)/100;}
  /** Mirrors server computeEarlyFinish: pro-rata of paid amount; served �?booked settles in full. */
  function efCalc(t,served){
    var booked=Number(t.bookedHours)||0,total=Number(t.totalAmount)||0,h=Math.round((Number(served)||0)*100)/100;
    if(!(booked>0))return null;
    var settle=h>=booked?total:efRound(total*h/booked);
    var income=efRound(settle*(Number(t.companionShareRate)||0)/100);
    return {served:h,booked:booked,total:total,settle:settle,refund:efRound(total-settle),income:income,commission:efRound(settle-income)};
  }
  function efElapsedText(min){
    if(min==null)return '未记录开始时�?;
    var h=Math.floor(min/60),m=min%60;
    return (h?h+' 小时 ':'')+m+' 分钟';
  }
  function efDefaultServed(t){
    var booked=Number(t.bookedHours)||0;
    if(t.elapsedMinutes==null)return booked;
    return Math.min(booked,Math.floor(t.elapsedMinutes/30)/2);
  }
  function efDoneHtml(ef){
    return '<div class="cs-info-list" data-ef-done>'+
      '<div><span>发起�?/span><strong>'+esc((ef.initiator&&ef.initiator.label)||'-')+'</strong></div>'+
      '<div><span>确认�?/span><strong>'+esc(ef.confirmedByName||'-')+'</strong></div>'+
      '<div><span>实际时长</span><strong>'+esc(ef.servedHours)+' 小时 / 预约 '+esc(ef.bookedHours)+' 小时</strong></div>'+
      '<div><span>结算</span><strong>'+esc(ef.settleAmount)+' 猫粮</strong></div>'+
      '<div><span>退�?/span><strong>'+esc(ef.refundAmount)+' 猫粮（退回老板余额�?/strong></div>'+
      '<div><span>陪玩收入</span><strong>'+esc(ef.companionIncome)+' 猫粮</strong></div>'+
      '<div><span>平台抽成</span><strong>'+esc(ef.platformCommission)+' 猫粮</strong></div>'+
      '<div><span>原因</span><strong style="white-space:pre-wrap;text-align:left">'+esc(ef.reason||'-')+'</strong></div>'+
      (ef.completedAt?'<div><span>确认时间</span><strong>'+esc(fmtOrderDateTime(ef.completedAt))+'</strong></div>':'')+
      '</div>';
  }
  function earlyFinishDetailHtml(o){
    var ef=o&&o.earlyFinish,rj=o&&o.earlyFinishReject,out='';
    if(ef&&ef.status==='done')out+='<h4 style="margin:14px 0 6px">提前结束</h4>'+efDoneHtml(ef);
    else if(ef&&ef.status==='processing')out+='<h4 style="margin:14px 0 6px">提前结束</h4><p class="cs-note" data-ef-processing>处理�?+(ef.refundError?'：退款未完成�?+esc(ef.refundError)+'），可再次确认继续，不会重复退�?:'')+'</p>';
    if(rj)out+='<p class="cs-note" data-ef-rejected>已拒绝陪玩提前结束申请（'+esc(rj.rejectedByName||'客服')+' · '+esc(fmtOrderDateTime(rj.at))+'）：'+esc(rj.reason||'')+'</p>';
    if(o&&o.isMultiGroupParent){
      ((state.data&&state.data.orders)||[]).forEach(function(c){
        if(String(c.parentOrderId||'')!==String(o.id)||!c.earlyFinish)return;
        out+='<h4 style="margin:14px 0 6px">提前结束 · 子单 '+esc(c.orderNo||'')+' · '+esc(c.companionName||'-')+'</h4>'+(c.earlyFinish.status==='done'?efDoneHtml(c.earlyFinish):'<p class="cs-note">处理�?/p>');
      });
    }
    return out;
  }
  function efTargetHtml(t,i,isMulti){
    var head=(isMulti?'<label class="cs-ef-pick"><input type="checkbox" data-ef-child value="'+esc(t.id)+'" '+(t.eligible?'checked':'disabled')+'> ':'<div class="cs-ef-pick">')+
      '<strong>'+esc(t.orderNo||t.id)+'</strong> · '+esc(t.companionName||'-')+(isMulti?'</label>':'</div>');
    if(t.earlyFinish&&t.earlyFinish.status==='done')return '<div class="cs-ef-target">'+head+efDoneHtml(t.earlyFinish)+'</div>';
    if(!t.eligible)return '<div class="cs-ef-target">'+head+'<p class="cs-note" data-ef-blocked>'+esc(t.blockedReason||'不可提前结束')+'</p></div>';
    return '<div class="cs-ef-target" data-ef-target="'+esc(t.id)+'">'+head+
      '<div class="cs-info-list">'+
        '<div><span>发起</span><strong>'+esc(t.completionPending?'陪玩已申请完�?+(t.initiator&&t.initiator.at?'�?+fmtOrderDateTime(t.initiator.at)+'�?:''):'无申请（客服/老板发起�?)+'</strong></div>'+
        '<div><span>已服�?/span><strong>'+esc(efElapsedText(t.elapsedMinutes))+' / 预约 '+esc(t.bookedHours)+' 小时</strong></div>'+
        '<div><span>实付</span><strong>'+esc(t.totalAmount)+' 猫粮 · 陪玩分成 '+esc(t.companionShareRate)+'%</strong></div>'+
      '</div><div class="cs-info-list" data-ef-calc="'+esc(t.id)+'"></div></div>';
  }
  function efPaintCalc(){
    var box=document.querySelector('[data-ef-modal]');if(!box||!efState.preview)return;
    var served=Number((box.querySelector('[data-ef-served]')||{}).value);
    var picked=efPickedIds(box);
    (efState.preview.targets||[]).forEach(function(t){
      var el=box.querySelector('[data-ef-calc="'+t.id+'"]');if(!el)return;
      var on=!efState.preview.isMulti||picked.indexOf(t.id)>=0;
      var c=on?efCalc(t,Math.min(served,Number(t.bookedHours)||0)):null;
      el.innerHTML=!on?'<div><span>本次</span><strong>不结束（继续服务�?/strong></div>':(!c?'<div><span>结算</span><strong>缺少预约时长</strong></div>':
        '<div><span>结算</span><strong>'+c.settle+' 猫粮</strong></div><div><span>退�?/span><strong>'+c.refund+' 猫粮</strong></div>'+
        '<div><span>陪玩收入</span><strong>'+c.income+' 猫粮</strong></div><div><span>平台抽成</span><strong>'+c.commission+' 猫粮</strong></div>');
    });
  }
  function efPickedIds(box){
    return Array.prototype.slice.call(box.querySelectorAll('[data-ef-child]:checked')).map(function(x){return x.value;});
  }
  function openEarlyFinish(id){
    efState={orderId:id,preview:null,busy:false};
    modal('<div data-ef-modal><div class="cs-dialog-head"><h3>提前结束订单</h3><button class="cs-btn" type="button" data-close-modal>关闭</button></div><p class="cs-note" data-ef-loading>加载中�?/p></div>');
    api('early_finish_preview',{id:id}).then(function(res){
      var p=res.preview||{targets:[]};efState.preview=p;
      var box=document.querySelector('[data-ef-modal]');if(!box)return;
      var live=(p.targets||[]).filter(function(t){return t.eligible;});
      var pending=(p.targets||[]).some(function(t){return t.eligible&&t.completionPending;});
      var served=live.length?efDefaultServed(live[0]):0;
      var maxBooked=live.reduce(function(m,t){return Math.max(m,Number(t.bookedHours)||0);},0);
      var initiator=pending?'companion':'boss';
      box.innerHTML='<div class="cs-dialog-head"><h3>提前结束订单 '+esc(p.orderNo||'')+'</h3><button class="cs-btn" type="button" data-close-modal>关闭</button></div>'+
        '<p class="cs-note">按实际服务时长结算给陪玩，未服务部分自动退回老板猫粮余额（只退一次）�?+(p.isMulti?'多人订单：勾选要结束的陪玩，未勾选的继续服务；全部勾选即整单结束�?:'')+'</p>'+
        (p.targets||[]).map(function(t,i){return efTargetHtml(t,i,p.isMulti);}).join('')+
        (live.length?
          '<label>发起�?select data-ef-initiator>'+EF_INITIATORS.map(function(x){return '<option value="'+x[0]+'" '+(x[0]===initiator?'selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></label>'+
          '<label>实际服务时长（小时）<input type="number" inputmode="decimal" min="0" max="'+esc(maxBooked)+'" step="0.5" value="'+esc(served)+'" data-ef-served></label>'+
          '<label>原因（老板、陪玩、后台都能看到）<textarea data-ef-reason required placeholder="例如：老板临时有事，提前结�?></textarea></label>'+
          '<div class="cs-actions cs-ef-actions">'+
            (pending?'<button class="cs-btn danger" type="button" data-ef-reject>拒绝陪玩申请</button>':'')+
            '<button class="cs-btn primary" type="button" data-ef-confirm>确认提前结束</button>'+
          '</div>'
        :'<p class="cs-note" data-ef-none>没有可提前结束的订单�?/p>');
      efPaintCalc();
    }).catch(function(err){
      var box=document.querySelector('[data-ef-modal]');
      if(box)box.innerHTML='<div class="cs-dialog-head"><h3>提前结束订单</h3><button class="cs-btn" type="button" data-close-modal>关闭</button></div><p class="cs-note">'+esc(err.message||'加载失败')+'</p>';
    });
  }
  document.addEventListener('input',function(e){
    if(e.target.closest&&e.target.closest('[data-ef-modal]')&&(e.target.matches('[data-ef-served]')||e.target.matches('[data-ef-child]')))efPaintCalc();
  });
  document.addEventListener('change',function(e){
    if(e.target.matches&&e.target.matches('[data-ef-child]'))efPaintCalc();
  });
  document.addEventListener('click',function(e){
    var ok=e.target.closest('[data-ef-confirm]'),rej=e.target.closest('[data-ef-reject]');
    if(!ok&&!rej)return;
    var box=e.target.closest('[data-ef-modal]');if(!box||efState.busy)return;
    var reason=String((box.querySelector('[data-ef-reason]')||{}).value||'').trim();
    if(!reason){toast(ok?'请填写提前结束原�?:'请填写拒绝原�?);return;}
    var childIds=efState.preview&&efState.preview.isMulti?efPickedIds(box):[];
    if(efState.preview&&efState.preview.isMulti&&ok&&!childIds.length){toast('请至少勾选一个要结束的陪�?);return;}
    var btn=ok||rej,prev=btn.textContent;
    efState.busy=true;btn.disabled=true;btn.textContent='处理中�?;
    var req=ok?api('early_finish_order',{id:efState.orderId,servedHours:Number((box.querySelector('[data-ef-served]')||{}).value),reason:reason,initiator:(box.querySelector('[data-ef-initiator]')||{}).value||'',childIds:childIds})
      :api('reject_early_finish',{id:efState.orderId,reason:reason,childIds:childIds});
    req.then(function(res){
      toast(res.message||(ok?'已提前结�?:'已拒绝申�?));
      var m=box.closest('.cs-modal');if(m)m.remove();
      return softRefresh();
    }).catch(function(err){
      efState.busy=false;btn.disabled=false;btn.textContent=prev;
      toast(err.message||'操作失败');
    });
  });
  function openRefund(id){modal('<div class="cs-dialog-head"><h3>处理退款（退回猫粮）</h3><button class="cs-btn" type="button" data-close-modal>关闭</button></div><p style="margin:0 0 10px;color:#f5b7d2;font-size:13px;line-height:1.55"><strong>退款方式：猫粮余额（固定，不可改）</strong><br>客服不可选择现金退款，也不可填写银行卡退款资料。建议批准后由后台点击「确认退款猫粮」立即入账�?/p><label>处理结果<select data-refund-decision><option value="approve">建议批准（退回猫粮）</option><option value="reject">拒绝退�?/option></select></label><label>拒绝后恢复状�?select data-restore-status><option value="in_progress">进行�?/option><option value="completed">已完�?/option><option value="cancelled">已取�?/option></select></label><label>备注<textarea data-refund-note required></textarea></label><button class="cs-btn primary" type="button" data-do-refund="'+esc(id)+'">保存</button>')}
  document.addEventListener('click',function(e){
    var pushBoss=e.target.closest('[data-push-to-boss]');
    if(pushBoss){
      var oid=pushBoss.getAttribute('data-push-to-boss')||'';
      var cid=pushBoss.getAttribute('data-companion-id')||'';
      if(!oid||!cid)return;
      pushBoss.disabled=true;
      var prev=pushBoss.textContent;
      pushBoss.textContent='推送中�?;
      api('push_companion_to_boss',{id:oid,companion_id:cid}).then(function(res){
        toast(res.message||'已推送陪玩名片给老板�?);
        pushBoss.disabled=false;
        pushBoss.textContent=prev||'推送给老板';
      }).catch(function(err){
        pushBoss.disabled=false;
        pushBoss.textContent=prev||'推送给老板';
        toast(err.message||'推送失�?);
      });
      return;
    }
    var confirmAssign=e.target.closest('[data-confirm-assign]');
    if(confirmAssign){
      var orderId=confirmAssign.dataset.confirmAssign;
      var companionId=confirmAssign.dataset.companionId;
      if(!orderId||!companionId){toast('缺少订单或陪�?);return;}
      if(!confirm('确认指定该抢单陪玩？\n\n确认后订单离开抢单大厅，正式发送给该陪玩等待确认接单；其他抢单陪玩将无法再抢�?))return;
      confirmAssign.disabled=true;
      confirmAssign.textContent='确认中�?;
      api('confirm_grab_assignment',{id:orderId,companion_id:companionId,from_grabs:true}).then(function(res){
        toast(res.message||'已确认指定，订单进入待陪玩确�?);
        var modalEl=confirmAssign.closest('.cs-modal');if(modalEl)modalEl.remove();
        return softRefresh();
      }).catch(function(err){
        confirmAssign.disabled=false;
        confirmAssign.textContent='确认指定';
        toast(err.message||'确认指定失败');
      });
      return;
    }
    var a=e.target.closest('[data-do-assign]');if(a){
    if(state.assignBusy||a.disabled)return;
    var uidInput=document.querySelector('[data-assign-companion-uid]');
    var sel=document.querySelector('[data-assign-companion]');
    var val=String((uidInput&&uidInput.value)||'').trim()||String((sel&&sel.value)||'').trim();
    var hint=document.querySelector('[data-assign-hint]');
    if(!val){if(hint)hint.textContent='请选择或输入陪�?;toast('请选择或输入陪�?);return;}
    if(!confirm('确定指定该陪玩？\n\n指定后，其他抢单陪玩将无法再接此订单�?))return;
    state.assignBusy=true;a.disabled=true;a.textContent='保存中�?;if(hint)hint.textContent='正在指定陪玩�?;
    var order=((state.data&&state.data.orders)||[]).find(function(o){return o.id===a.dataset.doAssign})||{};
    var grabs=order.grabs||[];
    var fromGrabs=grabs.some(function(g){return String(g.companionId||'')===String(val);}) || order.status==='pending' || order.status==='waiting_boss_confirm';
    api(fromGrabs?'confirm_grab_assignment':'assign_companion',{id:a.dataset.doAssign,companion_id:val,from_grabs:!!fromGrabs}).then(function(res){
      toast(res.message||'指定成功');
      var modalEl=a.closest('.cs-modal');if(modalEl)modalEl.remove();
      state.assignBusy=false;
      return softRefresh();
    }).catch(function(err){
      state.assignBusy=false;a.disabled=false;a.textContent='保存';
      if(hint)hint.textContent=err.message||'指定失败';
      toast(err.message||'指定失败');
    });
    return;
  }var s=e.target.closest('[data-do-status]');if(s){var status=document.querySelector('[data-next-status]').value;if(!status){toast('没有可切换的下一步状�?);return;}s.disabled=true;s.textContent='保存中�?;api('update_order_status',{id:s.dataset.doStatus,status:status}).then(function(res){toast(res.message||'已更�?);s.closest('.cs-modal').remove();return softRefresh()}).catch(function(err){s.disabled=false;s.textContent='保存';toast(err.message)});return}var rf=e.target.closest('[data-do-refund]');if(rf){api('refund_decision',{id:rf.dataset.doRefund,decision:document.querySelector('[data-refund-decision]').value,restore_status:document.querySelector('[data-restore-status]').value,note:document.querySelector('[data-refund-note]').value}).then(function(res){toast(res.message||'已处�?);rf.closest('.cs-modal').remove();return softRefresh()}).catch(function(err){toast(err.message)});return}});
  window.__MCJ_CS_DEBUG = state;
  function bootDashboard(){
    if(window.__MCJCsBooted)return;
    window.__MCJCsBooted=true;
    bindKeyboardInset();
    try{init()}catch(e){paintSafeFallback()}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bootDashboard);
  else bootDashboard();
  if(window.MCJChatMedia)window.MCJChatMedia.bindLightboxClicks(document.getElementById('serviceApp')||document);
})();
